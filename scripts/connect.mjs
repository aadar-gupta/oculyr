import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databaseLock } from './database-lock.mjs'

if (process.argv.length !== 2) throw new Error('Connect tests accept no remote targets or extra flags.')
const root = fileURLToPath(new URL('../', import.meta.url))
const local = `${root}/test-results/database-local`
const env = Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_HOST','DOCKER_CONTEXT','CI']
  .filter(key => process.env[key] !== undefined).map(key => [key,process.env[key]]))
const secrets = []
function redact(text) {
  for (const value of secrets) if (value) text = text.replaceAll(value,'[redacted]')
  return text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[redacted token]')
    .replace(/oculyr_device_v1_[A-Za-z0-9_-]{43}/g,'[redacted device credential]')
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi,'[redacted database URL]')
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
let serving
let temporary
let expirySeeded=false
const reportFile=`${root}/test-results/connect.xml`
const expiredId='99999999-9999-4999-8999-999999999991'
const localSql=text=>run('docker',['exec','supabase_db_oculyr-local','psql','-X','-U','postgres',
  '-d','postgres','-v','ON_ERROR_STOP=1','-c',text],{capture:true})
try {
  await rm(reportFile,{force:true})
  await run(process.execPath,['scripts/database.mjs','stop'])
  await run(process.execPath,['scripts/database.mjs','start'])
  await run(process.execPath,['scripts/database.mjs','reset'])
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
  const hashKey = randomBytes(32).toString('hex')
  secrets.push(env.OCULYR_CONNECT_PASSWORD,env.OCULYR_CONNECT_EXPIRED_PROOF,hashKey)
  const expiredHash=createHash('sha256').update(env.OCULYR_CONNECT_EXPIRED_PROOF).digest('hex')
  await localSql(`insert into private.pairing_requests(id,code_hash,proof_hash,created_at,expires_at)
    values ('${expiredId}',decode(repeat('d1',32),'hex'),decode('${expiredHash}','hex'),
      clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '1 minute');`)
  expirySeeded=true
  temporary = await mkdtemp(join(tmpdir(),'oculyr-connect-'))
  const envFile=join(temporary,'runtime.env')
  await writeFile(envFile,`CONNECT_HASH_KEY=${hashKey}\nCONNECT_ALLOWED_ORIGINS=http://127.0.0.1:4174,http://127.0.0.1:4176\n`,{mode:0o600})
  let runtimeOutput=''
  serving=spawn(`${root}/node_modules/.bin/supabase`,['functions','serve','--workdir',local,
    '--network-id','oculyr-local-loopback','--env-file',envFile],{cwd:root,env,stdio:['ignore','pipe','pipe']})
  const collect = chunk => { runtimeOutput += chunk; if (runtimeOutput.length>1_000_000) runtimeOutput=runtimeOutput.slice(-500_000) }
  serving.stdout.on('data',collect); serving.stderr.on('data',collect)
  let ready=false
  let readinessStatus=0
  let readinessCode='no response'
  for (let attempt=0;attempt<120;attempt++) {
    if (serving.exitCode!==null) break
    try {
      const response=await fetch('http://127.0.0.1:55321/functions/v1/connect/device',{signal:AbortSignal.timeout(2000)})
      const data=await response.json()
      readinessStatus=response.status
      readinessCode=['unavailable','unauthorized','rate_limited','invalid_request'].includes(data.error) ? data.error : 'non-Connect response'
      if (response.status===401 && data.error==='unauthorized') { ready=true; break }
    } catch {}
    await new Promise(resolve=>setTimeout(resolve,500))
  }
  if (!ready) {
    console.log(redact(runtimeOutput))
    throw new Error(`Local Connect runtime did not become ready (${readinessStatus}, ${readinessCode}).`)
  }
  await run(process.execPath,['scripts/database.mjs','verify'])
  await run('npm',['run','build:packages'])
  await run('deno',['check','--frozen','--config','supabase/functions/deno.json','supabase/functions/connect/index.ts','supabase/functions/connect-account/index.ts'])
  await run('deno',['lint','--config','supabase/functions/deno.json','supabase/functions','supabase/tests/functions'])
  try {
    await run('deno',['test','--frozen','--config','supabase/tests/functions/deno.json','--junit-path',reportFile,
      '--allow-net=127.0.0.1:55321','--allow-env=OCULYR_CONNECT_PUBLIC_KEY,OCULYR_CONNECT_SERVICE_KEY,OCULYR_CONNECT_PASSWORD,OCULYR_CONNECT_EXPIRED_PROOF',
      'supabase/tests/functions'])
  } finally {
    const report=await readFile(reportFile,'utf8').catch(()=>null)
    const protectedValues=[env.OCULYR_CONNECT_SERVICE_KEY,env.OCULYR_CONNECT_PASSWORD,env.OCULYR_CONNECT_EXPIRED_PROOF,hashKey]
    if(report && (protectedValues.some(value=>value && report.includes(value))
      || /oculyr_device_v1_[A-Za-z0-9_-]{43}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(report))) {
      await rm(reportFile,{force:true})
      throw new Error('Unsafe credential-bearing Connect report was suppressed.')
    }
  }
} finally {
  if (serving && serving.exitCode===null) {
    serving.kill('SIGTERM')
    await Promise.race([new Promise(resolve=>serving.once('close',resolve)),new Promise(resolve=>setTimeout(resolve,3000))])
    if (serving.exitCode===null) serving.kill('SIGKILL')
  }
  try {
    try {
      if(expirySeeded) await localSql(`delete from private.pairing_requests where id='${expiredId}';`)
    } finally { await run(process.execPath,['scripts/database.mjs','stop']) }
  } finally {
    if (temporary) await rm(temporary,{recursive:true,force:true})
    await lock.release()
  }
}
