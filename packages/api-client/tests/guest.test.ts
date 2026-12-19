import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDefaultPresets, GUEST_RETENTION_MS, parseGuestText } from '@oculyr/shared-types'
import { GuestAttachError, GuestHandoffClient } from '../src/guest.js'
import { id } from './fixtures.js'

const closes: (() => void)[] = []
afterEach(() => { closes.splice(0).forEach(close => close()); vi.useRealTimers() })
const code = 'ABC234XYZ'
function content(count = 1) {
  return parseGuestText({ title: 'Synthetic guest fixture', description: '', textType: 'song', defaultMode: 'bpm',
    presets: createDefaultPresets(), cues: Array.from({ length: count }, (_, position) => ({
      id: id(position + 1), position, text: 'Synthetic guest cue', beatOverride: null, durationOverrideMs: null,
    })) })
}
function fixture() {
  const target = { id: id(80), expiresAt: new Date(Date.now() + 600_000).toISOString() }
  let handler: (path: string, body: Record<string, unknown>) => Response | Promise<Response> = path => {
    if (path.endsWith('/policy')) return Response.json({ available: true, retentionMs: GUEST_RETENTION_MS, receiveWindowMs: 600_000 })
    if (path.endsWith('/lookup')) return Response.json(target)
    return Response.json({ ...target, state: path.endsWith('/cancel') ? 'cancelled' : 'ready' })
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname
    return handler(path, JSON.parse(String(init?.body)) as Record<string, unknown>)
  })
  const client = new GuestHandoffClient({ projectUrl: 'https://project.example.invalid',
    publishableKey: 'sb_publishable_' + 'p'.repeat(20), fetch })
  closes.push(() => client.close())
  return { target, client, fetch, handle: (next: typeof handler) => { handler = next } }
}
describe('memory-only guest sender', () => {
  it('sends only a purpose-separated digest at attach and exposes no secret in metadata/serialization', async () => {
    const m = fixture()
    expect((await m.client.policy()).available).toBe(true)
    expect(await m.client.lookup('abc 234 xyz')).toEqual(m.target)
    const delivery = await m.client.attach(m.target, code, content(500))
    expect(delivery.info.state).toBe('ready')
    const attach = m.fetch.mock.calls.find(([url]) => String(url).endsWith('/attach'))![1]!
    expect(new Headers(attach.headers).has('authorization')).toBe(false)
    expect(attach.credentials).toBe('omit')
    expect(attach.cache).toBe('no-store')
    const body = JSON.parse(String(attach.body)) as { senderHash: string; text: { cues: unknown[] } }
    expect(/^[a-f0-9]{64}$/.test(body.senderHash)).toBe(true)
    expect(body.text.cues.length).toBe(500)
    expect(JSON.stringify(delivery).includes('oculyr_guest_v1_')).toBe(false)
    expect(JSON.stringify(delivery.info).includes('Synthetic guest')).toBe(false)
    await delivery.status()
    const proof = (JSON.parse(String(m.fetch.mock.calls.at(-1)![1]!.body)) as { proof: string }).proof
    expect(proof.startsWith('oculyr_guest_v1_') && proof.length === 'oculyr_guest_v1_'.length + 43).toBe(true)
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('guest-sender:v1:' + proof))
    const expected = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
    expect(body.senderHash === expected).toBe(true)
    expect(String(attach.body).includes(proof)).toBe(false)
    await delivery.cancel()
    expect(delivery.info.state).toBe('cancelled')
    await expect(delivery.status()).rejects.toMatchObject({ kind: 'cancelled' })
  })
  it('reserves an attempted session before awaiting and never repeats an uncertain attach', async () => {
    const m = fixture()
    m.handle(() => { throw new Error('Synthetic lost response') })
    const first = m.client.attach(m.target, code, content())
    await expect(m.client.attach(m.target, code, content())).rejects.toMatchObject({ kind: 'conflict' })
    const error = await first.catch(error => error as unknown)
    expect(error instanceof GuestAttachError).toBe(true)
    const issue = error as GuestAttachError
    expect(issue.kind).toBe('network')
    expect(issue.delivery.info.state).toBe('unknown')
    expect(JSON.stringify(issue).includes('oculyr_guest_v1_')).toBe(false)
    expect(JSON.stringify(issue).includes('Synthetic guest')).toBe(false)
    expect(m.fetch.mock.calls.length).toBe(1)
    m.handle(() => Response.json({}, { status: 404 }))
    await expect(issue.delivery.status()).rejects.toMatchObject({ kind: 'unavailable' })
    expect(issue.delivery.info.state).toBe('unknown')
    m.handle(() => Response.json({ ...m.target, state: 'ready' }))
    expect((await issue.delivery.status()).state).toBe('ready')
    await expect(m.client.attach(m.target, code, content())).rejects.toMatchObject({ kind: 'conflict' })
  })
  it('keeps malformed success uncertain and rejects extra/mismatched receipt fields', async () => {
    for (const patch of [{ state: 'consumed' }, { state: 'bad' }, { id: id(90) },
      { expiresAt: new Date(Date.now() + 500_000).toISOString() }, { extra: true }]) {
      const m = fixture()
      m.handle(() => Response.json({ ...m.target, state: 'ready', ...patch }))
      const result = await m.client.attach(m.target, code, content()).catch(error => error as GuestAttachError)
      expect(result instanceof GuestAttachError).toBe(true)
      const issue = result as GuestAttachError
      expect(issue.kind).toBe('protocol')
      expect(issue.delivery.info.state).toBe('unknown')
      await expect(m.client.attach(m.target, code, content())).rejects.toMatchObject({ kind: 'conflict' })
    }
  })
  it('clears proof on definitive rejection, but retains the attempted ID guard', async () => {
    for (const status of [400, 401, 403, 404, 409, 410, 429]) {
      const m = fixture()
      m.handle(() => Response.json({ error: 'synthetic' }, { status }))
      const error = await m.client.attach(m.target, code, content()).catch(error => error as GuestAttachError)
      expect(error instanceof GuestAttachError).toBe(true)
      const delivery = (error as GuestAttachError).delivery
      expect(delivery.info.state).toBe('unavailable')
      await expect(delivery.status()).rejects.toMatchObject({ kind: 'cancelled' })
      await expect(m.client.attach(m.target, code, content())).rejects.toMatchObject({ kind: 'conflict' })
    }
  })
  it('preserves uncertain management and reconciles actual consumed/expired states', async () => {
    for (const state of ['consumed', 'expired'] as const) {
      const m = fixture(); const delivery = await m.client.attach(m.target, code, content())
      m.handle(() => Response.json({ ...m.target, state: 'ready' }))
      await expect(delivery.cancel()).rejects.toMatchObject({ kind: 'protocol' })
      m.handle(() => Response.json({ ...m.target, state, snapshot: {} }))
      await expect(delivery.status()).rejects.toMatchObject({ kind: 'protocol' })
      m.handle(() => Response.json({ ...m.target, id: id(99), state }))
      await expect(delivery.status()).rejects.toMatchObject({ kind: 'protocol' })
      m.handle(() => Response.json({ ...m.target, state }))
      expect((await delivery.cancel()).state).toBe(state)
      await expect(delivery.cancel()).rejects.toMatchObject({ kind: 'cancelled' })
    }
  })
  it('treats authoritative unavailable as unavailable, not confirmation of receipt or cancellation', async () => {
    const m = fixture(); const delivery = await m.client.attach(m.target, code, content())
    m.handle(() => Response.json({}, { status: 404 }))
    await expect(delivery.status()).rejects.toMatchObject({ kind: 'unavailable' })
    expect(delivery.info.state).toBe('unavailable')
    await expect(delivery.cancel()).rejects.toMatchObject({ kind: 'cancelled' })
  })
  it('bounds policy, input, expiry and scope lifetime without issuing requests', async () => {
    const m = fixture()
    await expect(m.client.attach({ ...m.target, id: 'bad' }, code, content())).rejects.toMatchObject({ kind: 'invalid' })
    await expect(m.client.lookup('bad')).rejects.toMatchObject({ kind: 'invalid' })
    await expect(m.client.attach({ ...m.target, expiresAt: '2020-01-01T00:00:00Z' }, code, content())).rejects.toMatchObject({ kind: 'expired' })
    const abort = new AbortController(); abort.abort()
    await expect(m.client.attach(m.target, code, content(), abort.signal)).rejects.toMatchObject({ kind: 'cancelled' })
    expect(m.fetch.mock.calls.length).toBe(0)
    m.client.close()
    await expect(m.client.policy()).rejects.toMatchObject({ kind: 'cancelled' })
    await expect(m.client.lookup(code)).rejects.toMatchObject({ kind: 'cancelled' })
    await expect(m.client.attach(m.target, code, content())).rejects.toMatchObject({ kind: 'cancelled' })
    const n = fixture()
    for (const patch of [{ available: 'yes' }, { retentionMs: 1 }, { receiveWindowMs: 1 }, { extra: 1 }]) {
      n.handle(() => Response.json({ available: true, retentionMs: GUEST_RETENTION_MS, receiveWindowMs: 600_000, ...patch }))
      await expect(n.client.policy()).rejects.toMatchObject({ kind: 'protocol' })
    }
    n.handle(() => Response.json({ ...n.target, extra: 1 }))
    await expect(n.client.lookup(code)).rejects.toMatchObject({ kind: 'protocol' })
    n.handle(() => Response.json(n.target)); await n.client.lookup(code)
    n.handle(() => Response.json({ ...n.target, expiresAt: new Date(Date.now() + 500_000).toISOString() }))
    await expect(n.client.lookup(code)).rejects.toMatchObject({ kind: 'protocol' })
  })
  it('clears timers on close/terminal and never infers expiry solely from code deadline', async () => {
    vi.useFakeTimers()
    const m = fixture(); const delivery = await m.client.attach(m.target, code, content())
    await vi.advanceTimersByTimeAsync(600_001)
    expect(delivery.info.state).toBe('ready')
    m.handle(() => Response.json({ ...m.target, state: 'consumed' }))
    expect((await delivery.status()).state).toBe('consumed')
    expect(vi.getTimerCount()).toBe(0)
    const n = fixture(); const next = await n.client.attach(n.target, code, content())
    await vi.advanceTimersByTimeAsync(GUEST_RETENTION_MS)
    await expect(next.status()).rejects.toMatchObject({ kind: 'cancelled' })
    expect(vi.getTimerCount()).toBe(0)
  })
  it('does not revive delayed attach or management after scope disposal', async () => {
    const m = fixture()
    let release: (value: Response) => void = () => {}
    m.handle(() => new Promise(resolve => { release = resolve }))
    const attaching = m.client.attach(m.target, code, content())
    await vi.waitFor(() => expect(m.fetch.mock.calls.length).toBe(1))
    m.client.close()
    release(Response.json({ ...m.target, state: 'ready' }))
    await expect(attaching).rejects.toMatchObject({ kind: 'cancelled' })
    const n = fixture(); const delivery = await n.client.attach(n.target, code, content())
    n.handle(() => new Promise(resolve => { release = resolve }))
    const status = delivery.status()
    await expect(delivery.cancel()).rejects.toMatchObject({ kind: 'conflict' })
    n.client.close(); release(Response.json({ ...n.target, state: 'ready' }))
    await expect(status).rejects.toMatchObject({ kind: 'cancelled' })
  })
})
