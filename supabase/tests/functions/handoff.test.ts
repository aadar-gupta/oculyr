import { createClient } from '@supabase/supabase-js'
import { HandoffAccountClient, HandoffClient } from '../../../packages/api-client/dist/index.js'

const base = 'http://127.0.0.1:55321'
const publicKey = Deno.env.get('OCULYR_CONNECT_PUBLIC_KEY')!
const serviceKey = Deno.env.get('OCULYR_CONNECT_SERVICE_KEY')!
const password = Deno.env.get('OCULYR_CONNECT_PASSWORD')!
const expiredProof = Deno.env.get('OCULYR_CONNECT_EXPIRED_PROOF')!
const origin = 'http://127.0.0.1:4174'
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
function check(value: unknown, message = 'Local handoff assertion failed'): asserts value {
  if (!value) throw new Error(message)
}

Deno.test('real one-text handoff snapshots, cancellation, single use and session ending', async t => {
  check(publicKey && serviceKey && password, 'Local handoff configuration missing')
  const admin = createClient(base, serviceKey, { auth })
  const users: string[] = []
  const proofs = new Map<string, string>()
  const clientOptions = { projectUrl: base, publishableKey: publicKey, allowLocalhost: true }
  const receiver = new HandoffClient({ ...clientOptions, fetch: (input: RequestInfo | URL, init?: RequestInit) => {
    check(!new Headers(init?.headers).has('authorization'), 'Handoff receiver unexpectedly sent an account/device bearer')
    const path = new URL(String(input)).pathname
    const id = path.match(/\/handoffs\/([^/]+)\//)?.[1]
    if (id && typeof init?.body === 'string') proofs.set(id, JSON.parse(init.body).proof)
    return fetch(input, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), origin } })
  } })
  async function actor() {
    const email = crypto.randomUUID() + '@example.invalid'
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    check(!created.error && created.data.user, 'Could not create local handoff account')
    users.push(created.data.user.id)
    const client = createClient(base, publicKey, { auth })
    const login = await client.auth.signInWithPassword({ email, password })
    check(!login.error && login.data.session, 'Local handoff sign-in failed')
    const token = login.data.session.access_token
    return { id: created.data.user.id, token, client, handoff: new HandoffAccountClient(clientOptions, created.data.user.id, () => token) }
  }
  async function call(path: string, body: unknown, token?: string, account = false, extra: Record<string, string> = {}) {
    const response = await fetch(base + '/functions/v1/' + (account ? 'connect-account' : 'connect') + path, {
      method: 'POST', headers: { apikey: publicKey, origin, 'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}), ...extra }, body: JSON.stringify(body),
    })
    const data = await response.json() as Record<string, unknown>
    return { status: response.status, data, headers: response.headers }
  }
  try {
    const a = await actor(); const b = await actor()
    const scriptId = crypto.randomUUID(); const otherScript = crypto.randomUUID()
    const cues = Array.from({ length: 1201 }, (_, position) => ({ id: crypto.randomUUID(), position,
      text: position === 1 ? '' : `Session cue ${position}`,
      beat_override: position === 0 ? 0.5 : null, duration_override_ms: position === 2 ? 1234.5 : null }))
    check(!(await a.client.rpc('save_script', { p_id: scriptId, p_expected_version: null,
      p_patch: { title: 'Sent snapshot', text_type: 'song', default_mode: 'bpm', bpm: 93, beats_per_cue: 0.5,
        time_duration_ms: 1234.5, layout: 'previous-current-next', text_size: 'small', alignment: 'right' }, p_cues: cues })).error)
    check(!(await b.client.rpc('save_script', { p_id: otherScript, p_expected_version: null,
      p_patch: { title: 'Other owner speech' }, p_cues: [] })).error)
    const devicesBefore = await admin.from('devices').select('id', { count: 'exact', head: true })
    const pending = await receiver.start()
    check(/^[A-HJ-NP-Z2-9]{9}$/.test(pending.ticket.code) && /[A-Z]/.test(pending.ticket.code)
      && /[2-9]/.test(pending.ticket.code), 'New handoff did not issue a mixed nine-character code')
    check((await pending.poll()).status === 'waiting')
    const candidate = await a.handoff.lookup(pending.ticket.code)
    const body = { id: candidate.id, code: pending.ticket.code, scriptId, expectedVersion: 1 }
    check((await call('/handoffs/attach', body, b.token, true)).status === 404, 'Foreign script could be attached')
    check((await call('/handoffs/attach', { ...body, expectedVersion: 0 }, a.token, true)).status === 409, 'Stale version accepted')
    const receipt = await a.handoff.attach(candidate, pending.ticket.code, scriptId, 1)
    check(receipt.scriptId === scriptId && receipt.version === 1)
    check((await call('/handoffs/attach', { ...body, scriptId: otherScript }, b.token, true)).status === 404, 'Another user reclaimed request')
    check((await call(`/handoffs/${candidate.id}/cancel`, {}, b.token, true)).status === 404, 'Other user cancelled snapshot')
    check(!(await a.client.rpc('save_script', { p_id: scriptId, p_expected_version: 1,
      p_patch: { title: 'Edited after send', bpm: 120 }, p_cues: [{ ...cues[0], text: 'Changed after send' }] })).error)
    await pending.waitUntilReady()
    const loaded = await pending.consume()
    check(loaded.script?.title === 'Sent snapshot' && loaded.script.version === 1, 'Snapshot changed after Studio save')
    check(loaded.script.cues.length === 1201 && loaded.script.cues[1]?.text === '', 'Snapshot lost complete cues or pauses')
    check(loaded.script.presets.bpm.bpm === 93 && loaded.script.presets.bpm.beatsPerCue === 0.5
      && loaded.script.presets.time.durationMs === 1234.5, 'Snapshot lost timing settings')
    check(loaded.script.display.layout === 'previous-current-next' && loaded.script.display.alignment === 'right'
      && loaded.script.display.textSize === 'small', 'Snapshot lost display settings')
    const devicesAfter = await admin.from('devices').select('id', { count: 'exact', head: true })
    check(devicesAfter.count === devicesBefore.count, 'Handoff created a paired device')
    const replay = await call(`/handoffs/${candidate.id}/consume`, { proof: proofs.get(candidate.id) })
    check(replay.status === 404 && replay.data.credential === undefined && replay.data.script === undefined, 'Consumed authority replayed')
    check((await call(`/handoffs/${candidate.id}/cancel`, {}, a.token, true)).status === 409, 'Claimed recall of delivered text')
    check((await call('/handoffs/lookup', { code: pending.ticket.code }, a.token, true)).status === 404, 'Consumed code could be reused')
    check(loaded.script.cues.length === 1201, 'Server mutation incorrectly erased an already delivered reference')
    loaded.end()
    check(loaded.ended && loaded.script === null, 'Local session end retained its private text')

    await t.step('sender and receiver cancellation prevent pending delivery', async () => {
      const cancelled = await receiver.start()
      const review = await a.handoff.lookup(cancelled.ticket.code)
      await a.handoff.attach(review, cancelled.ticket.code, scriptId, 2)
      await a.handoff.cancel(review.id)
      const result = await cancelled.consume().then(() => false, () => true)
      check(result, 'Cancelled snapshot was delivered')
      const waiting = await receiver.start()
      await waiting.cancel()
      check((await call('/handoffs/lookup', { code: waiting.ticket.code }, b.token, true)).status === 404, 'Receiver cancellation left code active')
    })
    await t.step('competing real HTTP consumers receive the private payload once', async () => {
      const competing = await receiver.start()
      const review = await a.handoff.lookup(competing.ticket.code)
      await a.handoff.attach(review, competing.ticket.code, scriptId, 2)
      await competing.poll()
      const results = await Promise.all([0, 1].map(() => call(`/handoffs/${review.id}/consume`, { proof: proofs.get(review.id) })))
      check(results.filter(result => result.status === 200).length === 1
        && results.filter(result => result.status === 404).length === 1, 'HTTP consumption was not single use')
      check(results.every(result => result.data.credential === undefined && result.data.device === undefined), 'Handoff issued a device credential')
      competing.close()
    })
    await t.step('uncertain consume is not replayed and cannot become owner-wide access', async () => {
      let consumes = 0
      const lossy = new HandoffClient({ ...clientOptions, fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await fetch(input, init)
        if (String(input).endsWith('/consume')) { consumes++; await response.body?.cancel(); throw new Error('Simulated lost response') }
        return response
      } })
      const lost = await lossy.start()
      const review = await b.handoff.lookup(lost.ticket.code)
      await b.handoff.attach(review, lost.ticket.code, otherScript, 1)
      check(await lost.consume().then(() => false, () => true), 'Lost response was treated as success')
      check(await lost.consume().then(() => false, () => true), 'Uncertain consume could be replayed')
      check(consumes === 1, 'Consume was automatically replayed')
      const forbidden = await fetch(base + '/rest/v1/rpc/handoff_account', { method: 'POST',
        headers: { apikey: publicKey, authorization: 'Bearer ' + a.token, 'content-type': 'application/json' },
        body: JSON.stringify({ p_owner: a.id, p_action: 'lookup', p_code: '\\x' + 'aa'.repeat(32) }) })
      check(forbidden.status >= 400, 'Ordinary client could impersonate server handoff RPC')
      await forbidden.body?.cancel()
      check((await call('/handoffs/lookup', { code: 'ABCDEF23', ownerId: a.id }, b.token, true)).status === 400)
      check((await call('/handoffs/lookup', { code: 'ABCDEF23' }, undefined, true)).status === 401)
      check((await call('/handoffs', { proofHash: 'ab'.repeat(32) }, undefined, false, { origin: 'https://hostile.invalid' })).status === 403)
      check((await call('/handoffs/99999999-9999-4999-8999-999999999991/consume', { proof: expiredProof })).status === 404, 'Expired proof was consumed')
      check((await call(`/handoffs/${candidate.id}/poll`, { proof: 'x'.repeat(17000) })).status === 413, 'Handoff body limit bypassed')
      let guessesLimited = false
      for (let i = 0; i < 25; i++) {
        const result = await call('/handoffs/lookup', { code: 'ZZZZZZZZ' }, b.token, true)
        if (result.status === 429) { guessesLimited = true; break }
      }
      check(guessesLimited, 'Failed handoff code guesses did not consume durable account quota')
      let limited = false
      for (let i = 0; i < 8; i++) {
        const result = await call('/handoffs', { proofHash: 'aa'.repeat(32) }, undefined, false, { 'x-forwarded-for': `203.0.113.${i}` })
        if (result.status === 429) { limited = true; check(Number(result.headers.get('retry-after')) > 0); break }
      }
      check(limited, 'Spoofed source bypassed durable handoff limits')
    })
    a.handoff.close(); b.handoff.close()
  } finally {
    for (const user of users) check(!(await admin.auth.admin.deleteUser(user)).error, 'Local handoff account cleanup failed')
  }
})

