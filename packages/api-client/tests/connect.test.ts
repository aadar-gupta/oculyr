import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDefaultPresets } from '@oculyr/shared-types'
import { AccountConnectClient, ConnectClient } from '../src/connect.js'
import { deviceRow, ticketRow } from './connect-fixtures.js'
import { document, id, lines, now, owner, row } from './fixtures.js'

const credential='oculyr_device_v1_'+'A'.repeat(43)
const rotated='oculyr_device_v1_'+'B'.repeat(42)+'A'
const publicConfig={projectUrl:'https://project.example.invalid',publishableKey:'sb_publishable_'+'p'.repeat(20)}
const token=(sub=owner,role='authenticated',anonymous=false)=>'e30.'+btoa(JSON.stringify({sub,role,is_anonymous:anonymous}))+'.signature'
function mock() {
  let clock=0
  let handler=(path:string,body:Record<string,unknown>,method:string)=>{
    if(path.endsWith('/pairings')) return Response.json(ticketRow)
    if(path.endsWith('/poll')) return Response.json({...ticketRow,status:'approved'})
    if(path.endsWith('/exchange')) return Response.json({device:deviceRow,credential})
    if(path.endsWith('/credentials/rotate')) return Response.json({device:deviceRow,credential:rotated})
    if(path.endsWith('/lookup')) return Response.json({...ticketRow,name:'Display'})
    if(path.endsWith('/approve')) return Response.json({...deviceRow,state:'pending'})
    if(path.endsWith('/revoke')) return Response.json({...deviceRow,state:'revoked',revoked_at:now})
    if(path.includes('connect-account/devices/')) return Response.json({...deviceRow,name:body.name??'Display'})
    if(path.endsWith('/devices')) return Response.json({items:[deviceRow],nextCursor:null})
    if(path.endsWith('/device')) return Response.json(deviceRow)
    if(path.endsWith('/scripts')) return Response.json({items:[row()],nextCursor:null})
    if(path.endsWith('/defaults')) {
      const preset=body.preset as {durationMs:number}
      return Response.json({script:{...row(),version:2,default_mode:body.mode,time_duration_ms:preset.durationMs},cues:lines()})
    }
    if(method==='GET') return Response.json({script:row(),cues:lines()})
    return Response.json({})
  }
  const fetch=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const path=new URL(String(input)).pathname
    const body=typeof init?.body==='string'?JSON.parse(init.body) as Record<string,unknown>:{}
    return handler(path,body,init?.method??'GET')
  })
  const options={...publicConfig,fetch}
  return {fetch,options,client:new ConnectClient(options,()=>clock),
    setClock:(value:number)=>{clock=value},
    handle:(next:typeof handler)=>{handler=next},
    account:(getter:()=>string|null|Promise<string|null>=()=>token())=>new AccountConnectClient(options,owner,getter)}
}
afterEach(()=>vi.useRealTimers())
describe('memory-only Connect clients',()=>{
  it('awaits verified tokens, rejects failed verification and closes before delayed tokens can send requests',async()=>{
    const m=mock()
    expect((await m.account(async()=>token()).devices()).items).toHaveLength(1)
    const count=m.fetch.mock.calls.length
    await expect(m.account(()=>Promise.reject(new Error('verification failed'))).devices()).rejects.toMatchObject({kind:'auth'})
    await expect(m.account(async()=>token(id(2))).devices()).rejects.toMatchObject({kind:'auth'})
    let release:(value:string)=>void=()=>{}
    const client=m.account(()=>new Promise<string>(resolve=>{release=resolve}))
    const pending=client.devices()
    client.close();release(token())
    await expect(pending).rejects.toMatchObject({kind:'cancelled'})
    expect(m.fetch.mock.calls).toHaveLength(count)
  })
  it('creates proof-only initiation, enforces polling spacing and consumes exchange once',async()=>{
    const m=mock()
    const pending=await m.client.startPairing('Display')
    const initial=JSON.parse(m.fetch.mock.calls[0]![1]!.body as string) as Record<string,unknown>
    expect(typeof initial.proofHash==='string' && /^[a-f0-9]{64}$/.test(initial.proofHash)).toBe(true)
    expect(Object.hasOwn(initial,'proof')).toBe(false)
    expect(JSON.stringify(pending).includes('proof')).toBe(false)
    expect((await pending.poll()).status).toBe('approved')
    await expect(pending.poll()).rejects.toMatchObject({kind:'rate',retryAfterMs:2000})
    m.setClock(2000);await pending.poll()
    const session=await pending.exchange()
    expect(session.authorized).toBe(true)
    expect(JSON.stringify(session).includes('credential')).toBe(false)
    await expect(pending.exchange()).rejects.toMatchObject({kind:'auth'})
    expect(m.fetch.mock.calls.filter(([url])=>String(url).endsWith('/exchange'))).toHaveLength(1)
  })
  it('rejects invalid input, local expiry and cancelled pairing without requests',async()=>{
    const m=mock()
    await expect(m.client.startPairing('')).rejects.toMatchObject({kind:'invalid'})
    await expect(m.client.startPairing('x'.repeat(201))).rejects.toMatchObject({kind:'invalid'})
    const signal=new AbortController();signal.abort()
    await expect(m.client.startPairing('Display',signal.signal)).rejects.toMatchObject({kind:'cancelled'})
    const pending=await m.client.startPairing('Display');m.setClock(600000)
    await expect(pending.poll()).rejects.toMatchObject({kind:'expired'})
    const cancelled=await m.client.startPairing('Display');cancelled.cancel()
    await expect(cancelled.exchange()).rejects.toMatchObject({kind:'auth'})
  })
  it('respects server rate feedback and clears expired proofs',async()=>{
    const m=mock();const pending=await m.client.startPairing('Display')
    m.handle(()=>new Response(null,{status:429,headers:{'retry-after':'5'}}))
    await expect(pending.poll()).rejects.toMatchObject({kind:'rate'})
    m.setClock(2000)
    await expect(pending.poll()).rejects.toMatchObject({retryAfterMs:3000})
    m.setClock(5000);m.handle(()=>new Response(null,{status:410}))
    await expect(pending.poll()).rejects.toMatchObject({kind:'expired'})
    await expect(pending.exchange()).rejects.toMatchObject({kind:'auth'})
  })
  it('polls with a bounded cancellable wait and no overlapping tight loop',async()=>{
    vi.useFakeTimers()
    const m=mock()
    const pending=await new ConnectClient(m.options,()=>Date.now()).startPairing('Display')
    let calls=0
    m.handle(()=>Response.json({...ticketRow,status:++calls===1?'pending':'approved'}))
    const waiting=pending.waitForApproval()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect((await waiting).status).toBe('approved')
  })
  it('cancels a waiting loop and propagates non-rate poll failures',async()=>{
    vi.useFakeTimers()
    const m=mock();const pending=await new ConnectClient(m.options,()=>Date.now()).startPairing('Display')
    m.handle(()=>new Response(null,{status:429,headers:{'retry-after':'2'}}))
    const controller=new AbortController();const waiting=pending.waitForApproval(controller.signal)
    const expected=expect(waiting).rejects.toMatchObject({kind:'cancelled'})
    await vi.advanceTimersByTimeAsync(0);controller.abort();await expected
    const failed=pending.waitForApproval()
    const failure=expect(failed).rejects.toMatchObject({kind:'network'})
    m.handle(()=>new Response(null,{status:500}));await vi.advanceTimersByTimeAsync(2000);await failure
  })
  it('loads owner-bound metadata and complete documents and persists only a selected preset',async()=>{
    const m=mock();const session=await(await m.client.startPairing('Display')).exchange()
    expect((await session.me()).id).toBe(deviceRow.id)
    expect((await session.scripts()).items).toHaveLength(1)
    expect((await session.script(id(10))).cues[1]!.text).toBe('')
    const changed=await session.saveDefaults(document(),'time',{durationMs:1234.5,countdownMs:0,startOffsetMs:0})
    expect(changed.presets.time.durationMs).toBe(1234.5)
    expect(changed.version).toBe(2)
    const body=JSON.parse(m.fetch.mock.calls.at(-1)![1]!.body as string) as Record<string,unknown>
    expect(Object.keys(body).sort()).toEqual(['expectedVersion','mode','preset'])
    expect(Object.hasOwn(body,'ownerId')).toBe(false)
    await expect(session.saveDefaults(document(),'bpm',createDefaultPresets().bpm)).rejects.toMatchObject({kind:'invalid'})
    await expect(session.saveDefaults({...document(),ownerId:id(2)},'manual',createDefaultPresets().manual)).rejects.toMatchObject({kind:'invalid'})
    await expect(session.saveDefaults({...document(),textType:'song'},'bpm',{...createDefaultPresets().bpm,bpm:120.5})).rejects.toMatchObject({kind:'invalid'})
    await expect(session.script('invalid')).rejects.toMatchObject({kind:'invalid'})
    session.disconnect();expect(session.authorized).toBe(false)
    await expect(session.me()).rejects.toMatchObject({kind:'auth'})
    await expect(session.rotate()).rejects.toMatchObject({kind:'auth'})
  })
  it('rejects forged owners, wrong document IDs and incomplete cue bundles',async()=>{
    const m=mock();const session=await(await m.client.startPairing('Display')).exchange()
    for(const response of [
      {script:{...row(),owner_id:id(2)},cues:lines()},
      {script:{...row(),id:id(99)},cues:[]},
      {script:row(),cues:null},
      {script:row(),cues:Array.from({length:5001},()=>({}))},
    ]) {
      m.handle(()=>Response.json(response))
      await expect(session.script(id(10))).rejects.toMatchObject({kind:'protocol'})
    }
    m.handle(()=>Response.json({...deviceRow,id:id(99)}))
    await expect(session.me()).rejects.toMatchObject({kind:'protocol'})
  })
  it('invalidates authorization on revocation and uncertain rotation without retries',async()=>{
    const m=mock();const session=await(await m.client.startPairing('Display')).exchange()
    await session.rotate();await session.me()
    const last=new Headers(m.fetch.mock.calls.at(-1)![1]?.headers).get('authorization')
    expect(last==='Bearer '+rotated).toBe(true)
    m.handle(()=>new Response(null,{status:401}))
    await expect(session.me()).rejects.toMatchObject({kind:'auth'})
    expect(session.authorized).toBe(false)
    const uncertain=mock()
    const next=await(await uncertain.client.startPairing('Display')).exchange()
    uncertain.handle(()=>{throw new Error('Simulated lost response')})
    await expect(next.rotate()).rejects.toMatchObject({kind:'network'})
    expect(next.authorized).toBe(false)
    await expect(next.rotate()).rejects.toMatchObject({kind:'auth'})
    expect(uncertain.fetch.mock.calls.filter(([url])=>String(url).endsWith('/credentials/rotate'))).toHaveLength(1)
  })
  it('supports a complete account management lifecycle bound to its JWT subject',async()=>{
    const m=mock();const account=m.account()
    const candidate=await account.lookup('abcd-ef23')
    expect((await account.approve(candidate,'ABCDEF23')).state).toBe('pending')
    expect((await account.devices()).items).toHaveLength(1)
    expect((await account.rename(deviceRow.id,'Renamed')).name).toBe('Renamed')
    expect((await account.revoke(deviceRow.id)).state).toBe('revoked')
    account.close()
    await expect(account.devices()).rejects.toMatchObject({kind:'cancelled'})
    for(const value of [null,'malformed',token(id(2)),token(owner,'service_role'),token(owner,'authenticated',true)]) {
      await expect(m.account(()=>value).lookup('ABCDEF23')).rejects.toMatchObject({kind:'auth'})
    }
    await expect(m.account().lookup('invalid')).rejects.toMatchObject({kind:'invalid'})
    m.handle(()=>Response.json({...deviceRow,owner_id:id(2)}))
    await expect(m.account().rename(deviceRow.id,'A')).rejects.toMatchObject({kind:'protocol'})
    m.handle(()=>Response.json(deviceRow))
    await expect(m.account().revoke(deviceRow.id)).rejects.toMatchObject({kind:'protocol'})
  })
})
