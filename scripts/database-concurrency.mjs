import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'

const config = JSON.parse(await readFile(new URL('../supabase/config.json', import.meta.url), 'utf8'))
assert.equal(config.project_id, 'oculyr-local')
assert.equal(config.db.port, 55322)
const actor = '33333333-3333-4333-8333-333333333333'
const script = '80000000-0000-4000-8000-000000000001'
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
  await succeeds(`insert into auth.users(id,email_confirmed_at) values ('${actor}',clock_timestamp());
    insert into public.scripts(id,owner_id,title) values ('${script}','${actor}','Initial');`)
  {
    const call = `public.save_script('${script}',0,'{"title":"Winner"}','[]')`
    const first = sql(`begin; ${auth} select (${call}).version; select 'LOCKED'; select pg_sleep(1); commit;`)
    await Promise.race([first.locked, first.done.then(() => { throw new Error('Writer exited before lock marker') })])
    const second = sql(`begin; ${auth} select (${call}).version; commit;`)
    const [winner, loser] = await Promise.all([first.done, second.done])
    assert.equal(winner.code, 0, 'First writer must commit')
    assert.notEqual(loser.code, 0, 'Competing stale writer must fail')
    assert.match(loser.errors, /40001/, 'Competing writer must specifically fail the version check')
    assert.match(await succeeds(`select title || ':' || version from public.scripts where id='${script}';`), /Winner:1/)
    console.log('PASS: concurrent script saves commit one winner and reject the stale writer.')
  }
  for (const version of [0, 1]) {
    const focus = JSON.stringify([{ sport: 'cricket', provider: 'test', kind: 'team', id: `team-${version}` }])
    const call = `public.save_sports_preferences(${version},'${focus}'::jsonb)`
    const first = sql(`begin; ${auth} select ${call}; select 'LOCKED'; select pg_sleep(1); commit;`)
    await Promise.race([first.locked, first.done.then(() => { throw new Error('Sports writer exited before lock marker') })])
    const second = sql(`begin; ${auth} select ${call}; commit;`)
    const [winner, loser] = await Promise.all([first.done, second.done])
    assert.equal(winner.code, 0, 'First sports writer must commit')
    assert.notEqual(loser.code, 0, 'Competing sports writer must fail')
    assert.match(loser.errors, /40001/, 'Queued sports writer must recheck the locked version')
    assert.match(await succeeds(`select version from public.user_sports_preferences where owner_id='${actor}';`),
      new RegExp(`\\b${version + 1}\\b`))
    console.log(`PASS: concurrent sports ${version === 0 ? 'first saves' : 'updates'} commit one winner and reject stale writes.`)
  }
  for (const deletingFirst of [true, false]) {
    const parent = `81000000-0000-4000-8000-00000000000${deletingFirst ? '1' : '2'}`
    const child = `82000000-0000-4000-8000-00000000000${deletingFirst ? '1' : '2'}`
    await succeeds(`insert into public.folders(id,owner_id,name) values ('${parent}','${actor}','Parent ${parent}');`)
    const remove = `delete from public.folders where id='${parent}'`
    const create = `insert into public.folders(id,owner_id,name,parent_id) values ('${child}','${actor}','Child ${child}','${parent}')`
    const first = sql(`begin; ${auth} ${deletingFirst ? remove : create}; select 'LOCKED'; select pg_sleep(1); commit;`)
    await Promise.race([first.locked, first.done.then(() => { throw new Error('Folder writer exited before lock marker') })])
    const second = sql(`begin; ${auth} ${deletingFirst ? create : remove}; commit;`)
    const [winner, loser] = await Promise.all([first.done, second.done])
    assert.equal(winner.code, 0, 'First folder operation must commit')
    assert.notEqual(loser.code, 0, 'Conflicting folder operation must fail')
    assert.match(loser.errors, /23503/, 'Folder contention must specifically preserve the parent foreign key')
    assert.match(await succeeds(`select count(*) from public.folders where owner_id='${actor}' and id in ('${parent}','${child}');`),
      new RegExp(`\\b${deletingFirst ? 0 : 2}\\b`))
    console.log(`PASS: ${deletingFirst ? 'parent deletion' : 'child creation'} wins contention without orphaning or recursive deletion.`)
  }
  {
    const a = '83000000-0000-4000-8000-000000000001'
    const b = '83000000-0000-4000-8000-000000000002'
    await succeeds(`insert into public.folders(id,owner_id,name) values
      ('${a}','${actor}','Move A'),('${b}','${actor}','Move B');`)
    const move = (id, parent) => `public.move_folder('${id}',(select updated_at from public.folders where id='${id}'),'${parent}')`
    const first = sql(`begin; ${auth} select ${move(a, b)}; select 'LOCKED'; select pg_sleep(1); commit;`)
    await Promise.race([first.locked, first.done.then(() => { throw new Error('Folder move exited before lock marker') })])
    const second = sql(`begin; ${auth} select ${move(b, a)}; commit;`)
    const [winner, loser] = await Promise.all([first.done, second.done])
    assert.equal(winner.code, 0, 'First folder move must commit')
    assert.notEqual(loser.code, 0, 'Queued cross-move must fail')
    assert.match(loser.errors, /23514/, 'Queued move must see the committed ancestry and reject a cycle')
    console.log('PASS: concurrent cross-moves recheck committed ancestry and cannot create a cycle.')
  }
} finally {
  await succeeds(`delete from auth.users where id='${actor}';`)
}
