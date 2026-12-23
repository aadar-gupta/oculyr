import { createConnectHandler } from '../../functions/_shared/handler.ts'
import { digest, hmac, HttpError, normalizeCode, presetPatch, randomCode, randomSecret, readJson, record, secret, uuid } from '../../functions/_shared/core.ts'
import { normalizeHandoffCode, normalizeSessionCode, randomSessionCode } from '../../functions/_shared/handoff-code.ts'
import { normalizeHandoffCode as sdkHandoffCode, normalizeSessionCode as sdkSessionCode } from '../../../packages/shared-types/dist/index.js'
import { verifySharedSourceQuota } from './quota-fixture.ts'

function check(value: unknown, message = 'Connect assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
function rejects(operation: () => unknown) {
  let rejected = false
  try { operation() } catch { rejected = true }
  check(rejected, 'Invalid input was accepted')
}
const owner = '11111111-1111-4111-8111-111111111111'
const origin = 'http://127.0.0.1:4174'
const cryptoKey = await crypto.subtle.importKey('raw', new Uint8Array(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])

Deno.test('hierarchy reads bind versioned location arguments to existing glasses authority and quotas', async () => {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  let rate = 0
  const deps = {
    key: cryptoKey, origins: new Set([origin]),
    user: () => { throw new Error('Hierarchy reads must not authenticate an account JWT') },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      if (name === 'glasses_budget') return Promise.resolve(rate)
      if (name === 'glasses_subject') return Promise.resolve(owner)
      return Promise.resolve({ version: 1 })
    },
  }
  const handler = createConnectHandler(false, deps)
  const body = { version: 1, folderId: owner, foldersCursor: null, textsCursor: null }
  const token = 'oculyr_glasses_v1_' + 'A'.repeat(43)
  const headers = { authorization: 'Bearer ' + token }
  const response = await handler(request('/glasses/library', body, headers))
  check(response.status === 200 && response.headers.get('cache-control') === 'no-store')
  await response.body?.cancel()
  const browse = calls.find(call => call.name === 'glasses_browse')!
  check(browse.args.p_folder === owner && browse.args.p_folders_cursor === null && browse.args.p_texts_cursor === null
    && browse.args.p_hash === await digest('glasses:credential:v1:' + token) && Object.keys(browse.args).length === 4)
  check(calls.filter(call => call.name === 'glasses_budget').map(call => call.args.p_kind).join(',') === 'read-global,read-source,device')
  for (const patch of [{ version: 2 }, { version: '1' }, { folderId: 'bad' }, { foldersCursor: '' },
    { textsCursor: 1 }, { ownerId: owner }, { limit: 1000 }]) {
    const denied = await handler(request('/glasses/library', { ...body, ...patch }, headers))
    check(denied.status === 400, 'Malformed hierarchy query accepted'); await denied.body?.cancel()
  }
  check((await handler(request('/glasses/library', { folderId: null }, headers))).status === 400)
  check((await handler(request('/glasses/library?cursor=' + owner, body, headers))).status === 400)
  check((await handler(request('/glasses/library', body, headers, 'GET'))).status === 400)
  check((await handler(request('/glasses/library', body))).status === 401)
  check((await handler(request('/glasses/library', body, { authorization: 'Bearer oculyr_device_v1_' + 'A'.repeat(43) }))).status === 401)
  check((await handler(request('/glasses/library', body, { ...headers, origin: 'https://hostile.invalid' }))).status === 403)
  const account = createConnectHandler(true, deps)
  check((await account(new Request('http://127.0.0.1/functions/v1/connect-account/glasses/library', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))).status === 404)
  rate = 7
  const limited = await handler(request('/glasses/library', body, headers))
  check(limited.status === 429 && limited.headers.get('retry-after') === '7')
  await limited.body?.cancel()
})

