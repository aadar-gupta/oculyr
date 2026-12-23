import { afterEach, describe, expect, it, vi } from 'vitest'
import { GlassesClient } from '@oculyr/api-client'
import { connectionStorage, LibraryStore } from '../src/library-store.js'
import { document, id, lines, now, owner, row } from '../../../packages/api-client/tests/fixtures.js'

const token = 'oculyr_glasses_v1_' + 'A'.repeat(43)
const device = { id: id(80), ownerId: owner, name: 'Synthetic glasses', createdAt: now,
  lastSeenAt: now, revokedAt: null, state: 'connected' }
const stored = { version: 1, credential: token, deviceId: device.id, ownerId: owner }
const stores: LibraryStore[] = []
const folderRow = (number: number, parentId: string | null = null) => ({
  id: id(number), owner_id: owner, parent_id: parentId, name: `Folder ${number}`, created_at: now, updated_at: now,
})
function libraryPage(folder: ReturnType<typeof folderRow> | null = null,
  parent: ReturnType<typeof folderRow> | null = null, folders: ReturnType<typeof folderRow>[] = [],
  texts = [row()]) {
  return { version: 1, ownerId: owner, folderId: folder?.id ?? null, folder, parent,
    folders: { items: folders, nextCursor: null as string | null },
    texts: { items: texts.map(text => Object.fromEntries(Object.entries(text).filter(([key]) =>
      ['id', 'owner_id', 'folder_id', 'title', 'text_type', 'default_mode', 'description',
        'favourite', 'version', 'updated_at'].includes(key)))), nextCursor: null as string | null } }
}
afterEach(() => { stores.splice(0).forEach(store => store.dispose()); vi.useRealTimers() })
function fixture(remembered: unknown = null) {
  let value = remembered
  const storage = { read: vi.fn(() => value), write: vi.fn((next: unknown) => { value = next }), remove: vi.fn(() => { value = null }) }
  let handler: (path: string, body: Record<string, unknown>) => Response | Promise<Response> = path => {
    if (path.endsWith('/pairings')) return Response.json({ id: id(90), code: 'ABC234XYZ',
      expiresAt: new Date(Date.now() + 600_000).toISOString(), pollAfterMs: 2000 })
    if (path.endsWith('/poll')) return Response.json({ status: 'approved',
      expiresAt: new Date(Date.now() + 598_000).toISOString(), pollAfterMs: 2000 })
    if (path.endsWith('/exchange')) return Response.json({ device, credential: token })
    if (path.endsWith('/device')) return Response.json(device)
    if (path.endsWith('/disconnect')) return Response.json({ ...device, state: 'revoked', revokedAt: now })
    if (path.endsWith('/library')) return Response.json(libraryPage())
    if (path.includes('/texts/')) return Response.json({ script: row(), cues: lines() })
    return Response.json({ status: 'cancelled' })
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(new URL(String(input)).pathname, JSON.parse(String(init?.body))))
  const prepare = vi.fn(async () => {})
  const store = new LibraryStore(new GlassesClient({ projectUrl: 'https://project.example.invalid',
    publishableKey: 'sb_publishable_' + 'p'.repeat(20), fetch }), storage, prepare)
  stores.push(store)
  return { store, storage, fetch, prepare, set: (next: typeof handler) => { handler = next }, value: () => value }
}
async function restored() {
  const f = fixture(stored); f.store.start()
  await vi.waitFor(() => expect(f.store.getSnapshot().texts.length).toBe(1))
  return f
}
describe('Live account library state', () => {
  it('does not create a pairing automatically and keeps only authority in remembered storage', async () => {
    vi.useFakeTimers()
    const f = fixture(); f.store.start()
    expect(f.fetch).not.toHaveBeenCalled()
    await f.store.connect()
    expect(f.store.getSnapshot().ticket?.code).toBe('ABC234XYZ')
    await vi.advanceTimersByTimeAsync(2000)
    expect(f.store.getSnapshot().phase).toBe('connected')
    expect(f.storage.write).toHaveBeenCalledOnce()
    expect(f.value()).toEqual(stored)
    expect(JSON.stringify(f.value())).not.toContain('Draft')
    expect(f.store.getSnapshot().texts[0]?.title).toBe('Draft')
  })
  it('validates remembered identity before library reads and clears known revoked credentials', async () => {
    const f = await restored()
    expect(String(f.fetch.mock.calls[0]?.[0])).toContain('/glasses/device')
    expect(f.storage.write).not.toHaveBeenCalled()
    f.set(() => Response.json({}, { status: 401 }))
    await f.store.browse(null)
    expect(f.value()).toBeNull()
    expect(f.store.getSnapshot()).toMatchObject({ phase: 'disconnected', device: null, folders: [], texts: [], script: null })
  })
  it('restores after transient failure only through an explicit retry', async () => {
    const f = fixture(stored); f.set(() => Response.json({}, { status: 503 }))
    f.store.start()
    await vi.waitFor(() => expect(f.store.getSnapshot().phase).toBe('error'))
    expect(f.value()).toEqual(stored)
    expect(f.fetch).toHaveBeenCalledOnce()
    f.set(path => path.endsWith('/device') ? Response.json(device) : Response.json(libraryPage(null, null, [], [])))
    await f.store.restore()
    expect(f.store.getSnapshot().phase).toBe('connected')
  })
  it('retains an immutable complete text only in memory, and ending it retains connection', async () => {
    const f = await restored()
    expect(await f.store.open(document().id)).toBe(true)
    expect(f.store.getSnapshot().script).toEqual(document())
    expect(f.prepare).toHaveBeenCalledOnce()
    f.store.clearScript()
    expect(f.store.getSnapshot().script).toBeNull()
    expect(f.store.getSnapshot().phase).toBe('connected')
    f.store.dispose(); f.store.start()
    await vi.waitFor(() => expect(f.store.getSnapshot().texts.length).toBe(1))
    expect(f.store.getSnapshot().script).toBeNull()
  })
  it('accepts long saved cues intact without writing content or previews to storage', async () => {
    const f = await restored()
    f.set(() => Response.json({ script: row(), cues: [{ ...lines()[0], text: '😀'.repeat(81) }] }))
    expect(await f.store.open(document().id)).toBe(true)
    expect(f.store.getSnapshot().script?.cues[0]?.text).toBe('😀'.repeat(81))
    expect(f.store.getSnapshot().issue).toBeNull()
    expect(f.prepare).toHaveBeenCalledOnce()
    expect(f.value()).toEqual(stored)
    expect(f.storage.write).not.toHaveBeenCalled()
  })
  it('disconnects locally immediately even if server revocation fails', async () => {
    const f = await restored(); await f.store.open(document().id)
    f.set(() => { throw new Error('Synthetic offline') })
    await f.store.disconnect()
    expect(f.value()).toBeNull()
    expect(f.store.getSnapshot()).toMatchObject({ phase: 'disconnected', script: null, texts: [], device: null })
    expect(f.store.getSnapshot().issue).toContain('could not be confirmed')
  })
  it('does not restore malformed storage or resurrect credentials after failed removal', async () => {
    const f = fixture({ ...stored, credential: 'wrong-purpose' })
    f.storage.remove.mockImplementation(() => { throw new Error('Denied') })
    f.store.start()
    expect(f.store.getSnapshot().storageIssue).toContain('could not forget')
    f.store.dispose(); f.store.start()
    expect(f.storage.read).toHaveBeenCalledOnce()
    expect(f.fetch).not.toHaveBeenCalled()
    const g = fixture(); g.storage.read.mockImplementation(() => { throw new Error('Denied') })
    g.store.start(); expect(g.store.getSnapshot().storageIssue).toContain('could not be read')
  })
  it('labels a failed remember write as connected only for the open app', async () => {
    vi.useFakeTimers()
    const f = fixture(); f.storage.write.mockImplementation(() => { throw new Error('Quota') })
    f.store.start(); await f.store.connect(); await vi.advanceTimersByTimeAsync(2000)
    expect(f.store.getSnapshot().phase).toBe('connected')
    expect(f.store.getSnapshot().storageIssue).toContain('open app only')
  })
  it('does not replay an uncertain exchange, and pauses pending reads while hidden', async () => {
    vi.useFakeTimers()
    const f = fixture()
    f.set(path => {
      if (path.endsWith('/pairings')) return Response.json({ id: id(90), code: 'ABC234XYZ',
        expiresAt: new Date(Date.now() + 600_000).toISOString(), pollAfterMs: 2000 })
      if (path.endsWith('/poll')) return Response.json({ status: 'approved',
        expiresAt: new Date(Date.now() + 596_000).toISOString(), pollAfterMs: 2000 })
      throw new Error('Synthetic lost exchange')
    })
    f.store.start(); await f.store.connect(); f.store.setVisible(false)
    await vi.advanceTimersByTimeAsync(2000); expect(f.fetch).toHaveBeenCalledOnce()
    f.store.setVisible(true); await vi.advanceTimersByTimeAsync(2000)
    expect(f.store.getSnapshot().phase).toBe('disconnected')
    const attempts = f.fetch.mock.calls.length
    await vi.advanceTimersByTimeAsync(20_000); expect(f.fetch).toHaveBeenCalledTimes(attempts)
    expect(f.storage.write).not.toHaveBeenCalled()
  })
  it('cancels a pending server request and rejects late library content after disconnection', async () => {
    const f = fixture(); f.store.start(); await f.store.connect(); await f.store.cancelPairing()
    expect(String(f.fetch.mock.calls.at(-1)?.[0])).toContain('/cancel')
    const g = await restored()
    let release: (response: Response) => void = () => {}
    g.set(() => new Promise(resolve => { release = resolve }))
    const opening = g.store.open(document().id)
    await vi.waitFor(() => expect(g.fetch.mock.calls.length).toBe(3))
    g.store.dispose()
    release(Response.json({ script: row(), cues: lines() }))
    await expect(opening).resolves.toBe(false)
    expect(g.store.getSnapshot().script).toBeNull()
  })
  it('browses seven immediate levels with authoritative current and parent context', async () => {
    const f = await restored()
    const folders = Array.from({ length: 7 }, (_, index) => folderRow(100 + index, index ? id(99 + index) : null))
    f.set((_path, body) => {
      const index = folders.findIndex(folder => folder.id === body.folderId)
      return Response.json(libraryPage(folders[index]!, index > 0 ? folders[index - 1]! : null,
        folders[index + 1] ? [folders[index + 1]!] : [], []))
    })
    for (let index = 0; index < folders.length; index++) {
      await f.store.browse(folders[index]!.id)
      expect(f.store.getSnapshot()).toMatchObject({ folderId: folders[index]!.id, locationState: 'ready',
        currentFolder: { id: folders[index]!.id, parentId: index ? folders[index - 1]!.id : null } })
      expect(f.store.getSnapshot().folders.map(item => item.id)).toEqual(folders[index + 1] ? [folders[index + 1]!.id] : [])
      expect(f.store.getSnapshot().texts).toEqual([])
    }
    const calls = f.fetch.mock.calls.length
    f.store.visit(folders[3]!.id)
    expect(f.store.getSnapshot().folderId).toBe(folders[3]!.id)
    expect(f.fetch).toHaveBeenCalledTimes(calls)
    expect(f.value()).toEqual(stored)
    await f.store.disconnect()
    expect(f.store.location(folders[3]!.id)).toBeUndefined()
  })
  it('paginates both collections independently at a nested location and restores accumulated rows', async () => {
    const f = await restored()
    const folder = folderRow(100)
    const child = folderRow(101, folder.id), child2 = folderRow(102, folder.id)
    const first = { ...row(), folder_id: folder.id }
    const second = { ...first, id: id(11) }
    f.set((_path, body) => {
      const result = libraryPage(folder, null, [body.foldersCursor ? child2 : child],
        [body.textsCursor ? second : first])
      result.folders.nextCursor = body.foldersCursor ? null : child.id
      result.texts.nextCursor = body.textsCursor ? null : first.id
      return Response.json(result)
    })
    await f.store.browse(folder.id)
    await f.store.browse(folder.id, 'folders')
    expect(f.store.getSnapshot().folders.map(item => item.id)).toEqual([child.id, child2.id])
    expect(f.store.getSnapshot().textsCursor).toBe(first.id)
    await f.store.browse(folder.id, 'texts')
    expect(f.store.getSnapshot().texts.map(item => item.id)).toEqual([first.id, second.id])
    expect(f.store.getSnapshot().foldersCursor).toBeNull()
    f.store.visit(null); f.store.visit(folder.id)
    expect(f.store.getSnapshot().folders).toHaveLength(2)
    expect(f.store.getSnapshot().texts).toHaveLength(2)
    const calls = f.fetch.mock.calls.length
    await f.store.browse(folder.id, 'folders')
    expect(f.fetch).toHaveBeenCalledTimes(calls)
  })
  it('clears removed locations without disconnecting or silently substituting root data', async () => {
    const f = await restored()
    const parent = folderRow(100), child = folderRow(101, parent.id)
    f.set(() => Response.json(libraryPage(parent, null, [child], [])))
    await f.store.browse(parent.id)
    f.set(() => Response.json({}, { status: 404 }))
    await f.store.browse(child.id)
    expect(f.store.getSnapshot()).toMatchObject({ phase: 'connected', folderId: child.id, folders: [], texts: [],
      locationState: 'unavailable', parentFolder: { id: parent.id } })
    expect(f.store.location(child.id)).toBeUndefined()
    const calls = f.fetch.mock.calls.length
    f.store.visit(child.id)
    expect(f.fetch).toHaveBeenCalledTimes(calls)
    f.store.visit(parent.id)
    expect(f.store.getSnapshot().folderId).toBe(parent.id)
    expect(f.store.getSnapshot().issue).toBeNull()
  })
  it('ignores delayed superseded location reads and retains the explicitly selected location', async () => {
    const f = await restored()
    let release!: (response: Response) => void
    f.set(() => new Promise(resolve => { release = resolve }))
    const pending = f.store.browse(id(100))
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    f.store.visit(null)
    release(Response.json(libraryPage(folderRow(100), null, [], [])))
    await pending
    expect(f.store.getSnapshot()).toMatchObject({ folderId: null, busy: false, issue: null })
    expect(f.store.location(id(100))).toBeUndefined()
  })
  it('keeps failed reads explicit and revalidates reparented context on refresh', async () => {
    const f = await restored()
    const moving = folderRow(100)
    f.set(() => Response.json(libraryPage(moving, null, [], [])))
    await f.store.browse(moving.id)
    f.set(() => { throw new Error('Offline') })
    await f.store.browse(moving.id)
    expect(f.store.getSnapshot()).toMatchObject({ phase: 'connected', folderId: moving.id, busy: false })
    expect(f.store.getSnapshot().issue).not.toBeNull()
    const parent = folderRow(101)
    f.set(() => Response.json(libraryPage({ ...moving, parent_id: parent.id }, parent, [], [])))
    await f.store.browse(moving.id)
    expect(f.store.getSnapshot()).toMatchObject({ parentFolder: { id: parent.id }, issue: null })
  })
  it('uses exactly one small project-specific storage key and never touches unrelated data', () => {
    const values = new Map([['unrelated', 'private old writing']])
    const storage = { getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => values.set(key, value)), removeItem: vi.fn((key: string) => values.delete(key)) } as unknown as Storage
    const port = connectionStorage('https://project.example.invalid', () => storage)
    expect(port.read()).toBeNull(); port.write(stored); expect(port.read()).toEqual(stored); port.remove()
    expect(values.get('unrelated')).toBe('private old writing')
    values.set('oculyr.live.glasses.v1:https://project.example.invalid', 'x'.repeat(1025))
    expect(() => port.read()).toThrow()
  })
})
