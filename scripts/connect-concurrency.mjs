import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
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
const handoffs=[]
const glassesRequests=[]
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
    if(!waiting && finished){
      const result=await loser.done
      const state=/ERROR:\s+([A-Z0-9]{5}):/.exec(result.errors)?.[1] ?? 'none'
      assert.fail(`Contender exited before the protected lock (SQLSTATE ${state}); SQL output withheld`)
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
async function handoff(code,proof){
  const result=await success(`select public.handoff_create(${hash(code)},${hash(proof)})->>'id';`)
  const id=result.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)?.[0]
  assert.ok(id,'Handoff request identity missing')
  handoffs.push(id)
  return id
}
const issueOffer=(id,claim)=>`select public.offer_create('${actor}','${id}','${script}',
  (select version from public.scripts where id='${script}'),${hash(claim)})`
async function offer(claim){
  const id=randomUUID()
  await success(issueOffer(id,claim)+';')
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
  const attach=(request,code)=>`select public.handoff_account('${actor}','attach','${request}',${hash(code)},'${script}',
    (select version from public.scripts where id='${script}'))`
  const one=await handoff('b1','b2')
  await contended(attach(one,'b1'),attach(one,'b1')+';','P0002')
  console.log('PASS: competing handoff attachments select exactly one immutable snapshot.')
  await contended(`select public.handoff_receive('${one}',${hash('b2')},'consume')`,
    `select public.handoff_receive('${one}',${hash('b2')},'consume');`,'P0002')
  console.log('PASS: competing handoff consumers have exactly one payload recipient.')
  const cancelled=await handoff('b3','b4')
  await success(attach(cancelled,'b3')+';')
  await contended(`select public.handoff_account('${actor}','cancel','${cancelled}')`,
    `select public.handoff_receive('${cancelled}',${hash('b4')},'consume');`,'P0002')
  console.log('PASS: a consume waiting behind sender cancellation cannot retrieve text.')
  const coherent=await handoff('b5','b6')
  await contended(attach(coherent,'b5'),
    `begin;update public.scripts set title='Handoff after' where id='${script}';
      update public.script_lines set text='Handoff after' where id='${cue}';commit;`,'success')
  const delivered=await success(`select public.handoff_receive('${coherent}',${hash('b6')},'consume')->'cues'->0->>'text';`)
  assert.match(delivered,/After/)
  assert.doesNotMatch(delivered,/Handoff after/)
  console.log('PASS: attachment holds a coherent parent/cue snapshot while Studio saves wait.')
  const expires=await handoff('b7','b8')
  await success(attach(expires,'b7')+';')
  await contended(`update private.session_handoffs set expires_at=clock_timestamp()+interval '200 milliseconds' where id='${expires}'`,
    `select public.handoff_receive('${expires}',${hash('b8')},'consume');`,'P0410',250)
  console.log('PASS: consume rechecks handoff expiry after its protected lock wait.')
  const statusConsumed=await handoff('bb','bc')
  await success(attach(statusConsumed,'bb')+';')
  const afterConsume=await contended(`select public.handoff_receive('${statusConsumed}',${hash('bc')},'consume')`,
    `select public.handoff_status('${actor}','${statusConsumed}');`,'success')
  assert.match(afterConsume.loser,/"state": "consumed"/)
  assert.doesNotMatch(afterConsume.loser,/"(?:snapshot|proof_hash|code_hash|script|cues)"\s*:/)
  console.log('PASS: owner status waiting behind consume reports consumed metadata, never private text.')
  const statusCancelled=await handoff('bd','be')
  await success(attach(statusCancelled,'bd')+';')
  const afterCancel=await contended(`select public.handoff_account('${actor}','cancel','${statusCancelled}')`,
    `select public.handoff_status('${actor}','${statusCancelled}');`,'success')
  assert.match(afterCancel.loser,/"state": "cancelled"/)
  console.log('PASS: owner status waiting behind cancellation reports cancelled.')
  const statusExpired=await handoff('bf','c0')
  await success(attach(statusExpired,'bf')+';')
  const afterExpiry=await contended(
    `update private.session_handoffs set expires_at=clock_timestamp()+interval '200 milliseconds' where id='${statusExpired}'`,
    `select public.handoff_status('${actor}','${statusExpired}');`,'success',250)
  assert.match(afterExpiry.loser,/"state": "expired"/)
  assert.match(await success(`select snapshot is null and proof_hash is null and code_hash is null
    from private.session_handoffs where id='${statusExpired}';`),/t/)
  console.log('PASS: owner status rechecks expiry after waiting and clears expired authority.')
  const blocked=await handoff('b9','ba')
  await success(`update private.session_handoffs set expires_at=clock_timestamp()+interval '2 seconds' where id='${blocked}';`)
  await contended(`select id from public.scripts where id='${script}' for update`,attach(blocked,'b9')+';','P0410',2100)
  console.log('PASS: attachment rechecks expiry after waiting for the saved-script lock.')
  const guestText=JSON.stringify({title:'Synthetic guest race',description:'',textType:'speech',defaultMode:'manual',
    presets:{bpm:{bpm:120,beatsPerCue:4,countdownBeats:0,startOffsetMs:0},
      time:{durationMs:4000,countdownMs:0,startOffsetMs:0},manual:{countdownMs:0,startCueIndex:0}},
    cues:[{id:randomUUID(),position:0,text:'Synthetic guest cue',beatOverride:null,durationOverrideMs:null}]})
  const guestAttach=(request,code,sender='e1')=>`select public.guest_handoff('attach','${request}',${hash(code)},${hash(sender)},'${guestText}')`
  const guestManage=(request,action='status',sender='e1')=>`select public.guest_handoff('${action}','${request}',null,${hash(sender)})`
  const accountWins=await handoff('d1','d2')
  await contended(attach(accountWins,'d1'),guestAttach(accountWins,'d1')+';','P0002')
  console.log('PASS: account attachment wins against a blocked guest without changing account ownership.')
  const guestWins=await handoff('d3','d4')
  await contended(guestAttach(guestWins,'d3'),attach(guestWins,'d3')+';','P0002')
  console.log('PASS: guest attachment wins against a blocked account without creating account data.')
  const guestRace=await handoff('d5','d6')
  await contended(guestAttach(guestRace,'d5'),guestAttach(guestRace,'d5','e2')+';','P0002')
  console.log('PASS: competing guest attachment proofs select exactly one sender.')
  const guestStatus=await handoff('d7','d8')
  const statusAfterAttach=await contended(guestAttach(guestStatus,'d7'),guestManage(guestStatus)+';','success')
  assert.match(statusAfterAttach.loser,/"state": "ready"/)
  console.log('PASS: guest status waits behind attachment and authenticates the committed sender.')
  const guestCancel=await handoff('d9','da')
  const cancelAfterAttach=await contended(guestAttach(guestCancel,'d9'),guestManage(guestCancel,'cancel')+';','success')
  assert.match(cancelAfterAttach.loser,/"state": "cancelled"/)
  console.log('PASS: guest cancellation queued behind attachment cannot lose management authority prematurely.')
  const cancelBeforeConsume=await handoff('db','dc')
  await success(guestAttach(cancelBeforeConsume,'db')+';')
  await contended(guestManage(cancelBeforeConsume,'cancel'),
    `select public.handoff_receive('${cancelBeforeConsume}',${hash('dc')},'consume');`,'P0002')
  console.log('PASS: a receive waiting behind guest cancellation cannot retrieve the snapshot.')
  const consumeBeforeCancel=await handoff('dd','de')
  await success(guestAttach(consumeBeforeCancel,'dd')+';')
  const actualConsumed=await contended(`select public.handoff_receive('${consumeBeforeCancel}',${hash('de')},'consume')`,
    guestManage(consumeBeforeCancel,'cancel')+';','success')
  assert.match(actualConsumed.loser,/"state": "consumed"/)
  console.log('PASS: guest cancellation waiting behind consumption reports the actual consumed state.')
  const healthRace=await handoff('df','e0')
  try {
    await contended(`select id from private.session_handoffs where id='${healthRace}' for update;
      select cron.alter_job((select jobid from cron.job where jobname='oculyr-handoff-cleanup-v1'),active:=false)`,
      guestAttach(healthRace,'df')+';','55000')
  } finally {await success("select cron.alter_job((select jobid from cron.job where jobname='oculyr-handoff-cleanup-v1'),active:=true);")}
  console.log('PASS: a guest attach waiting on a row lock rechecks disabled cleanup before accepting content.')
  const expiredGuest=await handoff('e3','e4')
  await contended(`update private.session_handoffs set expires_at=clock_timestamp()+interval '200 milliseconds' where id='${expiredGuest}'`,
    guestAttach(expiredGuest,'e3')+';','P0002',250)
  console.log('PASS: waiting guest attachment rechecks access expiry after lock release.')
  const swept=randomUUID();handoffs.push(swept)
  await success(`insert into private.session_handoffs(id,attachment_kind,guest_sender_hash,state,created_at,expires_at)
    values ('${swept}','guest',${hash('e5')},'expired',clock_timestamp()-interval '6 days 1 hour',
      clock_timestamp()-interval '6 days 55 minutes');`)
  const held=sql(`begin;select id from private.session_handoffs where id='${swept}' for update;select 'LOCKED';`,true)
  await held.locked
  try {
    await success('select private.cleanup_handoffs();')
    assert.match(await success(`select exists(select 1 from private.session_handoffs where id='${swept}');`),/t/)
    assert.match(await success('select public.guest_retention_ready();'),/f/)
  } finally {held.commit();await held.done}
  let deleted=false
  for(let attempt=0;attempt<100;attempt++){
    const observed=await success(`select exists(select 1 from private.session_handoffs where id='${swept}');`)
    if(observed.trim().split('\n').at(-1)==='f'){deleted=true;break}
    await new Promise(resolve=>setTimeout(resolve,200))
  }
  assert.ok(deleted,'Real scheduled cleanup must remove old guest rows without request traffic or a manual sweep after unlock')
  console.log('PASS: locked-row retention fails closed, then the real scheduled janitor deletes it without handoff traffic.')
  const glasses=async(code,proof)=>{
    const result=await success(`select public.glasses_pair('start',p_code:=${hash(code)},p_proof:=${hash(proof)},p_name:='Synthetic race glasses')->>'id';`)
    const id=result.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)?.[0]
    assert.ok(id);glassesRequests.push(id);return id
  }
  const glassesApprove=(id,code,owner=actor)=>`select public.glasses_account('${owner}','approve','${id}',${hash(code)})`
  const glassesExchange=(id,proof,token)=>`select public.glasses_pair('exchange','${id}',p_proof:=${hash(proof)},p_credential:=${hash(token)})`
  const glassesRace=await glasses('e6','e7')
  await contended(glassesApprove(glassesRace,'e6'),glassesApprove(glassesRace,'e6',other)+';','P0002')
  console.log('PASS: competing glasses approvals select one verified owner.')
  await contended(glassesExchange(glassesRace,'e7','e8'),glassesExchange(glassesRace,'e7','e9')+';','P0002')
  console.log('PASS: glasses exchange is atomic and cannot replay its one-time credential.')
  await contended(`select public.glasses_account('${actor}','revoke',
    (select connection_id from private.glasses_pairings where id='${glassesRace}'))`,
    `select public.glasses_read(${hash('e8')},'text','${script}');`,'28000')
  console.log('PASS: library reads waiting behind glasses revocation receive no text.')
  const glassesExpiry=await glasses('ea','eb')
  await success(glassesApprove(glassesExpiry,'ea')+';')
  await contended(`update private.glasses_pairings set expires_at=clock_timestamp()+interval '200 milliseconds' where id='${glassesExpiry}'`,
    glassesExchange(glassesExpiry,'eb','ec')+';','P0410',250)
  console.log('PASS: glasses exchange rechecks expiry after a protected lock wait.')
  const glassesCancel=await glasses('ed','ee')
  await success(glassesApprove(glassesCancel,'ed')+';')
  await contended(`select public.glasses_pair('cancel','${glassesCancel}',p_proof:=${hash('ee')})`,
    glassesExchange(glassesCancel,'ee','ef')+';','P0002')
  console.log('PASS: glasses cancellation winning exchange revokes its pending connection.')
  const searchDevice=randomUUID()
  await success(`insert into private.glasses_connections(id,owner_id,name,credential_hash)
    values('${searchDevice}','${actor}','Synthetic search race',${hash('f1')});`)
  await contended(`update private.glasses_connections set revoked_at=clock_timestamp(),credential_hash=null where id='${searchDevice}'`,
    `select public.glasses_search(${hash('f1')},'Handoff');`,'28000')
  console.log('PASS: title search waiting behind committed glasses revocation receives no metadata.')
  const verifiedSearchDevice=randomUUID()
  await success(`insert into private.glasses_connections(id,owner_id,name,credential_hash)
    values('${verifiedSearchDevice}','${actor}','Synthetic verification race',${hash('f2')});`)
  try {
    await contended(`select id from private.glasses_connections where id='${verifiedSearchDevice}' for update;
      update auth.users set email_confirmed_at=null where id='${actor}'`,
      `select public.glasses_search(${hash('f2')},'Handoff');`,'42501')
  } finally {await success(`update auth.users set email_confirmed_at=clock_timestamp() where id='${actor}';`)}
  console.log('PASS: queued title search rechecks verified-account eligibility after its connection lock.')
  const hierarchyDevice=randomUUID()
  const rootA=randomUUID();const rootB=randomUUID();const childFolder=randomUUID();const leafFolder=randomUUID()
  await success(`insert into public.folders(id,owner_id,name) values
    ('${rootA}','${actor}','Hierarchy race A'),('${rootB}','${actor}','Hierarchy race B');
    insert into public.folders(id,owner_id,parent_id,name) values
    ('${childFolder}','${actor}','${rootA}','Hierarchy race child'),
    ('${leafFolder}','${actor}','${rootA}','Hierarchy race leaf');
    insert into private.glasses_connections(id,owner_id,name,credential_hash)
    values('${hierarchyDevice}','${actor}','Synthetic hierarchy race',${hash('f3')});`)
  const browseFolder=id=>`select public.glasses_browse(${hash('f3')},'${id}')`
  const moveFolder=parent=>`select set_config('request.jwt.claim.sub','${actor}',true);
    select set_config('request.jwt.claims','{"sub":"${actor}","role":"authenticated"}',true);
    select public.move_folder('${childFolder}',(select updated_at from public.folders where id='${childFolder}'),'${parent}')`
  const moved=await contended(moveFolder(rootB),browseFolder(childFolder)+';','success')
  assert.match(moved.loser,new RegExp(`"parent_id": "${rootB}"`))
  assert.doesNotMatch(moved.loser,new RegExp(`"id": "${rootA}"`))
  console.log('PASS: hierarchy browse queued behind a move observes only the committed parent context.')
  const stable=await contended(browseFolder(rootB),'begin;'+moveFolder(rootA)+';commit;','success')
  assert.match(stable.winner,new RegExp(childFolder))
  assert.match(await success(browseFolder(rootB)+`->'folders'->'items';`),/\[\]/)
  assert.match(await success(browseFolder(rootA)+`->'folders'->'items';`),new RegExp(childFolder))
  console.log('PASS: a hierarchy read holds one coherent location while a competing move waits.')
  await contended(`select id from private.glasses_connections where id='${hierarchyDevice}' for update;
    delete from public.folders where id='${leafFolder}'`,browseFolder(leafFolder)+';','P0002')
  console.log('PASS: hierarchy browse waiting behind a deleted location returns unavailable, not an empty success.')
  try {
    await contended(`select pg_advisory_xact_lock(hashtextextended('${actor}',220002));
      update auth.users set email_confirmed_at=null where id='${actor}'`,browseFolder(rootA)+';','42501')
  } finally {await success(`update auth.users set email_confirmed_at=clock_timestamp() where id='${actor}';`)}
  console.log('PASS: hierarchy browse rechecks account eligibility after the hierarchy lock wait.')
  await contended(`update private.glasses_connections set revoked_at=clock_timestamp(),credential_hash=null
    where id='${hierarchyDevice}'`,browseFolder(rootA)+';','28000')
  console.log('PASS: hierarchy metadata waiting behind revocation is denied.')
  const qrSnapshot=randomUUID()
  await contended(issueOffer(qrSnapshot,'c1'),
    `begin;update public.scripts set title='QR after' where id='${script}';
      update public.script_lines set text='QR after' where id='${cue}';commit;`,'success')
  assert.match(await success(`select public.offer_claim('${qrSnapshot}',${hash('c1')})->'cues'->0->>'text';`),/Handoff after/)
  console.log('PASS: Studio-issued QR freezes a coherent snapshot before later saves.')
  const competing=await offer('c2')
  await contended(`select public.offer_claim('${competing}',${hash('c2')})`,
    `select public.offer_claim('${competing}',${hash('c2')});`,'P0002')
  console.log('PASS: competing QR claims have exactly one snapshot recipient.')
  const revokeQr=await offer('c3')
  await contended(`select public.offer_account('${actor}','${revokeQr}','cancel')`,
    `select public.offer_claim('${revokeQr}',${hash('c3')});`,'P0002')
  console.log('PASS: a claim waiting behind QR cancellation receives no text.')
  const claimedQr=await offer('c4')
  const lateCancel=await contended(`select public.offer_claim('${claimedQr}',${hash('c4')})`,
    `select public.offer_account('${actor}','${claimedQr}','cancel');`,'success')
  assert.match(lateCancel.loser,/"state": "claimed"/)
  console.log('PASS: cancellation waiting behind a claim reports claimed, not recalled.')
  const expiredQr=await offer('c5')
  await contended(`update private.session_offers set expires_at=clock_timestamp()+interval '200 milliseconds' where id='${expiredQr}'`,
    `select public.offer_claim('${expiredQr}',${hash('c5')});`,'P0410',250)
  console.log('PASS: QR claim rechecks expiry after its protected lock wait.')
  const staleQr=randomUUID()
  await contended(`update public.scripts set title='Saved while issuing' where id='${script}'`,
    issueOffer(staleQr,'c6')+';','40001')
  console.log('PASS: QR issuance waiting behind a newer Studio version rejects stale review.')
  for(const claim of ['d1','d2','d3','d4']) await offer(claim)
  await contended(issueOffer(randomUUID(),'d5'),issueOffer(randomUUID(),'d6')+';','P0429')
  console.log('PASS: concurrent QR issuance cannot exceed pending snapshot capacity.')
} finally {
  try {
    await success(`delete from auth.users where id in ('${actor}','${other}');
      delete from private.pairing_requests where code_hash in (${hash('91')},${hash('97')});
      delete from private.connect_budgets where subject=${hash('a2')};`)
    if(handoffs.length) await success(`delete from private.session_handoffs where id in (${handoffs.map(id=>`'${id}'`).join(',')});`)
    if(glassesRequests.length) await success(`delete from private.glasses_pairings where id in (${glassesRequests.map(id=>`'${id}'`).join(',')});`)
  } finally {await lock.release()}
}