Deno.test('glasses title search binds credential authority, strict filters and existing read budgets', async () => {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  let rate = 0
  const deps = {
    key: cryptoKey, origins: new Set([origin]),
    user: () => { throw new Error('Glasses search must not use account JWT authority') },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      if (name === 'glasses_budget') return Promise.resolve(rate)
      if (name === 'glasses_subject') return Promise.resolve(owner)
      return Promise.resolve({ ownerId: owner, items: [], nextCursor: null })
    },
  }
  const handler = createConnectHandler(false, deps)
  const bearer = 'Bearer oculyr_glasses_v1_' + 'A'.repeat(43)
  const headers = { authorization: bearer }
  const body = { query: '😀 %_\\ Literal ', textType: null, folderId: null, unfoldered: false, cursor: null }
  const response = await handler(request('/glasses/search', body, headers))
  check(response.status === 200 && response.headers.get('cache-control') === 'no-store')
  await response.body?.cancel()
  const search = calls.filter(call => call.name === 'glasses_search').at(-1)!
  check(search.args.p_query === body.query && search.args.p_type === null && search.args.p_folder === null &&
    search.args.p_unfoldered === false && search.args.p_cursor === null && Object.keys(search.args).length === 6)
  check(search.args.p_hash === await digest('glasses:credential:v1:' + bearer.slice(7)))
  check(calls.filter(call => call.name === 'glasses_budget').map(call => call.args.p_kind).join(',') === 'read-global,read-source,device')
  check(calls.find(call => call.args.p_kind === 'device')?.args.p_subject === await hmac(cryptoKey, 'glasses:device:' + owner))
  for (const patch of [{ query: '' }, { query: '\u00a0' }, { query: '\ud800' }, { query: 'A\nB' },
    { query: '😀'.repeat(201) }, { textType: 'timer' }, { folderId: 'bad' }, { cursor: 'bad' },
    { unfoldered: null }, { unfoldered: true, folderId: owner }, { ownerId: owner }, { limit: 100 }, { text: {} }]) {
    const denied = await handler(request('/glasses/search', { ...body, ...patch }, headers))
    check(denied.status === 400, 'Invalid glasses search body accepted'); await denied.body?.cancel()
  }
  check((await handler(request('/glasses/search', { query: 'Title' }, headers))).status === 400)
  check((await handler(request('/glasses/search?cursor=' + owner, body, headers))).status === 400)
  check((await handler(request('/glasses/search', body, headers, 'GET'))).status === 400)
  check((await handler(request('/glasses/search', body))).status === 401)
  for (const prefix of ['oculyr_device_v1_', 'oculyr_glasses_proof_v1_', 'oculyr_guest_v1_', 'oculyr_claim_v1_']) {
    check((await handler(request('/glasses/search', body, { authorization: 'Bearer ' + prefix + 'A'.repeat(43) }))).status === 401)
  }
  const account = createConnectHandler(true, deps)
  const accountRequest = new Request('http://127.0.0.1/functions/v1/connect-account/glasses/search', {
    method: 'POST', headers: { origin, 'content-type': 'application/json', authorization: 'Bearer unrelated' }, body: JSON.stringify(body),
  })
  check((await account(accountRequest)).status === 404)
  check((await handler(request('/glasses/search', body, { ...headers, origin: 'https://hostile.invalid' }))).status === 403)
  rate = 7
  const limited = await handler(request('/glasses/search', body, headers))
  check(limited.status === 429 && limited.headers.get('retry-after') === '7')
  check(limited.headers.get('access-control-expose-headers') === 'Retry-After')
  await limited.body?.cancel()
})

