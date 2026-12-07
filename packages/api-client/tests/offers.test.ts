import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OfferInfo } from '@oculyr/shared-types'
import { OfferAccountClient, OfferClaimClient, OfferIssueError, offerQrIdentity } from '../src/offers.js'
import { id, lines, owner, row } from './fixtures.js'

const closers: (() => void)[] = []
afterEach(() => { for (const close of closers.splice(0)) close(); vi.useRealTimers() })
const token = (sub = owner) => 'e30.' + btoa(JSON.stringify({ sub, role: 'authenticated' })) + '.signature'
const sample = (key = id(60)) => `oculyr-text:1:${key}:oculyr_claim_v1_${'A'.repeat(43)}`
function fixture() {
  const records = new Map<string, OfferInfo>()
  let handler = (path: string, body: Record<string, unknown>): Response | Promise<Response> => {
    if (path.endsWith('/offers')) {
      const info: OfferInfo = { id: body.id as string, scriptId: body.scriptId as string, version: body.expectedVersion as number,
        expiresAt: new Date(Date.now() + 600_000).toISOString(), state: 'ready' }
      records.set(info.id, info)
      return Response.json(info)
    }
    const key = path.split('/').at(-2)!
    if (path.endsWith('/claim')) return Response.json({ requestId: key, script: row(), cues: lines() })
    return Response.json({ ...records.get(key), ...(path.endsWith('/cancel') ? { state: 'cancelled' } : {}) })
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(new URL(String(input)).pathname,
    typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}))
  const options = { projectUrl: 'https://project.example.invalid', publishableKey: 'sb_publishable_' + 'p'.repeat(20), fetch }
  const issuer = new OfferAccountClient(options, owner, async () => token())
  const receiver = new OfferClaimClient(options)
  closers.push(() => { issuer.close(); receiver.close() })
  return { records, options, issuer, receiver, fetch, handle: (next: typeof handler) => { handler = next } }
}
describe('Studio-issued one-snapshot QR offers', () => {
  it('accepts only the new versioned capability format, never public locators or arbitrary URLs', () => {
    expect(offerQrIdentity(sample())).toBe(id(60))
    for (const value of ['https://other.invalid/' + sample(), `oculyr-session:1:${id(60)}:ABCDEF23`,
      sample().replace('oculyr-text:1:', 'oculyr-text:2:'), sample() + ':extra',
      sample().replace(id(60), 'invalid'), sample().replace('oculyr_claim_v1_', 'oculyr_device_v1_'),
      sample().slice(0, -1) + 'B', 'x'.repeat(181)]) expect(() => offerQrIdentity(value)).toThrow()
  })
  it('issues a random private capability, submits only its digest and keeps ordinary serialization safe', async () => {
    const m = fixture()
    const offer = await m.issuer.issue(id(10), 1)
    const payload = offer.qrPayload
    expect(typeof payload === 'string').toBe(true)
    expect(offerQrIdentity(payload!)).toBe(offer.info.id)
    const body = JSON.parse(m.fetch.mock.calls[0]![1]!.body as string) as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['claimHash', 'expectedVersion', 'id', 'scriptId'])
    expect(typeof body.claimHash === 'string' && /^[a-f0-9]{64}$/.test(body.claimHash)).toBe(true)
    expect(JSON.stringify(body).includes('oculyr_claim_v1_')).toBe(false)
    expect(JSON.stringify(offer).includes('oculyr_claim_v1_')).toBe(false)
    expect(JSON.stringify(offer).includes('oculyr-text:')).toBe(false)
    expect((await m.issuer.status(offer.info.id)).state).toBe('ready')
    expect(typeof offer.qrPayload === 'string').toBe(true)
    offer.dispose()
    expect(offer.qrPayload === null).toBe(true)
    // Local forgetting is not a claim that the server cancelled the offer.
    expect((await m.issuer.status(offer.info.id)).state).toBe('ready')
  })
  it('returns one complete session without a continuing credential and blocks repeated local claim attempts', async () => {
    const m = fixture(); const offer = await m.issuer.issue(id(10), 1)
    const payload = offer.qrPayload!
    const loaded = await m.receiver.claim(payload)
    expect(loaded.script?.cues[1]!.text).toBe('')
    const request = m.fetch.mock.calls.at(-1)![1]!
    expect(new Headers(request.headers).has('authorization')).toBe(false)
    await expect(m.receiver.claim(payload)).rejects.toMatchObject({ kind: 'conflict' })
    expect(m.fetch.mock.calls.filter(([path]) => String(path).endsWith('/claim')).length === 1).toBe(true)
    loaded.end(); expect(loaded.script === null).toBe(true)
  })
  it('clears capabilities on terminal owner metadata without pretending claimed data was cancelled', async () => {
    for (const state of ['claimed', 'cancelled', 'expired'] as const) {
      const m = fixture(); const offer = await m.issuer.issue(id(10), 1)
      m.handle(() => Response.json({ ...offer.info, state }))
      expect((await m.issuer.cancel(offer.info.id)).state).toBe(state)
      expect(offer.qrPayload === null).toBe(true)
    }
  })
  it('expires capabilities locally and closes all remaining issuer-owned copies', async () => {
    vi.useFakeTimers()
    const m = fixture(); const offer = await m.issuer.issue(id(10), 1)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(offer.qrPayload === null).toBe(true)
    const next = await m.issuer.issue(id(10), 1)
    m.issuer.close()
    expect(next.qrPayload === null).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    await expect(m.issuer.issue(id(10), 1)).rejects.toMatchObject({ kind: 'cancelled' })
    await expect(m.issuer.status(next.info.id)).rejects.toMatchObject({ kind: 'cancelled' })
  })
  it('rejects invalid inputs and tokens for a different account without issuing a grant', async () => {
    const m = fixture()
    for (const version of [-1, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(m.issuer.issue(id(10), version)).rejects.toMatchObject({ kind: 'invalid' })
    }
    await expect(m.issuer.issue('invalid', 1)).rejects.toMatchObject({ kind: 'invalid' })
    await expect(m.issuer.cancel('invalid')).rejects.toMatchObject({ kind: 'invalid' })
    const other = new OfferAccountClient(m.options, owner, () => token(id(2))); closers.push(() => other.close())
    await expect(other.issue(id(10), 1)).rejects.toMatchObject({ kind: 'auth' })
    expect(m.fetch.mock.calls.length === 0).toBe(true)
    const controller = new AbortController(); controller.abort()
    await expect(m.issuer.issue(id(10), 1, controller.signal)).rejects.toMatchObject({ kind: 'cancelled' })
    await expect(m.receiver.claim('bad')).rejects.toMatchObject({ kind: 'invalid' })
  })
  it('retains only a safe identity after uncertain issuance and never exposes a capability', async () => {
    const m = fixture()
    m.handle(() => { throw new Error('Simulated lost reply') })
    const result = await m.issuer.issue(id(10), 1).then(() => null, error => error as unknown)
    expect(result instanceof OfferIssueError).toBe(true)
    const error = result as OfferIssueError
    expect(error.kind).toBe('network')
    expect(/^[a-f0-9-]{36}$/.test(error.offerId)).toBe(true)
    expect(JSON.stringify(error).includes('oculyr_claim_v1_')).toBe(false)
    expect(m.fetch.mock.calls.length === 1).toBe(true)
  })
  it('rejects mismatched, malformed and unexpectedly reusable acknowledgments', async () => {
    for (const patch of [{ id: id(99) }, { scriptId: id(99) }, { version: 2 }, { state: 'claimed' }, { state: 'online' }]) {
      const m = fixture()
      m.handle((_path, body) => Response.json({ id: body.id, scriptId: id(10), version: 1,
        expiresAt: new Date(Date.now() + 600_000).toISOString(), state: 'ready', ...patch }))
      await expect(m.issuer.issue(id(10), 1)).rejects.toMatchObject({ kind: 'protocol' })
    }
    const m = fixture(); const offer = await m.issuer.issue(id(10), 1)
    m.handle(() => Response.json({ ...offer.info, version: 2 }))
    await expect(m.issuer.status(offer.info.id)).rejects.toMatchObject({ kind: 'protocol' })
    m.handle(() => Response.json({ ...offer.info, id: id(99) }))
    await expect(m.issuer.status(offer.info.id)).rejects.toMatchObject({ kind: 'protocol' })
    m.handle(() => Response.json(offer.info))
    await expect(m.issuer.cancel(offer.info.id)).rejects.toMatchObject({ kind: 'protocol' })
  })
  it('does not replay failed/lost claims or expose malformed private snapshots', async () => {
    for (const body of [null, { requestId: id(99), script: row(), cues: lines() },
      { requestId: id(60), script: row(), cues: null },
      { requestId: id(60), script: row(), cues: Array.from({ length: 5001 }, () => ({})) },
      { requestId: id(60), script: row(), cues: [{ ...lines()[0], owner_id: id(99) }] }]) {
      const m = fixture()
      m.handle(() => { if (body === null) throw new Error('Lost claim response'); return Response.json(body) })
      await expect(m.receiver.claim(sample())).rejects.toMatchObject({ kind: body === null ? 'network' : 'protocol' })
      await expect(m.receiver.claim(sample())).rejects.toMatchObject({ kind: 'conflict' })
      expect(m.fetch.mock.calls.length === 1).toBe(true)
    }
  })
  it('ignores delayed issue/status/claim responses after closing the owning scope', async () => {
    const m = fixture()
    let release: (response: Response) => void = () => {}
    let sent: Record<string, unknown> = {}
    m.handle((_path, body) => { sent = body; return new Promise(resolve => { release = resolve }) })
    const issue = m.issuer.issue(id(10), 1)
    await vi.waitFor(() => expect(typeof sent.id === 'string').toBe(true))
    m.issuer.close()
    release(Response.json({ id: sent.id, scriptId: id(10), version: 1, expiresAt: new Date(Date.now() + 600_000).toISOString(), state: 'ready' }))
    await expect(issue).rejects.toMatchObject({ kind: 'cancelled' })
    const n = fixture(); const offer = await n.issuer.issue(id(10), 1)
    n.handle(() => new Promise(resolve => { release = resolve }))
    const status = n.issuer.status(offer.info.id)
    await Promise.resolve(); n.issuer.close(); release(Response.json(offer.info))
    await expect(status).rejects.toMatchObject({ kind: 'cancelled' })
    const p = fixture()
    p.handle(() => new Promise(resolve => { release = resolve }))
    const claim = p.receiver.claim(sample())
    p.receiver.close(); release(Response.json({ requestId: id(60), script: row(), cues: lines() }))
    await expect(claim).rejects.toMatchObject({ kind: 'cancelled' })
    await expect(p.receiver.claim(sample(id(61)))).rejects.toMatchObject({ kind: 'cancelled' })
  })
})
