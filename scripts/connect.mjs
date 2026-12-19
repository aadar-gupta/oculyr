import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { databaseLock } from './database-lock.mjs'
import { startLocalConnect } from './connect-runtime.mjs'
import { hasSecrets, redactSecrets } from './secret-redaction.mjs'

if (process.argv.length !== 2) throw new Error('Connect tests accept no remote targets or extra flags.')
const root = fileURLToPath(new URL('../', import.meta.url))
const local = `${root}/test-results/database-local`
const env = Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_HOST','DOCKER_CONTEXT','CI']
  .filter(key => process.env[key] !== undefined).map(key => [key,process.env[key]]))
const secrets = []
function redact(text) {
  return redactSecrets(text,secrets)
    .replace(/^.*(?:authorization|service.role|sb_secret|password).*$/gim,'[redacted credential line]')
}
function run(binary,args,{ capture=false }={}) {
  return new Promise((resolve,reject) => {
    const child = spawn(binary,args,{ cwd:root,env,stdio:['ignore','pipe','pipe'] })
    let output=''
    const data = chunk => { output += chunk; if (output.length>4_000_000) output=output.slice(-2_000_000) }
    child.stdout.on('data',data)
    child.stderr.on('data',chunk => { if (!capture) data(chunk) })
    child.on('error',() => reject(new Error('Local Connect command unavailable.')))
    child.on('close',code => {
      if (!capture) console.log(redact(output))
      if (code===0) resolve(output)
      else reject(new Error('Local Connect command failed; sensitive output was withheld.'))
    })
  })
}
const lock = await databaseLock()
env.OCULYR_DB_LOCK_TOKEN = lock.token
let runtime
let expirySeeded=false
let guestCounterSeeded=false
const reportFile=`${root}/test-results/connect.xml`
const expiredId='99999999-9999-4999-8999-999999999991'
const expiredOfferOwner='99999999-9999-4999-8999-999999999992'
const localSql=text=>run('docker',['exec','supabase_db_oculyr-local','psql','-X','-U','postgres',
  '-d','postgres','-v','ON_ERROR_STOP=1','-c',text],{capture:true})
try {
  await rm(reportFile,{force:true})
  await run(process.execPath,['scripts/database.mjs','stop'])
  await run(process.execPath,['scripts/database.mjs','start'])
  await run(process.execPath,['scripts/database.mjs','reset'])
  // Test-only aggregate visibility, never a production table-read grant.
  await localSql(`begin;
    create function public.oculyr_test_guest_account_counts() returns jsonb
    language sql security definer set search_path='' as $$
      select jsonb_build_array((select count(*) from auth.users),(select count(*) from public.profiles),
        (select count(*) from public.user_preferences),(select count(*) from public.scripts),
        (select count(*) from public.script_lines),(select count(*) from public.folders));
    $$;
    revoke all on function public.oculyr_test_guest_account_counts() from public,anon,authenticated;
    grant execute on function public.oculyr_test_guest_account_counts() to service_role;
    notify pgrst,'reload schema';
    commit;`)
  guestCounterSeeded=true
  let status
  try {
    status = JSON.parse(await run(`${root}/node_modules/.bin/supabase`,
      ['status','--workdir',local,'--output','json'],{ capture:true }))
  } catch { throw new Error('Local test status could not be read; credential-bearing output was withheld.') }
  for (const value of Object.values(status)) if (typeof value==='string') secrets.push(value)
  env.OCULYR_CONNECT_PUBLIC_KEY = status.PUBLISHABLE_KEY ?? status.ANON_KEY
  env.OCULYR_CONNECT_SERVICE_KEY = status.SERVICE_ROLE_KEY ?? status.SECRET_KEY
  if (!env.OCULYR_CONNECT_PUBLIC_KEY || !env.OCULYR_CONNECT_SERVICE_KEY) throw new Error('Local test configuration unavailable.')
  env.OCULYR_CONNECT_PASSWORD = randomBytes(24).toString('base64url')
  env.OCULYR_CONNECT_EXPIRED_PROOF = randomBytes(32).toString('base64url')
  secrets.push(env.OCULYR_CONNECT_PASSWORD,env.OCULYR_CONNECT_EXPIRED_PROOF)
  const expiredHash=createHash('sha256').update(env.OCULYR_CONNECT_EXPIRED_PROOF).digest('hex')
  const expiredOfferHash=createHash('sha256').update('offer-claim:v1:oculyr_claim_v1_'+env.OCULYR_CONNECT_EXPIRED_PROOF).digest('hex')
  await localSql(`insert into private.pairing_requests(id,code_hash,proof_hash,created_at,expires_at)
    values ('${expiredId}',decode(repeat('d1',32),'hex'),decode('${expiredHash}','hex'),
      clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '1 minute');
    insert into private.session_handoffs(id,code_hash,proof_hash,created_at,expires_at)
    values ('${expiredId}',decode(repeat('d2',32),'hex'),decode('${expiredHash}','hex'),
      clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '1 minute');
    insert into auth.users(id,email_confirmed_at) values ('${expiredOfferOwner}',clock_timestamp());
    insert into private.session_offers(id,owner_id,script_id,script_version,claim_hash,snapshot,created_at,expires_at)
      values ('${expiredId}','${expiredOfferOwner}','99999999-9999-4999-8999-999999999993',0,decode('${expiredOfferHash}','hex'),
      '{"requestId":"${expiredId}","script":{},"cues":[]}',clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '1 minute');`)
  expirySeeded=true
  runtime = await startLocalConnect(env)
  secrets.push(runtime.hashKey)
  // Generated local-only signing material lets fixtures avoid spending the
  // receiver's separately tested five-start quota. Never print or persist it.
  env.OCULYR_CONNECT_HASH_KEY = runtime.hashKey
  await run(process.execPath,['scripts/database.mjs','verify'])
  await run('npm',['run','build:packages'])
  await run('deno',['check','--frozen','--config','supabase/functions/deno.json','supabase/functions/connect/index.ts','supabase/functions/connect-account/index.ts'])
  await run('deno',['lint','--config','supabase/functions/deno.json','supabase/functions','supabase/tests/functions'])
  try {
    await run('deno',['test','--frozen','--config','supabase/tests/functions/deno.json','--junit-path',reportFile,
      '--allow-net=127.0.0.1:55321','--allow-env=OCULYR_CONNECT_PUBLIC_KEY,OCULYR_CONNECT_SERVICE_KEY,OCULYR_CONNECT_PASSWORD,OCULYR_CONNECT_EXPIRED_PROOF,OCULYR_CONNECT_HASH_KEY',
      'supabase/tests/functions'])
  } finally {
    const report=await readFile(reportFile,'utf8').catch(()=>null)
    const protectedValues=[env.OCULYR_CONNECT_SERVICE_KEY,env.OCULYR_CONNECT_PASSWORD,env.OCULYR_CONNECT_EXPIRED_PROOF,runtime.hashKey]
    if(report && hasSecrets(report,protectedValues)) {
      await rm(reportFile,{force:true})
      throw new Error('Unsafe credential-bearing Connect report was suppressed.')
    }
  }
} finally {
  try {
    try {
      await runtime?.stop()
      if(guestCounterSeeded) await localSql('drop function public.oculyr_test_guest_account_counts();')
      if(expirySeeded) await localSql(`delete from private.pairing_requests where id='${expiredId}';
        delete from private.session_handoffs where id='${expiredId}';
        delete from auth.users where id='${expiredOfferOwner}';`)
    } finally { await run(process.execPath,['scripts/database.mjs','stop']) }
  } finally {
    await lock.release()
  }
}