Deno.test('guest quota fixture handles minute rollover without accepting bypasses or unexpected errors', async () => {
  const denied = { status: 429, retryAfter: '30' }
  let moment = 0; let primes = 0; const attempts: number[] = []
  await verifySharedSourceQuota({
    now: () => moment, wait: ms => { moment += ms; return Promise.resolve() },
    prime: () => Promise.resolve(++primes === 1 ? 1 : 30),
    attempt: index => { attempts.push(index); return Promise.resolve(denied) },
  })
  check(primes === 2 && attempts.join(',') === '0,1', 'Near-boundary fixture sent unbounded requests')
  moment = 0; primes = 0
  await verifySharedSourceQuota({
    now: () => moment,
    prime: () => { primes++; return Promise.resolve(30) },
    attempt: () => {
      if (primes === 1) { moment = 30_000; return Promise.resolve({ status: 404, retryAfter: null }) }
      return Promise.resolve(denied)
    },
  })
  check(primes === 2, 'A crossed window was mistaken for a quota bypass')
  moment = 0; primes = 0
  await verifySharedSourceQuota({
    now: () => moment, wait: ms => { moment += ms; return Promise.resolve() },
    prime: () => { primes++; moment += 2000; return Promise.resolve(primes === 1 ? 2 : 30) },
    attempt: () => Promise.resolve(denied),
  })
  check(primes === 2, 'Priming latency was not included in the deadline')
  for (const response of [
    { status: 404, retryAfter: null }, { status: 503, retryAfter: null },
    { status: 400, retryAfter: null }, { status: 200, retryAfter: null },
    { status: 429, retryAfter: '0' }, { status: 429, retryAfter: null },
    { status: 429, retryAfter: '61' }, { status: 429, retryAfter: 'invalid' },
  ]) {
    let calls = 0; let failed = false
    try {
      await verifySharedSourceQuota({ now: () => 0, prime: () => Promise.resolve(30),
        attempt: () => { calls++; return Promise.resolve(response) } })
    } catch { failed = true }
    check(failed && calls === 1, 'A stable-window denial failure was retried away')
  }
  for (const retry of [-1, 61, NaN, 0.5]) {
    let failed = false
    try {
      await verifySharedSourceQuota({ prime: () => Promise.resolve(retry),
        attempt: () => { throw new Error('Invalid priming reached HTTP') } })
    } catch { failed = true }
    check(failed, 'Invalid server quota delay accepted')
  }
  primes = 0
  let failed = false
  try {
    await verifySharedSourceQuota({ now: () => 0, wait: () => Promise.resolve(),
      prime: () => { primes++; return Promise.resolve(0) },
      attempt: () => { throw new Error('Unprimed fixture reached HTTP') } })
  } catch { failed = true }
  check(failed && primes === 3, 'Quota fixture setup was not bounded')
})

Deno.test('guest HTTP paths preserve proof separation, route limits and account JWT boundaries', async () => {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  let rate: unknown = 0
  const deps = {
    key: cryptoKey, origins: new Set([origin]),
    user: () => { throw new Error('Guest path must not authenticate or create an account') },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      if (name === 'guest_handoff_budget' || name === 'handoff_budget') return Promise.resolve(rate)
      if (name === 'guest_retention_ready') return Promise.resolve(true)
      return Promise.resolve({ id: owner, expiresAt: '2030-01-01T00:00:00Z', state: 'ready' })
    },
  }
  const handler = createConnectHandler(false, deps)
  const policy = await handler(request('/guest-handoffs/policy'))
  check(policy.status === 200 && policy.headers.get('cache-control') === 'no-store')
  check((await policy.json()).retentionMs === 604800000)
  check((await handler(request('/guest-handoffs/policy?cursor=' + owner))).status === 400)
  check((await handler(request('/guest-handoffs/policy', {}, {}, 'GET'))).status === 400)
  check((await handler(request('/guest-handoffs/policy', {}, { authorization: 'Bearer unrelated' }))).status === 400)
  const account = createConnectHandler(true, deps)
  const accountGuest = new Request('http://127.0.0.1/functions/v1/connect-account/guest-handoffs/lookup', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{"code":"ABC234XYZ"}',
  })
  check((await account(accountGuest)).status === 404)
  check((await handler(request('/guest-handoffs/lookup', { code: 'abc 234 xyz' }))).status === 200)
  const lookup = calls.filter(call => call.name === 'guest_handoff').at(-1)!
  check(lookup.args.p_code === await hmac(cryptoKey, 'handoff:code:ABC234XYZ'))
  const proof = 'oculyr_guest_v1_' + 'A'.repeat(43)
  check((await handler(request(`/guest-handoffs/${owner}/status`, { proof }))).status === 200)
  const manage = calls.filter(call => call.name === 'guest_handoff').at(-1)!
  check(manage.args.p_sender === await digest('guest-sender:v1:' + proof))
  check(manage.args.p_sender !== await digest('A'.repeat(43)))
  for (const wrong of ['A'.repeat(43), 'ab'.repeat(32), 'oculyr_claim_v1_' + 'A'.repeat(43), 'oculyr_guest_v1_bad']) {
    check((await handler(request(`/guest-handoffs/${owner}/cancel`, { proof: wrong }))).status === 400)
  }
  check((await handler(request(`/handoffs/${owner}/consume`, { proof }))).status === 400)
  const text = { title: 'Synthetic', description: '', textType: 'speech', defaultMode: 'manual', presets: {},
    cues: Array.from({ length: 500 }, (_, position) => ({ id: owner, position,
      text: 'Synthetic large fixture', beatOverride: null, durationOverrideMs: null })) }
  const attach = { id: owner, code: 'ABC234XYZ', senderHash: 'ab'.repeat(32), text }
  check((await handler(request('/guest-handoffs/attach', attach))).status === 200)
  check((await handler(request(`/handoffs/${owner}/poll`, attach))).status === 413, 'Legacy request limit changed')
  check((await handler(request('/guest-handoffs/attach', { ...attach, ownerId: owner }))).status === 400)
  check((await handler(request('/guest-handoffs/attach', { ...attach, text: { ...text, title: '\ud800' } }))).status === 400)
  check((await handler(request('/guest-handoffs/attach', { ...attach, text: { ...text, cues: [{ ...text.cues[0], text: '\0' }] } }))).status === 400)
  check((await handler(request('/guest-handoffs/attach', { ...attach, text: { ...text, cues: [] } }))).status === 400)
  check((await handler(request('/guest-handoffs/attach', { ...attach, text: { ...text, description: 'x'.repeat(4194304) } }))).status === 413)
  const before = calls.filter(call => call.args.p_kind === 'lookup-source').at(-1)?.args.p_subject
  await (await handler(request('/guest-handoffs/policy', {}, { 'x-forwarded-for': '198.51.100.1' }))).body?.cancel()
  check(calls.filter(call => call.args.p_kind === 'lookup-source').at(-1)?.args.p_subject === before)
  rate = 7
  const limited = await handler(request('/guest-handoffs/policy'))
  check(limited.status === 429 && limited.headers.get('retry-after') === '7')
  await limited.body?.cancel()
  rate = 'invalid'
  check((await handler(request('/guest-handoffs/policy'))).status === 503)
})

