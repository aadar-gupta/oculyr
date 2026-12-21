import { createClient } from '@supabase/supabase-js'
import { GuestAttachError, GuestHandoffClient, PendingHandoff } from '../../../packages/api-client/dist/index.js'
import { ConnectHttp } from '../../../packages/api-client/dist/connect-http.js'
import { createDefaultPresets, parseGuestText } from '../../../packages/shared-types/dist/index.js'
import { randomSessionCode } from '../../functions/_shared/handoff-code.ts'
import { verifySharedSourceQuota } from './quota-fixture.ts'

const base = 'http://127.0.0.1:55321'
const publicKey = Deno.env.get('OCULYR_CONNECT_PUBLIC_KEY')!
const serviceKey = Deno.env.get('OCULYR_CONNECT_SERVICE_KEY')!
const localHash = Deno.env.get('OCULYR_CONNECT_HASH_KEY')!
const origin = 'http://127.0.0.1:4174'
function check(value: unknown, message = 'Local guest handoff assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
async function hash(value: string) {
  return '\\x' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    byte => byte.toString(16).padStart(2, '0')).join('')
}
const localFetch: typeof fetch = (input, init) => {
  check(!new Headers(init?.headers).has('authorization'), 'Guest client sent an account/device bearer')
  return fetch(input, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), origin } })
}
Deno.test('real guest snapshots use independent proofs, no account persistence and unchanged receiver parsing', async t => {
  check(publicKey && serviceKey && /^[a-f0-9]{64}$/.test(localHash), 'Local guest configuration missing')
  const admin = createClient(base, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const hmac = await crypto.subtle.importKey('raw', Uint8Array.from(localHash.match(/../g)!, v => Number.parseInt(v, 16)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const options = { projectUrl: base, publishableKey: publicKey, allowLocalhost: true, fetch: localFetch }
  const clients: GuestHandoffClient[] = []
  const receivers: PendingHandoff[] = []
  const fixtures: { id: string; proof: string }[] = []
  const makeClient = (customFetch = localFetch) => { const client = new GuestHandoffClient({ ...options, fetch: customFetch }); clients.push(client); return client }
  async function fixture() {
    const proof = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
    const code = randomSessionCode()
    const signed = await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode('handoff:code:' + code))
    const codeHash = '\\x' + Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('')
    const created = await admin.rpc('handoff_create', { p_code: codeHash, p_proof: await hash(proof) })
    check(!created.error && created.data?.id && created.data?.expiresAt && created.data?.pollAfterMs === 2000, 'Guest receiver fixture failed')
    const ticket = { id: created.data.id as string, expiresAt: created.data.expiresAt as string, code, pollAfterMs: 2000 }
    const receiver = new PendingHandoff(new ConnectHttp(options), ticket, proof, () => performance.now())
    receivers.push(receiver)
    fixtures.push({ id: ticket.id, proof })
    return { receiver, proof, code, target: { id: ticket.id, expiresAt: ticket.expiresAt } }
  }
  async function post(path: string, body: unknown, account = false, extra: Record<string, string> = {}) {
    const response = await fetch(`${base}/functions/v1/${account ? 'connect-account' : 'connect'}${path}`, {
      method: 'POST', headers: { apikey: publicKey, origin, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body),
    })
    const data = await response.json() as Record<string, unknown>
    return { status: response.status, data, headers: response.headers }
  }
  const text = parseGuestText({ title: 'Synthetic guest text', description: '', textType: 'song', defaultMode: 'bpm',
    presets: { ...createDefaultPresets(), bpm: { ...createDefaultPresets().bpm, bpm: 93, beatsPerCue: 0.5 } },
    cues: Array.from({ length: 1201 }, (_, position) => ({ id: crypto.randomUUID(), position,
      text: position === 1 ? '' : position === 0 ? '😀'.repeat(80) : 'Synthetic guest cue',
      beatOverride: null, durationOverrideMs: position === 2 ? 1234.5 : null })) })
  try {
    let healthy = false
    for (let attempt = 0; attempt < 80; attempt++) {
      const result = await admin.rpc('guest_retention_ready')
      check(!result.error, 'Guest retention gate unavailable')
      if (result.data === true) { healthy = true; break }
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    check(healthy, 'Real scheduled cleanup did not become healthy')
    const before = await admin.rpc('oculyr_test_guest_account_counts')
    check(!before.error && Array.isArray(before.data) && before.data.length === 6, 'Guest initial account-count query failed')
    const client = makeClient()
    check((await client.policy()).available, 'Initial guest policy rejected real healthy retention')
    await t.step('guest policy stays healthy across genuine scheduled cleanup ticks', async () => {
      for (let tick = 0; tick < 3; tick++) {
        await new Promise(resolve => setTimeout(resolve, 3500))
        check((await client.policy()).available, 'Guest policy rejected a healthy scheduled transition')
      }
    })
    const first = await fixture()
    const target = await client.lookup(first.code)
    check(target.id === first.target.id)
    const delivery = await client.attach(target, first.code, text)
    check(delivery.info.state === 'ready' && !JSON.stringify(delivery).includes('oculyr_guest_v1_'))
    await first.receiver.waitUntilReady()
    const loaded = await first.receiver.consume()
    check(loaded.script?.ownerId === first.target.id && loaded.script.id === first.target.id, 'Guest metadata was not isolated')
    check(loaded.script.cues.length === 1201 && loaded.script.cues[1]?.text === '', 'Guest snapshot lost complete writing')
    check(loaded.script.cues[0]?.text === text.cues[0]?.text && loaded.script.presets.bpm.beatsPerCue === 0.5
      && loaded.script.cues[2]?.durationOverrideMs === 1234.5, 'Guest snapshot changed Unicode or timing')
    check((await delivery.status()).state === 'consumed')
    const after = await admin.rpc('oculyr_test_guest_account_counts')
    check(!after.error && Array.isArray(after.data) && after.data.length === 6, 'Guest final account-count query failed')
    check(JSON.stringify(before.data) === JSON.stringify(after.data), 'Guest send persisted account records')
    loaded.end(); check(loaded.script === null)

    await t.step('raw title and ownership payloads cannot bypass SQL validation', async () => {
      const invalid = await fixture()
      const senderHash = 'ab'.repeat(32)
      for (const title of ['\t\n', 'a' + ' '.repeat(200)]) {
        const result = await post('/guest-handoffs/attach', {
          id: invalid.target.id, code: invalid.code, senderHash, text: { ...text, title } })
        check(result.status === 400, 'Invalid raw title accepted')
      }
      const result = await post('/guest-handoffs/attach', { id: invalid.target.id, code: invalid.code, senderHash,
        text: { ...text, ownerId: first.target.id } })
      check(result.status === 400, 'Guest supplied account authority accepted')
      await invalid.receiver.cancel()
    })
    await t.step('competing guests attach one snapshot and wrong-purpose proofs never download', async () => {
      const racing = await fixture()
      const a = makeClient(); const b = makeClient()
      const results = await Promise.all([a, b].map(c => c.attach(racing.target, racing.code, text).then(value => value, () => null)))
      check(results.filter(Boolean).length === 1, 'Competing guests both attached')
      const winner = results.find(Boolean)!
      let managementProof = ''
      const captures = makeClient((input, init) => {
        if (String(input).endsWith('/attach')) throw new Error('Synthetic uncertain attach')
        managementProof = (JSON.parse(String(init?.body)) as { proof: string }).proof
        return localFetch(input, init)
      })
      // A fresh local proof is deliberately unrelated to the winning delivery.
      const other = await fixture()
      const unknown = await captures.attach(other.target, other.code, text).catch(error => error as GuestAttachError)
      check(unknown instanceof GuestAttachError)
      await unknown.delivery.status().catch(() => undefined)
      check(managementProof.startsWith('oculyr_guest_v1_'))
      check((await post(`/handoffs/${racing.target.id}/consume`, { proof: managementProof })).status === 400)
      check((await post(`/guest-handoffs/${racing.target.id}/cancel`, { proof: racing.proof })).status === 400)
      check((await post(`/guest-handoffs/${racing.target.id}/status`, { proof: 'oculyr_claim_v1_' + racing.proof })).status === 400)
      await other.receiver.cancel()
      const session = await racing.receiver.consume(); session.end()
      check((await winner.cancel()).state === 'consumed', 'Guest cancel falsely recalled received content')
    })
    await t.step('lost attachment replies retain explicit management without replay', async () => {
      const pending = await fixture(); let attachments = 0
      const lossy = makeClient(async (input, init) => {
        const response = await localFetch(input, init)
        if (String(input).endsWith('/attach')) { attachments++; await response.body?.cancel(); throw new Error('Synthetic lost guest reply') }
        return response
      })
      const issue = await lossy.attach(pending.target, pending.code, text).catch(error => error as GuestAttachError)
      check(issue instanceof GuestAttachError && issue.kind === 'network')
      check((await issue.delivery.status()).state === 'ready')
      check(await lossy.attach(pending.target, pending.code, text).then(() => false, () => true))
      check(attachments === 1, 'Guest attachment replayed')
      check((await issue.delivery.cancel()).state === 'cancelled')
      check(await pending.receiver.consume().then(() => false, () => true))
    })
    await t.step('account boundary, service-only SQL, CORS and guest quotas stay isolated', async () => {
      check((await post('/guest-handoffs/lookup', { code: 'ABC234XYZ' }, true)).status === 404,
        'Guest route was exposed through the account function')
      check((await post('/guest-handoffs/policy', {}, false, { origin: 'https://hostile.invalid' })).status === 403)
      check((await post('/guest-handoffs/policy', {}, false, { authorization: 'Bearer unrelated' })).status === 400)
      const rpc = await fetch(base + '/rest/v1/rpc/guest_handoff', { method: 'POST',
        headers: { apikey: publicKey, 'content-type': 'application/json' }, body: JSON.stringify({ p_action: 'lookup' }) })
      check(rpc.status >= 400, 'Anonymous caller executed service-only SQL'); await rpc.body?.cancel()
      const signed = await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode('guest:source:unverified'))
      const source = '\\x' + Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('')
      await verifySharedSourceQuota({
        async prime() {
          // Use the real service-only, separately committed budget RPC, not a
          // production limit override. This is fixture setup, never an API bypass.
          const results = await Promise.all(Array.from({ length: 31 }, () =>
            admin.rpc('guest_handoff_budget', { p_kind: 'lookup-source', p_subject: source })))
          check(results.every(result => !result.error && typeof result.data === 'number'), 'Guest quota fixture failed')
          const current = await admin.rpc('guest_handoff_budget', { p_kind: 'lookup-source', p_subject: source })
          check(!current.error && typeof current.data === 'number', 'Guest quota fixture probe failed')
          return current.data
        },
        async attempt(index) {
          const result = await post('/guest-handoffs/lookup', { code: 'ZZZ999ZZZ' }, false,
            { 'x-forwarded-for': `203.0.113.${index}` })
          return { status: result.status, retryAfter: result.headers.get('retry-after') }
        },
      })
    })
  } finally {
    clients.forEach(client => client.close())
    for (const fixture of fixtures) {
      const result = await post(`/handoffs/${fixture.id}/cancel`, { proof: fixture.proof })
      check(result.status === 200 || result.status === 404, 'Guest receiver fixture cleanup failed')
    }
    for (const receiver of receivers) receiver.close()
    // Guest rows have no owner cascade. Revoke remaining receiver authority explicitly.
    // Terminal metadata/proof digests are bounded by the scheduled retention policy.
  }
})
