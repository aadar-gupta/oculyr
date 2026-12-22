import { describe, expect, it, vi } from 'vitest'
import { GlassesClient } from '../src/glasses.js'
import { id, now, owner } from './fixtures.js'

const device = { id: id(80), ownerId: owner, name: 'Synthetic glasses', createdAt: now,
  lastSeenAt: now, revokedAt: null, state: 'connected' }
const candidate = { id: id(10), title: 'Synthetic search title', textType: 'speech', folderId: null, folderName: null }
function fixture() {
  let handle: (body: Record<string, unknown>) => Response | Promise<Response> = query =>
    Response.json({ ownerId: owner, query, items: [candidate], nextCursor: null })
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => String(url).endsWith('/device')
    ? Response.json(device) : handle(JSON.parse(String(init?.body)) as Record<string, unknown>))
  const connection = new GlassesClient({ projectUrl: 'https://project.example.invalid',
    publishableKey: 'sb_publishable_' + 'p'.repeat(20), fetch }).restore({
    version: 1, credential: 'oculyr_glasses_v1_' + 'A'.repeat(43), deviceId: device.id, ownerId: owner,
  })
  return { connection, fetch, set: (next: typeof handle) => { handle = next } }
}
describe('verified read-only glasses title search', () => {
  it('requires verification, sends only a captured query and returns minimal metadata', async () => {
    const f = fixture()
    await expect(f.connection.search({ query: 'Synthetic' })).rejects.toMatchObject({ kind: 'auth' })
    expect(f.fetch).not.toHaveBeenCalled()
    await f.connection.me()
    expect(await f.connection.search({ query: 'Synthetic' })).toEqual({ items: [candidate], nextCursor: null })
    const [url, init] = f.fetch.mock.calls.at(-1)!
    expect(String(url).endsWith('/connect/glasses/search')).toBe(true)
    expect(JSON.parse(String(init?.body))).toEqual({ query: 'Synthetic', textType: null, folderId: null, unfoldered: false, cursor: null })
    expect(init?.cache).toBe('no-store')
    expect(init?.credentials).toBe('omit')
    expect(init?.redirect).toBe('error')
    expect(new Headers(init?.headers).has('authorization')).toBe(true)
    expect(JSON.stringify(f.connection)).toBe('{}')
    f.connection.close()
  })
  it('snapshots mutable query input and binds the response to its captured filters', async () => {
    const f = fixture(); await f.connection.me()
    let release: (value: Response) => void = () => {}
    let captured: Record<string, unknown> = {}
    f.set(query => { captured = query; return new Promise(resolve => { release = resolve }) })
    const query = { query: 'Synthetic', textType: 'speech' as const }
    const operation = f.connection.search(query)
    await vi.waitFor(() => expect(f.fetch.mock.calls.length).toBe(2))
    query.query = 'Changed'
    release(Response.json({ ownerId: owner, query: captured, items: [candidate], nextCursor: null }))
    expect((await operation).items[0]).toEqual(candidate)
    expect(captured.query).toBe('Synthetic')
    f.connection.close()
  })
  it('rejects malformed input before dispatch and malformed/foreign replies after dispatch', async () => {
    const f = fixture(); await f.connection.me()
    for (const query of ['', ' ', '😀'.repeat(201), '\ud800', 'A\nB']) {
      await expect(f.connection.search({ query })).rejects.toMatchObject({ kind: 'invalid' })
    }
    expect(f.fetch.mock.calls.length).toBe(1)
    for (const patch of [{ ownerId: id(2) }, { extra: 1 }, { items: [{ ...candidate, cues: [] }] }]) {
      f.set(query => Response.json({ ownerId: owner, query, items: [candidate], nextCursor: null, ...patch }))
      await expect(f.connection.search({ query: 'Synthetic' })).rejects.toMatchObject({ kind: 'protocol' })
    }
    f.connection.close()
  })
  it.each(['abort', 'close'] as const)('ignores late responses after %s, even when fetch ignores cancellation', async kind => {
    const f = fixture(); await f.connection.me()
    const abort = new AbortController()
    let release: (value: Response) => void = () => {}
    let captured: Record<string, unknown> = {}
    f.set(query => { captured = query; return new Promise(resolve => { release = resolve }) })
    const operation = f.connection.search({ query: 'Synthetic' }, abort.signal)
    await vi.waitFor(() => expect(f.fetch.mock.calls.length).toBe(2))
    if (kind === 'close') f.connection.close()
    else abort.abort()
    release(Response.json({ ownerId: owner, query: captured, items: [candidate], nextCursor: null }))
    await expect(operation).rejects.toMatchObject({ kind: 'cancelled' })
    f.connection.close()
  })
  it.each([401, 403, 429, 503])('does not retry HTTP %s or revive rejected authority', async status => {
    const f = fixture(); await f.connection.me()
    f.set(() => Response.json({}, { status, headers: { 'Retry-After': '3' } }))
    await expect(f.connection.search({ query: 'Synthetic' })).rejects.toMatchObject({
      kind: status === 401 ? 'auth' : status === 403 ? 'forbidden' : status === 429 ? 'rate' : 'network',
    })
    expect(f.fetch.mock.calls.length).toBe(2)
    if (status === 401 || status === 403) {
      await expect(f.connection.search({ query: 'Synthetic' })).rejects.toMatchObject({ kind: 'auth' })
      expect(f.fetch.mock.calls.length).toBe(2)
    }
    f.connection.close()
  })
})