Deno.test('handoff code normalization matches the SDK and preserves legacy isolation', () => {
  for (const value of ['abc234xyz', '2bc def gh3', '2bc-def-gh3', 'ABCDEF23', 'abcd-ef23',
    null, 234567892, '', 'ABCDEFGHJ', '234567892', 'ABC 234-XYZ', ' ABC234XYZ',
    'ABC234XYZ\n', 'ＡBC234XYZ', 'abc234xyſ', 'ABC234XYI', 'ABC234XYO', 'ABC234XY0', 'A'.repeat(10000)]) {
    for (const [server, sdk] of [[normalizeSessionCode, sdkSessionCode], [normalizeHandoffCode, sdkHandoffCode]]) {
      let serverValue: string | undefined; let sdkValue: string | undefined
      try { serverValue = server!(value) } catch { /* rejected */ }
      try { sdkValue = sdk!(value) } catch { /* rejected */ }
      check(serverValue === sdkValue, 'SDK/server code validation differs')
    }
  }
  rejects(() => normalizeCode('ABC234XYZ'))
  rejects(() => normalizeSessionCode('ABCDEF23'))
})
Deno.test('handoff generator rejects whole unmixed samples, is bounded and preserves leading digits', () => {
  const original = crypto.getRandomValues
  let draws = 0
  try {
    Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: (bytes: Uint8Array) => {
      draws++
      bytes.fill(draws === 1 ? 0 : 24)
      if (draws === 3) bytes[1] = 0
      return bytes
    } })
    check(randomSessionCode() === '2A2222222' && draws === 3, 'Unmixed draws were not rejected')
    draws = 0
    Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: (bytes: Uint8Array) => { draws++; return bytes.fill(0) } })
    rejects(() => randomSessionCode())
    check(draws === 128, 'Generation is not bounded')
  } finally { Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: original }) }
  for (let i = 0; i < 200; i++) check(normalizeSessionCode(randomSessionCode()).length === 9)
})
function request(path: string, body: unknown = {}, headers: Record<string,string> = {}, method = 'POST') {
  return new Request('http://127.0.0.1/functions/v1/connect' + path, {
    method, headers: { origin, 'content-type': 'application/json', ...headers },
    ...(method === 'GET' || method === 'OPTIONS' ? {} : { body: JSON.stringify(body) }),
  })
}
Deno.test('core contracts reject coercion, unknown fields and noncanonical secrets', async () => {
  for (let i=0;i<40;i++) { check(secret(randomSecret()).length===43); check(normalizeCode(randomCode()).length===8) }
  check(normalizeCode('abcd-ef23')==='ABCDEF23')
  check(uuid(owner)===owner)
  check((await digest('test')).length===66)
  check(await hmac(cryptoKey,'code:ABCDEF23') !== await hmac(cryptoKey,'source:ABCDEF23'))
  for (const input of [null, [], 'object', { ownerId:owner }]) rejects(()=>record(input,[]))
  for (const input of ['', 'x', 'A'.repeat(42)+'B', 'A'.repeat(44)]) rejects(()=>secret(input))
  for (const input of ['IO01ABCD','AAAA-AAAA-extra','https://example.invalid']) rejects(()=>normalizeCode(input))
  rejects(()=>uuid('not-an-identity'))
  rejects(()=>presetPatch('time',{ durationMs:'1000',countdownMs:0,startOffsetMs:0 }))
  rejects(()=>presetPatch('text',{}))
  check(presetPatch('bpm',{bpm:120,beatsPerCue:0.5,countdownBeats:0,startOffsetMs:0}).beats_per_cue===0.5)
  check(presetPatch('manual',{countdownMs:0,startCueIndex:0}).manual_start_cue_index===0)
})
Deno.test('body parsing rejects malformed, oversized, incorrectly typed and stalled streams', async () => {
  for (const [body, type, length, expected] of [
    ['{','application/json','',400], ['{}','text/plain','',415],
    ['{}','application/json','999999',413], ['a'.repeat(17000),'application/json','',413],
  ] as const) {
    const headers: Record<string,string> = { 'content-type':type }
    if (length) headers['content-length']=length
    let status=0
    try { await readJson(new Request('http://localhost',{method:'POST',headers,body})) }
    catch(error) { if(error instanceof HttpError) status=error.status }
    check(status===expected,'Body-boundary status incorrect')
  }
  const stream=new ReadableStream<Uint8Array>({start(controller) {
    controller.enqueue(new TextEncoder().encode('{}'))
  }})
  let status=0
  try { await readJson(new Request('http://localhost',{method:'POST',headers:{'content-type':'application/json'},body:stream})) }
  catch(error) { if(error instanceof HttpError) status=error.status }
  check(status===408,'Stalled body did not time out')
})
Deno.test('HTTP boundary enforces origins, proof shape, budgets, fields and safe failures', async () => {
  const calls: {name:string;args:Record<string,unknown>}[]=[]
  let budget=0
  const handler=createConnectHandler(false,{
    key:cryptoKey,origins:new Set([origin]),user:()=>Promise.resolve(owner),
    rpc:(name,args)=>{
      calls.push({name,args})
      if(name==='connect_budget') return Promise.resolve(budget)
      if(name==='connect_create_pairing') return Promise.resolve({id:owner,expiresAt:'2030-01-01T00:00:00Z',pollAfterMs:2000})
      throw new Error('Internal diagnostic must never be returned')
    },
  })
  check((await handler(request('/pairings',{}, {origin:'https://hostile.invalid'}))).status===403)
  check((await handler(request('/pairings',{}, {origin:'null'}))).status===403)
  check(calls.length===0,'Disallowed origin touched database')
  check((await handler(request('/pairings',{}, {'access-control-request-headers':'authorization, content-type'},'OPTIONS'))).status===204)
  check((await handler(request('/pairings',{}, {'access-control-request-headers':'x-forwarded-for'},'OPTIONS'))).status===403)
  const good=await handler(request('/pairings',{proofHash:'ab'.repeat(32),name:'Display'}))
  check(good.status===200 && good.headers.get('cache-control')==='no-store')
  check(good.headers.get('access-control-allow-origin')===origin)
  await good.body?.cancel()
  check((await handler(request('/pairings',{proofHash:'ab'.repeat(32),name:'Display',ownerId:owner}))).status===400)
  const before=calls.filter(call=>call.args.p_kind==='start-source').at(-1)?.args.p_subject
  await (await handler(request('/pairings',{proofHash:'ab'.repeat(32),name:'Display'},{'x-forwarded-for':'198.51.100.77'}))).body?.cancel()
  check(calls.filter(call=>call.args.p_kind==='start-source').at(-1)?.args.p_subject===before,'Spoofed source changed budget')
  budget=7
  const limited=await handler(request('/pairings',{proofHash:'ab'.repeat(32),name:'Display'}))
  check(limited.status===429 && limited.headers.get('retry-after')==='7')
  check(limited.headers.get('access-control-expose-headers')==='Retry-After')
  await limited.body?.cancel()
  budget=0
  const failed=await handler(request('/device',{}, {authorization:'Bearer oculyr_device_v1_'+'A'.repeat(43)},'GET'))
  check(failed.status===503)
  check((await failed.text()).includes('Internal diagnostic')===false,'Private diagnostic leaked')
  check((await handler(request('/device',{}, {authorization:'Bearer sb_secret_invalid'},'GET'))).status===401)
})