Deno.test('real owner handoff metadata reconciles lost replies and cancellation races without private fields', async () => {
  const admin = createClient(base, serviceKey, { auth })
  const users: string[] = []
  const options = { projectUrl: base, publishableKey: publicKey, allowLocalhost: true }
  async function actor() {
    const email = crypto.randomUUID() + '@example.invalid'
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    check(!created.error && created.data.user)
    const id = created.data.user.id; users.push(id)
    const client = createClient(base, publicKey, { auth })
    const login = await client.auth.signInWithPassword({ email, password })
    check(!login.error && login.data.session)
    const token = login.data.session.access_token
    return { id, token, client, account: new HandoffAccountClient(options, id, () => token) }
  }
  try {
    const a = await actor(); const b = await actor()
    const scriptId = crypto.randomUUID()
    check(!(await a.client.rpc('save_script', { p_id: scriptId, p_expected_version: null, p_patch: { title: 'Status fixture' }, p_cues: [] })).error)
    // Service-created fixtures avoid consuming/raising the original five-start source budget.
    const ready = async () => {
      const bytes = () => '\\x' + Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
      const code = bytes(); const proof = bytes()
      const created = await admin.rpc('handoff_create', { p_code: code, p_proof: proof })
      check(!created.error && created.data?.id)
      const id = created.data.id as string
      const attached = await admin.rpc('handoff_account', { p_owner: a.id, p_action: 'attach', p_id: id,
        p_code: code, p_script: scriptId, p_version: 1 })
      check(!attached.error)
      // Deliberately discard the attachment result: management needs only the safe ID.
      return { id, proof, expiresAt: created.data.expiresAt as string }
    }
    const first = await ready()
    const response = await fetch(`${base}/functions/v1/connect-account/handoffs/${first.id}/status`, {
      method: 'POST', headers: { apikey: publicKey, authorization: 'Bearer ' + a.token, 'content-type': 'application/json' }, body: '{}',
    })
    check(response.status === 200 && response.headers.get('cache-control') === 'no-store')
    check(Object.keys(await response.json()).sort().join(',') === 'expiresAt,id,state', 'Private fields escaped the HTTP status route')
    const metadata = await a.account.status(first.id)
    check(metadata.state === 'ready' && Date.parse(metadata.expiresAt) === Date.parse(first.expiresAt))
    check(Object.keys(metadata).sort().join(',') === 'expiresAt,id,state', 'Private fields escaped owner status')
    check(await b.account.status(first.id).then(() => false, () => true), 'Foreign owner read status')
    const consumed = await admin.rpc('handoff_receive', { p_id: first.id, p_proof: first.proof, p_action: 'consume' })
    check(!consumed.error)
    check(await a.account.cancel(first.id).then(() => false, () => true), 'Cancellation pretended to recall consumed text')
    check((await a.account.status(first.id)).state === 'consumed')

    const racing = await ready()
    const [receive, cancel] = await Promise.all([
      admin.rpc('handoff_receive', { p_id: racing.id, p_proof: racing.proof, p_action: 'consume' }),
      a.account.cancel(racing.id).then(() => true, () => false),
    ])
    const state = (await a.account.status(racing.id)).state
    check((!receive.error && !cancel && state === 'consumed') || (receive.error && cancel && state === 'cancelled'),
      'Management race did not reconcile the actual winner')

    const cancelled = await ready()
    await a.account.cancel(cancelled.id)
    check((await a.account.status(cancelled.id)).state === 'cancelled', 'Lost cancel reply could not be reconciled')
    a.account.close(); b.account.close()
  } finally {
    for (const user of users) check(!(await admin.auth.admin.deleteUser(user)).error, 'Owner status fixture cleanup failed')
  }
})
