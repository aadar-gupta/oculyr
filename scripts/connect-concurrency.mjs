import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { databaseLock } from './database-lock.mjs'

const config=JSON.parse(await readFile(new URL('../supabase/config.json',import.meta.url),'utf8'))
assert.equal(config.project_id,'oculyr-local');assert.equal(config.db.port,55322)
const lock=await databaseLock()
const env=Object.fromEntries(['PATH','HOME','DOCKER_HOST','DOCKER_CONTEXT']
  .filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]))
const actor='88888888-8888-4888-8888-888888888881'
const other='88888888-8888-4888-8888-888888888882'
const script='88888888-8888-4888-8888-888888888883'
const readDevice='88888888-8888-4888-8888-888888888884'
const cue='88888888-8888-4888-8888-888888888885'
const hash=n=>`decode(repeat('${n}',32),'hex')`
let sessionNumber=0
function sql(text,hold=false) {
  const application=`oculyr-connect-${process.pid}-${sessionNumber++}`
  const child=spawn('docker',['exec','-i','supabase_db_oculyr-local','psql','-X','-U','postgres','-d','postgres',
    '-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-At'],{env,stdio:['pipe','pipe','pipe']})
  let output='';let errors='';let notify
  const locked=new Promise(resolve=>{notify=resolve})
  child.stdout.on('data',chunk=>{output+=chunk;if(output.includes('LOCKED'))notify()})
  child.stderr.on('data',chunk=>{errors+=chunk})
  const timer=setTimeout(()=>child.kill('SIGKILL'),20_000)
  const done=new Promise((resolve,reject)=>{
    child.on('error',reject)
    child.on('close',code=>{clearTimeout(timer);resolve({code,output,errors})})
  })
  child.stdin.on('error',()=>{})
  const command=`set application_name='${application}';set statement_timeout='12s';set lock_timeout='10s';\n${text}\n`
  if(hold) child.stdin.write(command)
  else child.stdin.end(command)
  const commit=()=>{if(child.exitCode===null && !child.stdin.destroyed)child.stdin.end('commit;\n')}
  return {done,locked,application,commit}
}
async function success(text){
  const result=await sql(text).done
  assert.equal(result.code,0,'Local Connect fixture/query failed (SQL output withheld)')
  return result.output
}
async function contended(first,second,expected,expiryWait=0){
  const winner=sql(`begin;${first};select 'LOCKED';`,true)
  await Promise.race([winner.locked,winner.done.then(()=>{throw new Error('Transaction exited before lock marker')})])
  const loser=sql(second)
  let finished=false
  loser.done.then(()=>{finished=true},()=>{finished=true})
  try {
    let waiting=false
    for(let attempt=0;attempt<100;attempt++){
      const observed=await success(`select exists(select 1 from pg_stat_activity where application_name='${loser.application}' and wait_event_type='Lock');`)
      if(observed.trim().split('\n').at(-1)==='t'){waiting=true;break}
      if(finished) break
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.ok(waiting,'Contender must demonstrably wait on the protected database lock')
    if(expiryWait) await new Promise(resolve=>setTimeout(resolve,expiryWait))
  } finally {winner.commit()}
  const [a,b]=await Promise.all([winner.done,loser.done])
  assert.equal(a.code,0,'First transaction must commit')
  if(expected==='success') assert.equal(b.code,0,'Waiting transaction must succeed after lock release')
  else {assert.notEqual(b.code,0,'Competing transaction must fail');assert.match(b.errors,new RegExp(expected),'Unexpected SQLSTATE')}
  return {winner:a.output,loser:b.output}
}
async function pairing(code,proof){
  const result=await success(`select public.connect_create_pairing(${hash(code)},${hash(proof)},'Race display')->>'id';`)
  const id=result.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)?.[0]
  assert.ok(id,'Pairing request identity missing')
  return id
}
try {
  await success(`insert into auth.users(id,email_confirmed_at) values ('${actor}',clock_timestamp()),('${other}',clock_timestamp());`)
  const request=await pairing('91','92')
  await contended(
    `select public.connect_account('${actor}','approve','${request}',${hash('91')})`,
    `select public.connect_account('${other}','approve','${request}',${hash('91')});`,'P0002')
  console.log('PASS: competing approvals bind exactly one owner.')
  await contended(
    `select public.connect_exchange('${request}',${hash('92')},${hash('93')})`,
    `select public.connect_exchange('${request}',${hash('92')},${hash('94')});`,'40001')
  console.log('PASS: competing exchanges consume proof exactly once.')
  await contended(
    `select public.connect_device_request(${hash('93')},'rotate',null,null,${hash('95')})`,
    `select public.connect_device_request(${hash('93')},'rotate',null,null,${hash('96')});`,'28000')
  console.log('PASS: competing rotations immediately invalidate the old credential.')
  await contended(
    `update public.devices set revoked_at=clock_timestamp() where id=(select device_id from private.pairing_requests where id='${request}')`,
    `select public.connect_device_request(${hash('95')},'me');`,'28000')
  console.log('PASS: access waiting behind committed revocation is denied.')
  const expiring=await pairing('97','98')
  await contended(
    `update private.pairing_requests set expires_at=clock_timestamp()+interval '200 milliseconds' where id='${expiring}'`,
    `select public.connect_poll_pairing('${expiring}',${hash('98')});`,'P0410',250)
  console.log('PASS: expiry is rechecked after a contended lock, not at transaction start.')
  await success(`insert into public.devices(id,owner_id,name) values ('${readDevice}','${actor}','Read display');
    insert into private.device_credentials(device_id,owner_id,credential_hash) values ('${readDevice}','${actor}',${hash('a1')});
    insert into public.scripts(id,owner_id,title,text_type,default_mode) values ('${script}','${actor}','Snapshot','song','bpm');
    insert into public.script_lines(id,owner_id,script_id,position,text) values ('${cue}','${actor}','${script}',0,'Before');`)
  const snapshot=await contended(
    `select public.connect_device_request(${hash('a1')},'script','${script}')->'cues'->0->>'text'`,
    `begin;set local role authenticated;select set_config('request.jwt.claim.sub','${actor}',true);
      select set_config('request.jwt.claims','{"sub":"${actor}","role":"authenticated"}',true);
      select (public.save_script('${script}',0,'{"title":"After"}',
        '[{"id":"${cue}","position":0,"text":"After"}]')).version;commit;`,'success')
  assert.match(snapshot.winner,/Before/)
  assert.match(await success(`select public.connect_device_request(${hash('a1')},'script','${script}')->'cues'->0->>'text';`),/After/)
  console.log('PASS: complete script downloads hold a coherent parent/cue snapshot.')
  const patch='{"bpm":94,"beats_per_cue":0.5,"bpm_countdown_beats":0,"bpm_start_offset_ms":0}'
  await contended(
    `select public.connect_save_defaults(${hash('a1')},'${script}',1,'bpm','${patch}')`,
    `select public.connect_save_defaults(${hash('a1')},'${script}',1,'bpm','${patch}');`,'40001')
  console.log('PASS: competing default saves reject the stale version.')
  // Avoid the legitimate fixed-window boundary changing the meaning of this race.
  const second=Number((await success("select extract(second from clock_timestamp())::integer;")).trim().split('\n').at(-1))
  if(second>=57) await new Promise(resolve=>setTimeout(resolve,4000))
  await contended(
    `select public.connect_budget('start-source',${hash('a2')}) from generate_series(1,5)`,
    `select public.connect_budget('start-source',${hash('a2')});`,'success')
  assert.match(await success(`select max(hits) from private.connect_budgets where subject=${hash('a2')};`),/6/)
  console.log('PASS: concurrent budget consumption preserves the limit.')
} finally {
  try {
    await success(`delete from auth.users where id in ('${actor}','${other}');
      delete from private.pairing_requests where code_hash in (${hash('91')},${hash('97')});
      delete from private.connect_budgets where subject=${hash('a2')};`)
  } finally {await lock.release()}
}