Deno.test('handoff HTTP routes expose only bounded proof and verified-account operations', async () => {
  let blocked = false
  let rate = 0
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const deps = {
    key: cryptoKey, origins: new Set([origin]),
    user: () => { if (blocked) throw new HttpError(403, 'verified_account_required'); return Promise.resolve(owner) },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      if (name === 'handoff_budget') return Promise.resolve(rate)
      if (name === 'handoff_create') return Promise.resolve({ id: owner, expiresAt: '2030-01-01T00:00:00Z', pollAfterMs: 2000 })
      return Promise.resolve({ status: 'cancelled' })
    },
  }
  const receiver = createConnectHandler(false, deps)
  const account = createConnectHandler(true, deps)
  const accountRequest = (path: string, body: unknown, token = 'verified-test-token') => new Request('http://127.0.0.1/functions/v1/connect-account/handoffs' + path, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body),
  })
  const created = await receiver(request('/handoffs', { proofHash: 'ab'.repeat(32) }))
  check(created.status === 200 && created.headers.get('cache-control') === 'no-store')
  const ticket = await created.json()
  check(typeof ticket.code === 'string' && ticket.proof === undefined && ticket.credential === undefined)
  check((await receiver(request('/handoffs?cursor=' + owner, { proofHash: 'ab'.repeat(32) }))).status === 400)
  check((await receiver(request('/handoffs', {}, {}, 'GET'))).status === 400)
  check((await receiver(request('/handoffs', { proofHash: 'ab'.repeat(32), ownerId: owner }))).status === 400)
  check((await receiver(request(`/handoffs/${owner}/scripts`, { proof: 'A'.repeat(43) }))).status === 404)
  check((await receiver(request(`/handoffs/${owner}/poll`, { proof: 'bad' }))).status === 400)
  check((await receiver(request(`/handoffs/${owner}/cancel`, { proof: 'A'.repeat(43) }))).status === 200)
  check(calls.filter(call => call.name === 'handoff_receive').every(call => call.args.p_proof !== 'A'.repeat(43)))
  check((await account(accountRequest('/lookup', { code: 'ABCDEF23' }, ''))).status === 401)
  blocked = true
  check((await account(accountRequest('/lookup', { code: 'ABCDEF23' }))).status === 403)
  blocked = false
  check((await account(accountRequest('/lookup', { code: 'ABCDEF23', ownerId: owner }))).status === 400)
  check((await account(accountRequest('/attach', { id: owner, code: 'ABCDEF23', scriptId: owner, expectedVersion: '1' }))).status === 400)
  check((await account(accountRequest('/attach', { id: owner, code: 'ABCDEF23', scriptId: owner, expectedVersion: 1 }))).status === 200)
  const attachment = calls.filter(call => call.name === 'handoff_account').at(-1)!
  check(attachment.args.p_owner === owner && attachment.args.p_action === 'attach' && attachment.args.p_version === 1)
  check((await account(accountRequest('/' + owner + '/cancel', {}))).status === 200)
  check((await account(accountRequest('/' + owner + '/status', {}))).status === 200)
  const status = calls.filter(call => call.name === 'handoff_status').at(-1)!
  check(status.args.p_owner === owner && status.args.p_id === owner && Object.keys(status.args).length === 2)
  check((await account(accountRequest('/' + owner + '/status', { ownerId: owner }))).status === 400)
  check((await account(accountRequest('/' + owner + '/status', {}, ''))).status === 401)
  check((await receiver(request('/handoffs/' + owner + '/status', { proof: 'A'.repeat(43) }))).status === 404)
  rate = 17
  const limited = await receiver(request('/handoffs', { proofHash: 'ab'.repeat(32) }))
  check(limited.status === 429 && limited.headers.get('retry-after') === '17')
  check(limited.headers.get('access-control-expose-headers') === 'Retry-After')
})

