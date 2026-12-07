import { createClient } from '@supabase/supabase-js'
import { AccountConnectClient, ConnectClient } from '../../../packages/api-client/dist/index.js'

const base='http://127.0.0.1:55321'
const publicKey=Deno.env.get('OCULYR_CONNECT_PUBLIC_KEY')!
const serviceKey=Deno.env.get('OCULYR_CONNECT_SERVICE_KEY')!
const password=Deno.env.get('OCULYR_CONNECT_PASSWORD')!
const expiredProof=Deno.env.get('OCULYR_CONNECT_EXPIRED_PROOF')!
const origin='http://127.0.0.1:4174'
function check(value: unknown,message='Local Connect assertion failed'): asserts value {
  if(!value) throw new Error(message)
}
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}

Deno.test('real local pairing, ownership, full downloads, defaults, rotation, revocation and durable abuse limits',async t=>{
  check(publicKey && serviceKey && password,'Local-only test configuration missing')
  const admin=createClient(base,serviceKey,options)
  const users:string[]=[]
  async function actor(confirmed=true) {
    const email=crypto.randomUUID()+'@example.invalid'
    const created=await admin.auth.admin.createUser({email,password,email_confirm:confirmed})
    check(!created.error && created.data.user,'Could not create local account')
    users.push(created.data.user.id)
    const client=createClient(base,publicKey,options)
    const login=await client.auth.signInWithPassword({email,password})
    if(!confirmed) {check(login.error && !login.data.session,'Unconfirmed account obtained session');return null}
    check(!login.error && login.data.session,'Local sign-in failed')
    const token=login.data.session.access_token
    return {id:created.data.user.id,token,client,connect:new AccountConnectClient({
      projectUrl:base,publishableKey:publicKey,allowLocalhost:true,
    },created.data.user.id,()=>token)}
  }
  async function call(path:string,body:unknown,token?:string,extra:Record<string,string>={},account=false) {
    const response=await fetch(base+'/functions/v1/'+(account?'connect-account':'connect')+path,{
      method:body===undefined?'GET':'POST',
      headers:{apikey:publicKey,origin,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...extra},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),
    })
    let data:Record<string,unknown>={}
    try {data=await response.json()} catch {data={}}
    return {status:response.status,data,headers:response.headers}
  }
  try {
    const a=await actor();const b=await actor()
    check(a && b)
    let proof=''
    let credential=''
    const trackedFetch:typeof fetch=(input,init)=>{
      const url=String(input)
      if(url.endsWith('/poll') && typeof init?.body==='string') proof=JSON.parse(init.body).proof
      const auth=new Headers(init?.headers).get('authorization')
      if(auth?.startsWith('Bearer oculyr_device_v1_')) credential=auth.slice(7)
      return fetch(input,{...init,headers:{...Object.fromEntries(new Headers(init?.headers)),origin}})
    }
    const client=new ConnectClient({projectUrl:base,publishableKey:publicKey,allowLocalhost:true,fetch:trackedFetch})
    const pending=await client.startPairing('Local test display')
    check((await pending.poll()).status==='pending')
    const candidate=await a.connect.lookup(pending.ticket.code)
    check(candidate.name==='Local test display')
    const approved=await a.connect.approve(candidate,pending.ticket.code)
    check(approved.state==='pending','Approval incorrectly reported an active credential')
    check((await call('/approve',{id:candidate.id,code:pending.ticket.code},b.token,{},true)).status===404,'Another owner reclaimed approval')
    await pending.waitForApproval()
    const session=await pending.exchange()
    await session.me()
    check(session.device.ownerId===a.id && session.authorized,'Pairing owner/session mismatch')

    await t.step('real SQL grants do not expose privileged functions or private storage',async()=>{
      const forbidden=await fetch(base+'/rest/v1/rpc/connect_create_pairing',{
        method:'POST',headers:{apikey:publicKey,authorization:'Bearer '+a.token,'content-type':'application/json'},
        body:JSON.stringify({p_code:'\\x'+'11'.repeat(32),p_proof:'\\x'+'22'.repeat(32),p_name:'Forged'}),
      })
      check(forbidden.status>=400,'Authenticated client invoked privileged RPC');await forbidden.body?.cancel()
      const privateRead=await fetch(base+'/rest/v1/device_credentials',{headers:{apikey:publicKey,authorization:'Bearer '+a.token}})
      check(privateRead.status>=400,'Credential storage was exposed');await privateRead.body?.cancel()
    })
    const scriptId=crypto.randomUUID()
    const cues=Array.from({length:1201},(_,position)=>({id:crypto.randomUUID(),position,text:position===1?'':`Cue ${position}`,
      beat_override:position===0?0.5:null,duration_override_ms:position===2?1234.5:null}))
    const saved=await a.client.rpc('save_script',{p_id:scriptId,p_expected_version:null,
      p_patch:{title:'Complete local document',text_type:'song',default_mode:'bpm',time_duration_ms:1234.5},p_cues:cues})
    check(!saved.error,'Could not seed full local document')
    const foreignId=crypto.randomUUID()
    check(!(await b.client.rpc('save_script',{p_id:foreignId,p_expected_version:null,p_patch:{title:'Other owner'},p_cues:[]})).error)
    const downloaded=await session.script(scriptId)
    check(downloaded.cues.length===1201 && downloaded.cues[1]?.text==='','Complete download lost cues or pauses')
    check((await session.scripts()).items.length===1,'Library crossed owner boundary')
    check((await call('/setlists',undefined,credential)).status===404,'Retired collection endpoint remained available')
    check((await call('/setlists/'+crypto.randomUUID(),undefined,credential)).status===404,'Retired record endpoint remained available')
    check((await call('/scripts/'+foreignId,undefined,credential)).status===404,'Foreign script was returned')
    check((await call('/devices/'+approved.id+'/revoke',{},b.token,{},true)).status===404,'Foreign device was revoked')
    const changed=await session.saveDefaults(downloaded,'bpm',{...downloaded.presets.bpm,bpm:94,beatsPerCue:0.5})
    check(changed.presets.bpm.bpm===94 && changed.presets.time.durationMs===1234.5 && changed.cues.length===1201,'Default update lost data')
    check((await call('/scripts/'+scriptId+'/defaults',{
      expectedVersion:downloaded.version,mode:'manual',preset:downloaded.presets.manual,
    },credential)).status===409,'Stale default update overwrote newer version')

    await t.step('proof replay, schemas, CORS and streamed body bounds are enforced',async()=>{
      const expiredId='99999999-9999-4999-8999-999999999991'
      check((await call(`/pairings/${expiredId}/poll`,{proof:expiredProof})).status===410,'Expired proof was accepted over HTTP')
      check((await call(`/pairings/${expiredId}/exchange`,{proof:expiredProof})).status===410,'Expired proof could be exchanged')
      check((await call('/lookup',{code:pending.ticket.code,ownerId:b.id},a.token,{},true)).status===400,'Caller-supplied account identity accepted')
      check((await call(`/pairings/${pending.ticket.id}/exchange`,{proof})).status===409,'Consumed proof replayed')
      const wrong=crypto.getRandomValues(new Uint8Array(32))
      const wrongProof=btoa(String.fromCharCode(...wrong)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
      check((await call(`/pairings/${pending.ticket.id}/poll`,{proof:wrongProof})).status===404,'Wrong proof disclosed state')
      check((await call('/device',undefined,credential,{origin:'https://hostile.invalid'})).status===403)
      check((await call('/device',undefined,credential,{origin:'null'})).status===403)
      check((await call('/pairings',{name:'Invalid owner',proofHash:'11'.repeat(32),ownerId:a.id})).status===400)
      check((await call('/scripts/'+scriptId+'/defaults',{expectedVersion:changed.version,mode:'time',
        preset:{durationMs:5000,countdownMs:0,startOffsetMs:0}},credential)).status===400)
      const stream=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(JSON.stringify({name:'x'.repeat(17000)})));controller.close()}})
      const response=await fetch(base+'/functions/v1/connect/pairings',{method:'POST',
        headers:{apikey:publicKey,origin,'content-type':'application/json'},body:stream})
      check(response.status===413,'Streamed oversized body accepted');await response.body?.cancel()
    })
    await session.rotate();await session.me()
    const before=credential
    const rotations=await Promise.all([call('/credentials/rotate',{},before),call('/credentials/rotate',{},before)])
    check(rotations.filter(result=>result.status===200).length===1,'Competing rotations did not have exactly one winner')
    const winner=rotations.find(result=>result.status===200)!
    check(typeof winner.data.credential==='string')
    let active=winner.data.credential
    check((await call('/device',undefined,before)).status===401,'Rotated credential remained valid')
    try {await session.me();throw new Error('Old session unexpectedly remained valid')} catch {check(!session.authorized,'Old session did not invalidate')}
    let rotationLimited=false
    for(let attempt=0;attempt<12;attempt++){
      const rotated=await call('/credentials/rotate',{},active)
      if(rotated.status===429){rotationLimited=true;break}
      check(rotated.status===200 && typeof rotated.data.credential==='string','Unexpected rotation result')
      active=rotated.data.credential
    }
    check(rotationLimited,'Credential rotation reset the per-device write quota')
    check((await a.connect.rename(approved.id,'Renamed local display')).name==='Renamed local display')
    check((await a.connect.devices()).items.some((device:{readonly id:string})=>device.id===approved.id))
    await a.connect.revoke(approved.id)
    check((await call('/device',undefined,active)).status===401,'Revoked credential remained authorized')
    check(downloaded.cues.length===1201,'Revocation incorrectly erased an already downloaded object')

    await t.step('failed attempts and spoofed sources cannot reset durable budgets',async()=>{
      let limited=false
      for(let i=0;i<12;i++) {
        const result=await call('/lookup',{code:'ZZZZZZZZ'},b.token,{'x-forwarded-for':`198.51.100.${i}`},true)
        if(result.status===429){limited=true;check(Number(result.headers.get('retry-after'))>0);break}
      }
      check(limited,'Failed code guesses were not rate limited')
      let sourceLimited=false
      for(let i=0;i<8;i++){
        const result=await call('/pairings',{proofHash:'88'.repeat(32),name:'Budget fixture'},undefined,
          {'x-forwarded-for':`203.0.113.${i}`})
        if(result.status===429){sourceLimited=true;break}
      }
      check(sourceLimited,'Spoofed source headers bypassed shared source budget')
    })
    await actor(false)
    check((await call('/approve',{id:candidate.id,code:pending.ticket.code},undefined,{},true)).status===401,'Anonymous account call was authorized')
  } finally {
    for(const user of users) check(!(await admin.auth.admin.deleteUser(user)).error,'Local test account cleanup failed')
  }
})
