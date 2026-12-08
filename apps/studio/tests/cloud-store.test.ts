import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserRepository } from '@oculyr/api-client'
import { RepositoryError } from '@oculyr/api-client'
import { MemoryTransport, document, id, owner } from '../../../packages/api-client/tests/fixtures.js'
import { CloudStore } from '../src/cloud-store.js'
import { createText, deleteFolder, deleteText, editText, nowIso } from '../src/model.js'

const stores: CloudStore[] = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => { for (const store of stores.splice(0)) store.dispose(); vi.useRealTimers() })
async function fixture() {
  const transport = new MemoryTransport()
  const repository = new UserRepository(transport, owner)
  const expired = vi.fn()
  const store = new CloudStore(repository, expired); stores.push(store)
  store.reload()
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe('saved'))
  return { store, transport, repository, expired }
}
describe('cloud workspace queue', () => {
  it('exposes only acknowledged saved text whose current draft still matches', async () => {
    const { store } = await fixture()
    const saved = store.savedScript(id(10))!
    expect(saved.version).toBe(1)
    expect(store.savedScript(id(999))).toBeNull()
    store.mutate(state => editText(state, id(10), () => ({ title: 'Pending version' })))
    expect(store.savedScript(id(10))).toBeNull()
    await store.flush()
    expect(store.savedScript(id(10))!.version).toBe(2)
    store.dispose()
    expect(store.savedScript(id(10))).toBeNull()
  })
  it('returns the acknowledged version rather than optimistic counters after an edit is reverted', async () => {
    const { store } = await fixture()
    const saved = store.savedScript(id(10))!
    store.mutate(state => editText(state, id(10), () => ({ title: 'Temporary' })))
    store.mutate(state => editText(state, id(10), () => ({ title: saved.title })))
    expect(store.getSnapshot().workspace.scripts[0]!.version).toBeGreaterThan(saved.version)
    expect(store.savedScript(id(10))).toBe(saved)
  })
  it('has stable snapshots and writes nothing until an explicit save', async () => {
    const { store, transport } = await fixture()
    const before = store.getSnapshot()
    expect(store.getSnapshot()).toBe(before)
    const listener = vi.fn(); const stop = store.subscribe(listener)
    store.mutate(state => editText(state, id(10), () => ({ title: 'One' })))
    store.mutate(state => editText(state, id(10), () => ({ title: 'Latest' })))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(transport.rpc).not.toHaveBeenCalled()
    expect(store.getSnapshot().status).toBe('dirty')
    await store.flush()
    expect(transport.rpc).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().workspace.scripts[0]!.title).toBe('Latest')
    expect(store.getSnapshot().workspace.scripts[0]!.version).toBe(2)
    expect(store.hasUnsavedChanges()).toBe(false)
    expect(listener).toHaveBeenCalled(); stop()
  })
  it('keeps edits made during an in-flight save dirty until the next explicit save', async () => {
    const { store, repository } = await fixture()
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })
    const original = repository.saveScript.bind(repository)
    const spy = vi.spyOn(repository,'saveScript').mockImplementationOnce(async (...args) => { await gate; return original(...args) })
    store.mutate(state => editText(state, id(10), () => ({ title: 'First save' })))
    const saving = store.flush()
    store.mutate(state => editText(state, id(10), () => ({ title: 'During request' })))
    release(); await saving
    expect(store.getSnapshot().workspace.scripts[0]!.title).toBe('During request')
    expect(store.hasUnsavedChanges()).toBe(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().status).toBe('dirty')
    await store.flush()
    expect(spy).toHaveBeenCalledTimes(2)
    expect(spy.mock.calls[1]![1]).toBe(2)
    expect(store.hasUnsavedChanges()).toBe(false)
  })
  it('coalesces duplicate save activations and never retries failures in the background', async () => {
    const { store, repository } = await fixture()
    let reject: (error: Error) => void = () => {}
    const spy = vi.spyOn(repository, 'saveScript').mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
    store.mutate(state => editText(state, id(10), () => ({ title: 'Explicit save' })))
    const first = store.flush()
    const second = store.flush()
    expect(spy).toHaveBeenCalledTimes(1)
    reject(new RepositoryError('network', 'Disconnected'))
    await Promise.all([first, second])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().status).toBe('error')
    expect(store.hasUnsavedChanges()).toBe(true)
    await store.flush()
    expect(spy).toHaveBeenCalledTimes(2)
    expect(store.hasUnsavedChanges()).toBe(false)
  })
  it('retains edits on network failure and supports retry without a false success', async () => {
    const { store, transport } = await fixture()
    transport.rpc.mockRejectedValueOnce(new RepositoryError('network','Disconnected'))
    store.mutate(state => editText(state, id(10), () => ({ title: 'Keep me' })))
    await store.flush()
    expect(store.getSnapshot().status).toBe('error')
    expect(store.hasUnsavedChanges()).toBe(true)
    await store.flush()
    expect(store.getSnapshot().status).toBe('saved')
  })
  it('freezes stale writes until reload instead of using a newer server version automatically', async () => {
    const { store, transport } = await fixture()
    transport.tables.scripts![0]!.version = 99
    store.mutate(state => editText(state, id(10), () => ({ title: 'Unsaved conflict' })))
    await store.flush()
    expect(store.getSnapshot().status).toBe('error')
    const count = transport.rpc.mock.calls.length
    store.mutate(state => editText(state, id(10), () => ({ description: 'Still mine' })))
    await vi.advanceTimersByTimeAsync(1000); await store.flush()
    expect(transport.rpc).toHaveBeenCalledTimes(count)
    expect(store.getSnapshot().workspace.scripts[0]!.title).toBe('Unsaved conflict')
    store.reload()
    await vi.waitFor(() => expect(store.getSnapshot().status).toBe('saved'))
    expect(store.getSnapshot().workspace.scripts[0]!.version).toBe(99)
  })
  it('persists folders before dependent scripts and safely deletes both', async () => {
    const { store, transport } = await fixture()
    const now = nowIso()
    store.mutate(state => ({ ...state, folders: [{ id: id(20), ownerId: owner, name: 'Folder', createdAt: now, updatedAt: now }] }))
    store.mutate(state => editText(state, id(10), () => ({ folderId: id(20) })))
    await store.flush()
    expect(transport.write).toHaveBeenCalled()
    expect(store.hasUnsavedChanges()).toBe(false)
    store.mutate(state => deleteFolder(state, id(20)))
    await store.flush()
    store.mutate(state => deleteText(state, id(10)))
    await store.flush()
    expect(store.hasUnsavedChanges()).toBe(false)
    expect(transport.tables.scripts).toHaveLength(0)
  })
  it('creates account-owned writing and rejects invalid cross-account mutations', async () => {
    const { store } = await fixture()
    const before = store.getSnapshot().workspace
    expect(store.mutate(state => ({ ...state, scripts: [createText('Foreign', id(11), undefined, 'different-owner')] }))).toBe(false)
    expect(store.getSnapshot().workspace).toBe(before)
    expect(store.mutate(state => ({ ...state, scripts: [...state.scripts, createText('New',id(11),undefined,owner)] }))).toBe(true)
    await store.flush()
    expect(store.getSnapshot().workspace.scripts[1]!.version).toBe(1)
  })
  it('does not replace failed cloud loads with local samples or a temporary workspace', async () => {
    const transport = new MemoryTransport(); transport.tables.profiles = []
    const store = new CloudStore(new UserRepository(transport,owner)); stores.push(store)
    expect(store.mutate(state => state)).toBe(false)
    store.reload()
    await vi.waitFor(() => expect(store.getSnapshot().status).toBe('error'))
    expect(store.getSnapshot().blocked).toBe(true)
    expect(store.getSnapshot().workspace.scripts).toHaveLength(0)
    expect(store).not.toHaveProperty('useTemporaryWorkspace')
    expect(store.kind).toBe('cloud')
  })
  it('clears private content and ignores an in-flight response after disposal', async () => {
    const { store, repository } = await fixture()
    let release: (value: ReturnType<typeof document>) => void = () => {}
    vi.spyOn(repository,'saveScript').mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    store.mutate(state => editText(state,id(10),() => ({ title: 'Private' })))
    const saving = store.flush()
    store.dispose()
    release(document()); await saving
    expect(store.getSnapshot().workspace.scripts).toHaveLength(0)
    expect(store.getSnapshot().profile).toBeUndefined()
    expect(store.hasUnsavedChanges()).toBe(false)
  })
  it('handles session rejection and persists account profile/preferences separately', async () => {
    const { store, transport, expired } = await fixture()
    await store.updateProfile('Updated writer')
    expect(store.getSnapshot().profile!.displayName).toBe('Updated writer')
    await store.updatePreferences({ ...store.getSnapshot().preferences!, theme: 'light' })
    expect(store.getSnapshot().preferences!.theme).toBe('light')
    transport.rpc.mockRejectedValueOnce(new RepositoryError('auth','Expired'))
    store.mutate(state => editText(state,id(10),() => ({ title: 'Pending' })))
    await store.flush()
    expect(expired).toHaveBeenCalledTimes(1)
  })
})