Deno.test('Studio-issued offers require verified owner authority and distinguish QR capabilities from public codes', async () => {
  let blocked = false
  let limited = false
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const info = { id: owner, scriptId: owner, version: 1, state: 'ready', expiresAt: '2030-01-01T00:00:00Z' }
  const deps = {
    key: cryptoKey, origins: new Set([origin]),
    user: () => { if (blocked) throw new HttpError(403, 'verified_account_required'); return Promise.resolve(owner) },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      if (name === 'offer_budget') return Promise.resolve(limited ? 19 : 0)
      if (name === 'offer_claim') return Promise.resolve({ requestId: owner, script: {}, cues: [] })
      return Promise.resolve(info)
    },
  }
  const receiver = createConnectHandler(false, deps); const account = createConnectHandler(true, deps)
  const issue = (body: unknown, token = 'verified-test-token', suffix = '') => new Request('http://127.0.0.1/functions/v1/connect-account/offers' + suffix, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body),
  })
  const body = { id: owner, scriptId: owner, expectedVersion: 1, claimHash: 'ab'.repeat(32) }
  check((await account(issue(body, ''))).status === 401)
  blocked = true; check((await account(issue(body))).status === 403); blocked = false
  check((await account(issue({ ...body, ownerId: owner }))).status === 400)
  check((await account(issue({ ...body, snapshot: {} }))).status === 400)
  check((await account(issue({ ...body, expectedVersion: '1' }))).status === 400)
  const created = await account(issue(body))
  check(created.status === 200 && created.headers.get('cache-control') === 'no-store')
  const result = await created.json()
  check(result.capability === undefined && result.snapshot === undefined)
  check(calls.filter(call => call.name === 'offer_create').at(-1)?.args.p_owner === owner)
  check((await account(issue({}, 'verified-test-token', '/' + owner + '/status'))).status === 200)
  check((await account(issue({}, 'verified-test-token', '/' + owner + '/cancel'))).status === 200)
  check((await receiver(request('/offers', body))).status === 404)
  for (const capability of ['ABCDEF23', 'oculyr_device_v1_' + 'A'.repeat(43), 'oculyr_claim_v1_' + 'B'.repeat(43)]) {
    check((await receiver(request(`/offers/${owner}/claim`, { capability }))).status === 400)
  }
  const capability = 'oculyr_claim_v1_' + 'A'.repeat(43)
  check((await receiver(request(`/offers/${owner}/claim`, { capability, ownerId: owner }))).status === 400)
  check((await receiver(request(`/offers/${owner}/claim?cursor=${owner}`, { capability }))).status === 400)
  check((await receiver(request(`/offers/${owner}/claim`, { capability }))).status === 200)
  const claim = calls.filter(call => call.name === 'offer_claim').at(-1)!
  check(claim.args.p_claim_hash === await digest('offer-claim:v1:' + capability))
  check(claim.args.p_claim_hash !== capability, 'Raw capability reached SQL')
  limited = true
  const rate = await receiver(request(`/offers/${owner}/claim`, { capability }))
  check(rate.status === 429 && rate.headers.get('retry-after') === '19')
  check(rate.headers.get('access-control-expose-headers') === 'Retry-After')
})
