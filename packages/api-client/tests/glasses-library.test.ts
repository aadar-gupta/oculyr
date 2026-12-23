import { describe, expect, it, vi } from 'vitest'
import { GlassesClient } from '../src/glasses.js'
import { libraryPage, libraryQuery } from '../src/glasses-library.js'
import { id, now, owner } from './fixtures.js'

const root = { folderId: null, foldersCursor: null, textsCursor: null }
const folder = (n: number, parent: string | null = null) => ({ id: id(n), owner_id: owner,
  parent_id: parent, name: `Folder ${n}`, created_at: now, updated_at: now })
const text = (n: number, parent: string | null = null) => ({ id: id(n), owner_id: owner,
  folder_id: parent, title: `Text ${n}`, text_type: 'speech', default_mode: 'manual',
  description: '', favourite: false, version: 0, updated_at: now })
const empty = () => ({ items: [] as unknown[], nextCursor: null as string | null })
const envelope = () => ({ version: 1, ownerId: owner, folderId: null as string | null,
  folder: null as unknown, parent: null as unknown, folders: empty(), texts: empty() })
function fixture() {
  let reply: (body: Record<string, unknown>) => Response | Promise<Response> = () => Response.json(envelope())
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => String(url).endsWith('/device')
    ? Response.json({ id: id(80), ownerId: owner, name: 'Synthetic glasses', createdAt: now,
      lastSeenAt: now, revokedAt: null, state: 'connected' })
    : reply(JSON.parse(String(init?.body)) as Record<string, unknown>))
  const connection = new GlassesClient({ projectUrl: 'https://project.example.invalid',
    publishableKey: 'sb_publishable_' + 'p'.repeat(20), fetch }).restore({
    version: 1, credential: 'oculyr_glasses_v1_' + 'A'.repeat(43), deviceId: id(80), ownerId: owner,
  })
  return { connection, fetch, set: (next: typeof reply) => { reply = next } }
}

