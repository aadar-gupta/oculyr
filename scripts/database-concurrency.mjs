import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'

const config = JSON.parse(await readFile(new URL('../supabase/config.json', import.meta.url), 'utf8'))
assert.equal(config.project_id, 'oculyr-local')
assert.equal(config.db.port, 55322)
const actor = '33333333-3333-4333-8333-333333333333'
const script = '80000000-0000-4000-8000-000000000001'
const list = '80000000-0000-4000-8000-000000000002'
const env = Object.fromEntries(['PATH','HOME','DOCKER_HOST','DOCKER_CONTEXT']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]))
const auth = `set local role authenticated;
  select set_config('request.jwt.claim.sub','${actor}',true);
  select set_config('request.jwt.claims','{"sub":"${actor}","role":"authenticated"}',true);`

function sql(text) {
  const child = spawn('docker', ['exec','-i','supabase_db_oculyr-local','psql','-X','-U','postgres',
    '-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-At'], { env, stdio: ['pipe','pipe','pipe'] })
  let output = ''; let errors = ''; let ready
  const locked = new Promise(resolve => { ready = resolve })
  child.stdout.on('data', chunk => { output += chunk; if (output.includes('LOCKED')) ready() })
  child.stderr.on('data', chunk => { errors += chunk })
  const timeout = setTimeout(() => child.kill('SIGKILL'), 20_000)
  const done = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', code => { clearTimeout(timeout); resolve({ code, output, errors }) })
  })
  child.stdin.end(`set statement_timeout = '10s'; set lock_timeout = '8s';\n${text}`)
  return { done, locked }
}
async function succeeds(text) {
  const result = await sql(text).done
  assert.equal(result.code, 0, 'Local concurrency fixture/query failed (SQL output withheld)')
  return result.output
}
try {
  await succeeds(`insert into auth.users(id) values ('${actor}');
    insert into public.scripts(id,owner_id,title) values ('${script}','${actor}','Initial');
    insert into public.setlists(id,owner_id,name) values ('${list}','${actor}','Initial');`)
  for (const kind of ['script','setlist']) {
    const call = kind === 'script'
      ? `public.save_script('${script}',0,'{"title":"Winner"}','[]')`
      : `public.save_setlist('${list}',0,'Winner','[]')`
    const first = sql(`begin; ${auth} select (${call}).version; select 'LOCKED'; select pg_sleep(1); commit;`)
    await Promise.race([first.locked, first.done.then(() => { throw new Error('Writer exited before lock marker') })])
    const second = sql(`begin; ${auth} select (${call}).version; commit;`)
    const [winner, loser] = await Promise.all([first.done, second.done])
    assert.equal(winner.code, 0, 'First writer must commit')
    assert.notEqual(loser.code, 0, 'Competing stale writer must fail')
    assert.match(loser.errors, /40001/, 'Competing writer must specifically fail the version check')
    const table = kind === 'script' ? 'scripts' : 'setlists'
    const id = kind === 'script' ? script : list
    const name = kind === 'script' ? 'title' : 'name'
    assert.match(await succeeds(`select ${name} || ':' || version from public.${table} where id='${id}';`), /Winner:1/)
    console.log(`PASS: concurrent ${kind} saves commit one winner and reject the stale writer.`)
  }
} finally {
  await succeeds(`delete from auth.users where id='${actor}';`)
}
