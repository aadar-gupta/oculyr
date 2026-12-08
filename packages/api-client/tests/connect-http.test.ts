import { afterEach, describe, expect, it, vi } from 'vitest'
import { CONNECT_DOCUMENT_BYTES, CONNECT_REQUEST_BYTES } from '@oculyr/shared-types'
import { ConnectError, ConnectHttp } from '../src/connect-http.js'

const config={projectUrl:'https://project.example.invalid',publishableKey:'sb_publishable_'+'p'.repeat(20)}
const jwt=(role:string)=>'e30.'+btoa(JSON.stringify({role}))+'.signature'
afterEach(()=>vi.useRealTimers())
describe('bounded Connect HTTP',()=>{
  it('uses exact endpoint, no-store, no cookies and no redirects',async()=>{
    const fetch=vi.fn(async()=>Response.json({ok:true}))
    const http=new ConnectHttp({...config,fetch})
    expect(await http.request(false,'/device',undefined,'device-fixture')).toEqual({ok:true})
    const call=fetch.mock.calls as unknown as [string,RequestInit][]
    expect(call[0]![0]).toBe(config.projectUrl+'/functions/v1/connect/device')
    expect(call[0]![1].redirect).toBe('error')
    expect(call[0]![1].credentials).toBe('omit')
    expect(call[0]![1].cache).toBe('no-store')
    await http.request(true,'/devices/id',{name:'A'},'user-fixture',undefined,undefined,'PATCH')
    expect(call[1]![1].method).toBe('PATCH')
    expect(new Headers(call[1]![1].headers).has('authorization')).toBe(true)
  })
  it('accepts only HTTPS or explicitly enabled loopback and public configuration',()=>{
    for(const projectUrl of ['http://project.example.invalid','https://user:pass@project.example.invalid',
      'https://project.example.invalid/path','https://project.example.invalid?x=1','https://project.example.invalid/#fragment','invalid']) {
      expect(()=>new ConnectHttp({...config,projectUrl})).toThrow(ConnectError)
    }
    for(const publishableKey of ['sb_secret_fixture',jwt('service_role'),'invalid','e30.not-json.signature','e30..']) {
      expect(()=>new ConnectHttp({...config,publishableKey})).toThrow(ConnectError)
    }
    expect(()=>new ConnectHttp({...config,publishableKey:jwt('anon')})).not.toThrow()
    expect(()=>new ConnectHttp({...config,projectUrl:'http://127.0.0.1:55321',allowLocalhost:true})).not.toThrow()
    expect(()=>new ConnectHttp({...config,projectUrl:'http://127.0.0.1:55321'})).toThrow()
  })
  it.each([[401,'auth'],[403,'forbidden'],[404,'unavailable'],[409,'conflict'],
    [410,'expired'],[500,'network'],[400,'invalid'],[413,'invalid']])('sanitizes HTTP %s errors',async(status,kind)=>{
    const fetch=vi.fn(async()=>new Response('private diagnostic must not surface',{status:Number(status)}))
    await expect(new ConnectHttp({...config,fetch}).request(false,'/device',undefined,null))
      .rejects.toMatchObject({kind,message:expect.not.stringContaining('private diagnostic')})
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('preserves rate errors with bounded seconds and safe fallback for malformed Retry-After',async()=>{
    for(const [raw,retryAfterMs] of [['3',3000],[' 60 ',60000],['',2000],['-1',2000],
      ['601',600000],['0',0],['1.5',2000],['Infinity',2000],['9'.repeat(128),600000],
      ['9'.repeat(129),2000],['private diagnostic',2000]]) {
      const fetch=vi.fn(async()=>new Response(null,{status:429,headers:{'retry-after':String(raw)}}))
      await expect(new ConnectHttp({...config,fetch}).request(false,'/device',undefined,null))
        .rejects.toMatchObject({kind:'rate',retryAfterMs,message:expect.not.stringContaining('private diagnostic')})
      expect(fetch).toHaveBeenCalledOnce()
    }
    const fetch=vi.fn(async()=>new Response(null,{status:429}))
    await expect(new ConnectHttp({...config,fetch}).request(false,'/device',undefined,null))
      .rejects.toMatchObject({kind:'rate',retryAfterMs:2000})
  })
  it('parses HTTP-date Retry-After without treating expired or invalid dates as protocol errors',async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-08T06:00:00Z'))
    for(const [raw,retryAfterMs] of [
      ['Tue, 08 Dec 2026 06:01:00 GMT',60000],['Tue, 08 Dec 2026 06:30:00 GMT',600000],
      ['Tue, 08 Dec 2026 05:59:00 GMT',0],['Tue, 08 Dec 2026 06:00:00 GMT',0],
      ['Mon, 08 Dec 2026 06:01:00 GMT',2000],['Tue, 99 Dec 2026 06:01:00 GMT',2000],
      ['2026-12-08',2000],['NaN',2000],
    ]) {
      const fetch=vi.fn(async()=>new Response(null,{status:429,headers:{'retry-after':String(raw)}}))
      await expect(new ConnectHttp({...config,fetch}).request(false,'/handoffs',{},null))
        .rejects.toMatchObject({kind:'rate',retryAfterMs})
      expect(fetch).toHaveBeenCalledOnce()
    }
  })
  it('bounds outbound JSON before network access',async()=>{
    const fetch=vi.fn(async()=>Response.json({}))
    await expect(new ConnectHttp({...config,fetch}).request(false,'/pairings',{name:'x'.repeat(CONNECT_REQUEST_BYTES)},null))
      .rejects.toMatchObject({kind:'invalid'})
    expect(fetch).not.toHaveBeenCalled()
  })
  it('rejects malformed, missing, non-UTF8 and oversized response streams',async()=>{
    const responses=[
      ()=>new Response('{}',{headers:{'content-type':'text/html'}}),
      ()=>new Response(null,{headers:{'content-type':'application/json'}}),
      ()=>new Response('{',{headers:{'content-type':'application/json'}}),
      ()=>new Response('{}',{headers:{'content-type':'application/json','content-length':'invalid'}}),
      ()=>new Response('{}',{headers:{'content-type':'application/json','content-length':String(CONNECT_DOCUMENT_BYTES+1)}}),
      ()=>new Response(new Uint8Array([0xff]),{headers:{'content-type':'application/json'}}),
      ()=>new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(CONNECT_DOCUMENT_BYTES+1));controller.close()}}),
        {headers:{'content-type':'application/json'}}),
    ]
    for(const response of responses) {
      const fetch=vi.fn(async()=>response())
      await expect(new ConnectHttp({...config,fetch}).request(false,'/device',undefined,null)).rejects.toMatchObject({kind:'protocol'})
    }
  })
  it('does not echo network errors or retry uncertain mutations',async()=>{
    const fetch=vi.fn(async()=>{throw new Error('private diagnostic')})
    await expect(new ConnectHttp({...config,fetch}).request(false,'/pairings',{},null))
      .rejects.toMatchObject({kind:'network',message:expect.not.stringContaining('private diagnostic')})
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('honors initial and in-flight cancellation through either signal',async()=>{
    const fetch=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>new Promise<Response>((_,reject)=>{
      init?.signal?.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true})
    }))
    const http=new ConnectHttp({...config,fetch})
    const initial=new AbortController();initial.abort()
    await expect(http.request(false,'/device',undefined,null,initial.signal)).rejects.toMatchObject({kind:'cancelled'})
    for(const secondary of [false,true]) {
      const controller=new AbortController()
      const pending=http.request(false,'/device',undefined,null,secondary?undefined:controller.signal,secondary?controller.signal:undefined)
      const expected=expect(pending).rejects.toMatchObject({kind:'cancelled'})
      controller.abort()
      await expected
    }
  })
  it('bounds fetch time and response-body time independently of stream completion',async()=>{
    vi.useFakeTimers()
    const fetch=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>new Promise<Response>((_,reject)=>{
      init?.signal?.addEventListener('abort',()=>reject(new Error('timeout')),{once:true})
    }))
    const pending=new ConnectHttp({...config,fetch}).request(false,'/device',undefined,null)
    const expected=expect(pending).rejects.toMatchObject({kind:'network'})
    await vi.advanceTimersByTimeAsync(15000);await expected
    const streaming=vi.fn(async()=>new Response(new ReadableStream({start(controller){
      controller.enqueue(new TextEncoder().encode('{'))
    }}),{headers:{'content-type':'application/json'}}))
    const body=new ConnectHttp({...config,fetch:streaming}).request(false,'/device',undefined,null)
    const bodyExpected=expect(body).rejects.toMatchObject({kind:'network'})
    await vi.advanceTimersByTimeAsync(15000);await bodyExpected
  })
})