describe('read-only hierarchy library contract', () => {
  it('requires verification and sends a versioned root query without changing the old folders endpoint', async () => {
    const f = fixture()
    await expect(f.connection.library()).rejects.toMatchObject({ kind: 'auth' })
    expect(f.fetch).not.toHaveBeenCalled()
    await f.connection.me()
    const value = envelope(); value.folders.items = [folder(20)]; value.texts.items = [text(30)]
    f.set(() => Response.json(value))
    const result = await f.connection.library()
    expect(result.folders.items[0]?.parentId).toBeNull()
    expect(result.texts.items[0]?.folderId).toBeNull()
    expect(Object.isFrozen(result) && Object.isFrozen(result.folders.items) && Object.isFrozen(result.folders.items[0])).toBe(true)
    const [url, init] = f.fetch.mock.calls.at(-1)!
    expect(String(url).endsWith('/connect/glasses/library')).toBe(true)
    expect(JSON.parse(String(init?.body))).toEqual({ version: 1, ...root })
    expect(init).toMatchObject({ cache: 'no-store', credentials: 'omit', redirect: 'error' })
    f.set(() => Response.json({ items: [folder(20)], nextCursor: null }))
    expect((await f.connection.folders()).items[0]?.id).toBe(id(20))
    expect(String(f.fetch.mock.calls.at(-1)![0]).endsWith('/connect/glasses/folders')).toBe(true)
    f.connection.close()
  })
  it('validates nested current/parent context, direct children and independent continuations', () => {
    const value = { ...envelope(), folderId: id(20), folder: folder(20, id(10)), parent: folder(10),
      folders: { items: [folder(21, id(20))], nextCursor: id(21) },
      texts: { items: [text(31, id(20))], nextCursor: id(31) } }
    const result = libraryPage(value, owner, { folderId: id(20), foldersCursor: id(19), textsCursor: id(30) })
    expect(result.folder?.parentId).toBe(id(10))
    expect(result.parent?.name).toBe('Folder 10')
    expect(result.folders.nextCursor).toBe(id(21))
    expect(result.texts.nextCursor).toBe(id(31))
    expect(Object.isFrozen(result.folder) && Object.isFrozen(result.parent) && Object.isFrozen(result.texts.items[0])).toBe(true)
  })
  it('accepts root-level folder context and equal UUIDs in different tables', () => {
    const value = { ...envelope(), folderId: id(20), folder: folder(20),
      folders: { items: [folder(21, id(20))], nextCursor: null },
      texts: { items: [text(21, id(20))], nextCursor: null } }
    expect(libraryPage(value, owner, { ...root, folderId: id(20) }).texts.items[0]?.id).toBe(id(21))
  })
  it('preserves Unicode folder names at the database code-point limit', () => {
    const value = { ...envelope(), folders: { items: [{ ...folder(20), name: '😀'.repeat(200) }], nextCursor: null } }
    expect(libraryPage(value, owner, root).folders.items[0]?.name).toBe('😀'.repeat(200))
    value.folders.items[0]!.name += '😀'
    expect(() => libraryPage(value, owner, root)).toThrow()
  })
  it.each([null, {}, { ...root, extra: 1 }, { ...root, folderId: '' },
    { ...root, foldersCursor: 1 }, { ...root, textsCursor: undefined }])('rejects malformed input %j before dispatch', async value => {
    const f = fixture(); await f.connection.me()
    await expect(f.connection.library(value as typeof root)).rejects.toMatchObject({ kind: 'invalid' })
    expect(f.fetch).toHaveBeenCalledTimes(1)
    f.connection.close()
  })
  it('captures mutable input and canonicalizes UUID spelling', async () => {
    expect(libraryQuery({ ...root, folderId: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA' }).folderId)
      .toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    const f = fixture(); await f.connection.me()
    let release: (response: Response) => void = () => {}
    f.set(() => new Promise(resolve => { release = resolve }))
    const query = { ...root, folderId: id(20) }
    const pending = f.connection.library(query)
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(2))
    query.folderId = id(21)
    release(Response.json({ ...envelope(), folderId: id(20), folder: folder(20) }))
    expect((await pending).folderId).toBe(id(20))
    f.connection.close()
  })
  it.each([
    { version: 2 }, { ownerId: id(2) }, { folderId: id(20) }, { extra: true },
    { folder: folder(20) }, { parent: folder(20) },
    { folders: { items: [folder(21, id(20))], nextCursor: null } },
    { folders: { items: [{ ...folder(21), owner_id: id(2) }], nextCursor: null } },
    { folders: { items: [{ ...folder(21), parent_id: id(21) }], nextCursor: null } },
    { folders: { items: [{ ...folder(21), name: ' ' }], nextCursor: null } },
    { folders: { items: [{ ...folder(21), name: 'x'.repeat(201) }], nextCursor: null } },
    { folders: { items: [{ ...folder(21), extra: 1 }], nextCursor: null } },
    { folders: { items: [folder(21), folder(21)], nextCursor: null } },
    { folders: { items: [folder(22), folder(21)], nextCursor: null } },
    { folders: { items: [folder(21)], nextCursor: id(22) } },
    { folders: { items: [], nextCursor: id(22) } },
    { folders: { items: [], nextCursor: null, extra: true } },
    { folders: { items: Array.from({ length: 101 }, (_, index) => folder(100 + index)), nextCursor: null } },
    { texts: { items: [text(31, id(20))], nextCursor: null } },
    { texts: { items: [{ ...text(31), owner_id: id(2) }], nextCursor: null } },
    { texts: { items: [{ ...text(31), cues: [] }], nextCursor: null } },
  ])('rejects malformed or mismatched root response %#', patch => {
    expect(() => libraryPage({ ...envelope(), ...patch }, owner, root)).toThrow()
  })
  it.each([
    { folder: null }, { folder: folder(22) }, { folder: folder(20, id(10)), parent: null },
    { folder: folder(20, id(10)), parent: folder(11) },
    { folder: folder(20, id(10)), parent: folder(10, id(20)) },
    { folder: folder(20), parent: folder(10) },
    { folder: folder(20, id(10)), parent: folder(10), folders: { items: [folder(10, id(20))], nextCursor: null } },
  ])('rejects missing, cyclic or inconsistent nested context %#', patch => {
    expect(() => libraryPage({ ...envelope(), folderId: id(20), ...patch },
      owner, { ...root, folderId: id(20) })).toThrow()
  })
  it.each(['abort', 'close'] as const)('discards late library responses after %s', async action => {
    const f = fixture(); await f.connection.me()
    let release: (response: Response) => void = () => {}
    f.set(() => new Promise(resolve => { release = resolve }))
    const abort = new AbortController()
    const pending = f.connection.library(root, abort.signal)
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(2))
    if (action === 'close') f.connection.close()
    else abort.abort()
    release(Response.json(envelope()))
    await expect(pending).rejects.toMatchObject({ kind: 'cancelled' })
    f.connection.close()
  })
  it.each([401, 403, 404, 429, 503])('does not retry HTTP %s or invent location metadata', async status => {
    const f = fixture(); await f.connection.me()
    f.set(() => Response.json({}, { status, headers: { 'Retry-After': '3' } }))
    await expect(f.connection.library()).rejects.toMatchObject({
      kind: status === 401 ? 'auth' : status === 403 ? 'forbidden' : status === 404 ? 'unavailable' : status === 429 ? 'rate' : 'network',
    })
    expect(f.fetch).toHaveBeenCalledTimes(2)
    f.connection.close()
  })
})
