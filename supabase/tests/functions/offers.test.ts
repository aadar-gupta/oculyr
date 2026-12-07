import { createClient } from '@supabase/supabase-js'
import { ConnectError, OfferAccountClient, OfferClaimClient, OfferIssueError } from '../../../packages/api-client/dist/index.js'

const base = 'http://127.0.0.1:55321'
const publicKey = Deno.env.get('OCULYR_CONNECT_PUBLIC_KEY')!
const serviceKey = Deno.env.get('OCULYR_CONNECT_SERVICE_KEY')!
const password = Deno.env.get('OCULYR_CONNECT_PASSWORD')!
const expiredProof = Deno.env.get('OCULYR_CONNECT_EXPIRED_PROOF')!
const origin = 'http://127.0.0.1:4174'
const options = { projectUrl: base, publishableKey: publicKey, allowLocalhost: true }
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
function check(value: unknown, message = 'Local QR offer assertion failed'): asserts value {
  if (!value) throw new Error(message)
}

Deno.test('real Studio-issued QR offers expose one immutable snapshot to one capability holder', async t => {
  check(publicKey && serviceKey && password, 'Local offer configuration missing')
  const admin = createClient(base, serviceKey, { auth })
  const users: string[] = []
  const issuers: OfferAccountClient[] = []
  const receivers: OfferClaimClient[] = []
  async function actor() {
    const email = crypto.randomUUID() + '@example.invalid'
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    check(!created.error && created.data.user, 'Could not create local offer account')
    users.push(created.data.user.id)
    const db = createClient(base, publicKey, { auth })
    const login = await db.auth.signInWithPassword({ email, password })
    check(!login.error && login.data.session, 'Local offer sign-in failed')
    const token = login.data.session.access_token
    const issuer = new OfferAccountClient(options, created.data.user.id, () => token)
    issuers.push(issuer)
    return { id: created.data.user.id, token, db, issuer }
  }
  function receiver(fetcher?: typeof fetch) {
    const client = new OfferClaimClient({ ...options, ...(fetcher ? { fetch: fetcher } : {}) })
    receivers.push(client); return client
  }
  async function call(path: string, body: unknown, token?: string, account = false, extra: Record<string, string> = {}) {
    const response = await fetch(base + '/functions/v1/' + (account ? 'connect-account' : 'connect') + path, {
      method: 'POST', headers: { apikey: publicKey, origin, 'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}), ...extra }, body: JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() as Record<string, unknown>, headers: response.headers }
  }
  try {
    const a = await actor(); const b = await actor()
    const script = crypto.randomUUID(); const foreign = crypto.randomUUID()
    const cues = Array.from({ length: 1201 }, (_, position) => ({ id: crypto.randomUUID(), position,
      text: position === 1 ? '' : `QR session line ${position}`, beat_override: position === 0 ? 0.5 : null,
      duration_override_ms: position === 2 ? 1234.5 : null }))
    check(!(await a.db.rpc('save_script', { p_id: script, p_expected_version: null,
      p_patch: { title: 'Frozen QR text', text_type: 'song', default_mode: 'bpm', bpm: 93, beats_per_cue: 0.5,
        time_duration_ms: 1234.5, layout: 'previous-current-next', text_size: 'small', alignment: 'right' }, p_cues: cues })).error)
    check(!(await b.db.rpc('save_script', { p_id: foreign, p_expected_version: null,
      p_patch: { title: 'Other owner QR text' }, p_cues: [] })).error)
    const devicesBefore = await a.db.from('devices').select('id', { count: 'exact', head: true })
    check(!devicesBefore.error && devicesBefore.count !== null, 'Local owner device count unavailable')
    const offer = await a.issuer.issue(script, 1)
    const payload = offer.qrPayload
    check(typeof payload === 'string', 'No QR capability produced')
    const capability = payload.split(':')[3]
    const metadata = await a.issuer.status(offer.info.id)
    check(Object.keys(metadata).sort().join(',') === 'expiresAt,id,scriptId,state,version', 'Owner metadata contained extra authority/content')
    const rawStatus = await call(`/offers/${offer.info.id}/status`, {}, a.token, true)
    check(rawStatus.status === 200 && Object.keys(rawStatus.data).sort().join(',') === 'expiresAt,id,scriptId,state,version',
      'Raw owner status disclosed private snapshot/authority')
    check(await b.issuer.status(offer.info.id).then(() => false, error => error instanceof ConnectError && error.kind === 'unavailable'), 'Foreign owner read metadata')
    check(await b.issuer.cancel(offer.info.id).then(() => false, error => error instanceof ConnectError && error.kind === 'unavailable'), 'Foreign owner cancelled QR')
    check(await b.issuer.issue(script, 1).then(() => false, error => error instanceof ConnectError && error.kind === 'unavailable'), 'Foreign script could be offered')
    check(await a.issuer.issue(script, 0).then(() => false, error => error instanceof ConnectError && error.kind === 'conflict'), 'Stale saved version offered')
    check((await call(`/offers/${offer.info.id}/claim`, { capability: 'oculyr_claim_v1_' + 'A'.repeat(43) })).status === 404,
      'Wrong capability returned content')
    check(!(await a.db.rpc('save_script', { p_id: script, p_expected_version: 1,
      p_patch: { title: 'Edited after QR', bpm: 120 }, p_cues: [{ ...cues[0], text: 'Changed after QR' }] })).error)
    const incoming = receiver((input: RequestInfo | URL, init?: RequestInit) => {
      check(!new Headers(init?.headers).has('authorization'), 'QR claim unexpectedly sent account/device authorization')
      return fetch(input, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), origin } })
    })
    const loaded = await incoming.claim(payload)
    check(loaded.script?.id === script && loaded.script.title === 'Frozen QR text' && loaded.script.version === 1,
      'QR did not bind its reviewed saved version')
    check(loaded.script.cues.length === 1201 && loaded.script.cues[1]?.text === '', 'Incomplete QR snapshot')
    check(loaded.script.presets.bpm.bpm === 93 && loaded.script.presets.bpm.beatsPerCue === 0.5
      && loaded.script.presets.time.durationMs === 1234.5, 'Independent/fractional settings changed')
    check(loaded.script.display.layout === 'previous-current-next' && loaded.script.display.textSize === 'small'
      && loaded.script.display.alignment === 'right', 'Display settings changed')
    const replay = await call(`/offers/${offer.info.id}/claim`, { capability })
    check(replay.status === 404 && replay.data.script === undefined && replay.data.credential === undefined, 'Consumed QR replayed')
    check((await a.issuer.status(offer.info.id)).state === 'claimed' && offer.qrPayload === null, 'Claimed issuer capability retained')
    check((await a.issuer.cancel(offer.info.id)).state === 'claimed', 'Cancellation pretended to recall delivered text')
    check(loaded.script.cues.length === 1201, 'Server cancellation incorrectly erased a delivered reference')
    loaded.end(); check(loaded.script === null)
    const devicesAfter = await a.db.from('devices').select('id', { count: 'exact', head: true })
    check(!devicesAfter.error && devicesAfter.count === devicesBefore.count, 'QR offer enrolled a device')

    await t.step('pending cancellation and legacy/public token separation are enforced', async () => {
      const pending = await a.issuer.issue(script, 2)
      const qr = pending.qrPayload; check(typeof qr === 'string')
      check((await a.issuer.cancel(pending.info.id)).state === 'cancelled')
      check(pending.qrPayload === null)
      check(await receiver().claim(qr).then(() => false, error => error instanceof ConnectError && error.kind === 'unavailable'), 'Cancelled QR delivered a snapshot')
      const old = `oculyr-session:1:${crypto.randomUUID()}:ABCDEF23`
      check(await receiver().claim(old).then(() => false, error => error instanceof ConnectError && error.kind === 'invalid'), 'Public locator accepted as a claim')
      check((await call(`/offers/${offer.info.id}/claim`, { capability: 'ABCDEF23' })).status === 400)
      check((await call(`/offers/${offer.info.id}/claim`, { capability: 'oculyr_device_v1_' + 'A'.repeat(43) })).status === 400)
      check((await call(`/offers/${offer.info.id}/claim`, { capability, ownerId: b.id })).status === 400)
      check((await call(`/handoffs/${offer.info.id}/consume`, { proof: capability })).status === 400)
      check((await call('/offers', { id: crypto.randomUUID(), scriptId: script, expectedVersion: 2,
        claimHash: 'aa'.repeat(32) }, undefined, true)).status === 401)
      check((await call(`/offers/${offer.info.id}/claim`, { capability }, undefined, false, { origin: 'https://hostile.invalid' })).status === 403)
      check((await call(`/offers/${offer.info.id}/claim`, { capability: 'x'.repeat(17000) })).status === 413)
      const direct = await fetch(base + '/rest/v1/rpc/offer_create', { method: 'POST',
        headers: { apikey: publicKey, authorization: 'Bearer ' + a.token, 'content-type': 'application/json' },
        body: JSON.stringify({ p_owner: a.id, p_id: crypto.randomUUID(), p_script: script, p_version: 2, p_claim_hash: '\\x' + 'ab'.repeat(32) }) })
      check(direct.status >= 400, 'Ordinary user invoked service-only offer RPC'); await direct.body?.cancel()
      check((await call('/offers/99999999-9999-4999-8999-999999999991/claim',
        { capability: 'oculyr_claim_v1_' + expiredProof })).status === 404, 'Expired QR capability claimed')
    })
    await t.step('competing independent HTTP scanners obtain the snapshot once', async () => {
      const ready = await b.issuer.issue(foreign, 1)
      const qr = ready.qrPayload; check(typeof qr === 'string')
      const cap = qr.split(':')[3]
      const results = await Promise.all([0, 1].map(() => call(`/offers/${ready.info.id}/claim`, { capability: cap })))
      check(results.filter(result => result.status === 200).length === 1
        && results.filter(result => result.status === 404).length === 1, 'Competing QR claims had multiple winners')
      check(results.every(result => result.data.device === undefined && result.data.credential === undefined))
      check((await b.issuer.status(ready.info.id)).state === 'claimed')
      check(ready.qrPayload === null)
    })
    await t.step('uncertain claim/issuance, bounded capacity and durable failed-attempt budgets remain safe', async () => {
      const ready = await a.issuer.issue(script, 2)
      const qr = ready.qrPayload; check(typeof qr === 'string')
      let claims = 0
      const lossy = receiver(async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await fetch(input, init); claims++
        await response.body?.cancel(); throw new Error('Simulated lost claim reply')
      })
      check(await lossy.claim(qr).then(() => false, () => true))
      check(await lossy.claim(qr).then(() => false, () => true))
      check(claims === 1, 'Lost claim reply automatically replayed')
      check((await a.issuer.status(ready.info.id)).state === 'claimed')
      const uncertain = new OfferAccountClient({ ...options, fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await fetch(input, init); await response.body?.cancel(); throw new Error('Simulated lost issuance reply')
      } }, a.id, () => a.token)
      issuers.push(uncertain)
      const error = await uncertain.issue(script, 2).then(() => null, error => error as unknown)
      check(error instanceof OfferIssueError, 'Uncertain issuance had no safe cancellation identity')
      check((await a.issuer.status(error.offerId)).state === 'ready', 'Uncertain issuance was not reconcilable')
      check((await a.issuer.cancel(error.offerId)).state === 'cancelled')
      const queued = []
      for (let i = 0; i < 5; i++) queued.push(await b.issuer.issue(foreign, 1))
      const full = await b.issuer.issue(foreign, 1).then(() => null, error => error as unknown)
      check(full instanceof OfferIssueError && full.kind === 'rate' && full.retryAfterMs > 0, 'Pending capacity not bounded over HTTP')
      check((await b.issuer.cancel(queued[0].info.id)).state === 'cancelled')
      queued.push(await b.issuer.issue(foreign, 1))
      for (const item of queued) await b.issuer.cancel(item.info.id)
      let limited = false
      for (let i = 0; i < 25; i++) {
        const result = await call('/offers', { id: crypto.randomUUID(), scriptId: foreign, expectedVersion: 1, claimHash: 'aa'.repeat(32) },
          a.token, true, { 'x-forwarded-for': `203.0.113.${i}` })
        if (result.status === 429) { limited = true; check(Number(result.headers.get('retry-after')) > 0); break }
      }
      check(limited, 'Failed/forged-source issuance bypassed committed owner budgets')
      let claimLimited = false
      for (let i = 0; i < 125; i++) {
        const result = await call(`/offers/${offer.info.id}/claim`, { capability: 'oculyr_claim_v1_' + 'A'.repeat(43) },
          undefined, false, { 'x-forwarded-for': `198.51.100.${i}` })
        if (result.status === 429) { claimLimited = true; break }
      }
      check(claimLimited, 'Failed claim attempts did not consume persistent request quota')
    })
  } finally {
    for (const client of receivers) client.close()
    for (const client of issuers) client.close()
    for (const user of users) check(!(await admin.auth.admin.deleteUser(user)).error, 'Local offer account cleanup failed')
  }
})
