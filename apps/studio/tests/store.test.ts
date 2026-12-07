import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createText, editText, emptyWorkspace, WORKSPACE_KEY } from '../src/model.js'
import { StudioStore } from '../src/store.js'

const stores: StudioStore[] = []
function storage(initial: string | null = null) {
  let raw = initial
  return {
    getItem: vi.fn(() => raw),
    setItem: vi.fn((_key: string, value: string) => { raw = value }),
  }
}
function make(port = storage(), lock: (work: () => void) => Promise<void> = async work => work()) {
  const store = new StudioStore({ storage: () => port, seed: emptyWorkspace, lock })
  stores.push(store)
  return { store, port }
}
const add = (store: StudioStore, title = 'Draft', id = 'draft') =>
  store.mutate(state => ({ ...state, scripts: [...state.scripts, createText(title, id)] }))

beforeEach(() => vi.useFakeTimers())
afterEach(() => { for (const store of stores.splice(0)) store.dispose(); vi.useRealTimers() })

describe('Studio local autosave', () => {
  it('removes retired local collections on load without changing text or revision', async () => {
    const workspace = { ...emptyWorkspace(), revision: Number.MAX_SAFE_INTEGER, scripts: [createText('Keep', 'keep')] }
    const { store, port } = make(storage(JSON.stringify({ ...workspace, setlists: [{ id: 'retired' }] })))
    expect(store.getSnapshot().workspace).toEqual(workspace)
    expect(store.hasUnsavedChanges()).toBe(true)
    await vi.advanceTimersByTimeAsync(350)
    expect(JSON.parse(port.getItem()!)).toEqual(workspace)
    expect(store.hasUnsavedChanges()).toBe(false)
    expect(port.setItem).toHaveBeenCalledTimes(1)
    store.reload()
    await vi.advanceTimersByTimeAsync(350)
    expect(port.setItem).toHaveBeenCalledTimes(1)
  })
  it('keeps writing recoverable if legacy cleanup cannot be persisted', async () => {
    const workspace = { ...emptyWorkspace(), scripts: [createText('Keep', 'keep')] }
    const original = JSON.stringify({ ...workspace, setlists: [] })
    const port = storage(original)
    port.setItem.mockImplementationOnce(() => { throw new Error('Quota exceeded') })
    const { store } = make(port)
    await store.flush()
    expect(store.getSnapshot().status).toBe('error')
    expect(store.getSnapshot().workspace).toEqual(workspace)
    expect(store.getSnapshot().blocked).toBe(false)
    expect(store.hasUnsavedChanges()).toBe(true)
    expect(port.getItem()).toBe(original)
    await store.flush()
    expect(JSON.parse(port.getItem()!)).toEqual(workspace)
  })
  it('does not overwrite another tab during legacy cleanup', async () => {
    const workspace = { ...emptyWorkspace(), scripts: [createText('Keep', 'keep')] }
    const port = storage(JSON.stringify({ ...workspace, setlists: [] }))
    const { store } = make(port)
    const external = JSON.stringify({ ...workspace, revision: 1, scripts: [createText('External', 'other')] })
    port.setItem(WORKSPACE_KEY, external)
    await store.flush()
    expect(store.getSnapshot().error).toContain('Another tab')
    expect(store.getSnapshot().workspace).toEqual(workspace)
    expect(port.getItem()).toBe(external)
  })
  it('debounces rapid edits, saves the newest snapshot and supports stable subscriptions', async () => {
    const { store, port } = make()
    const initial = store.getSnapshot()
    expect(store.getSnapshot()).toBe(initial)
    const listener = vi.fn()
    const stop = store.subscribe(listener)
    add(store)
    store.mutate(state => editText(state, 'draft', () => ({ title: 'Latest' })))
    expect(store.getSnapshot().status).toBe('dirty')
    await vi.advanceTimersByTimeAsync(350)
    expect(port.setItem).toHaveBeenCalledTimes(1)
    expect(JSON.parse(port.getItem()!).scripts[0].title).toBe('Latest')
    expect(store.getSnapshot().status).toBe('saved')
    expect(store.hasUnsavedChanges()).toBe(false)
    expect(listener).toHaveBeenCalled()
    stop()
    expect(JSON.parse(port.getItem()!).revision).toBe(2)
  })
  it('takes the latest revision inside a deferred save lock, never the older scheduled revision', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>(resolve => { release = resolve })
    const { store, port } = make(storage(), async work => { await gate; work() })
    add(store)
    const saving = store.flush()
    expect(store.getSnapshot().status).toBe('saving')
    store.mutate(state => editText(state, 'draft', () => ({ title: 'Edited while waiting' })))
    release()
    await saving
    expect(JSON.parse(port.getItem()!).scripts[0].title).toBe('Edited while waiting')
    expect(store.getSnapshot().status).toBe('saved')
  })
  it('preserves unsaved data on quota failure and allows a real retry', async () => {
    const { store, port } = make()
    port.setItem.mockImplementationOnce(() => { throw new Error('Quota exceeded') })
    add(store)
    await store.flush()
    expect(store.getSnapshot().status).toBe('error')
    expect(store.hasUnsavedChanges()).toBe(true)
    expect(store.getSnapshot().workspace.scripts[0]!.title).toBe('Draft')
    await store.flush()
    expect(store.getSnapshot().status).toBe('saved')
  })
  it('refuses to overwrite a workspace changed by another tab', async () => {
    const port = storage()
    const a = make(port).store
    const b = make(port).store
    add(b, 'Unsaved B', 'b')
    add(a, 'Saved A', 'a')
    await a.flush()
    await b.flush()
    expect(b.getSnapshot().error).toContain('Another tab')
    expect(b.getSnapshot().workspace.scripts[0]!.title).toBe('Unsaved B')
    expect(JSON.parse(port.getItem()!).scripts[0].title).toBe('Saved A')
    b.reload()
    expect(b.getSnapshot().workspace.scripts[0]!.title).toBe('Saved A')
  })
  it('does not overwrite corrupt data with samples or temporary edits', async () => {
    const { store, port } = make(storage('not valid JSON'))
    expect(store.getSnapshot().blocked).toBe(true)
    expect(add(store)).toBe(false)
    store.useTemporaryWorkspace()
    expect(add(store)).toBe(true)
    await store.flush()
    expect(store.getSnapshot().status).toBe('temporary')
    expect(port.getItem()).toBe('not valid JSON')
    expect(port.setItem).not.toHaveBeenCalled()
  })
  it('reports denied storage access without inventing a successful workspace load', () => {
    const store = new StudioStore({ storage: () => { throw new Error('Denied') } })
    stores.push(store)
    expect(store.getSnapshot().status).toBe('error')
    expect(store.getSnapshot().blocked).toBe(true)
  })
  it('rejects invalid mutations without changing valid content', () => {
    const { store } = make()
    add(store)
    const before = store.getSnapshot().workspace
    expect(store.mutate(state => editText(state, 'draft', () => ({ title: '' })))).toBe(false)
    expect(store.getSnapshot().workspace).toBe(before)
  })
  it('handles external updates differently for clean and dirty local states', async () => {
    const { store, port } = make()
    const external = { ...emptyWorkspace(), revision: 1, scripts: [createText('External', 'external')] }
    port.setItem(WORKSPACE_KEY, JSON.stringify(external))
    store.receiveStorageChange()
    expect(store.getSnapshot().workspace.scripts[0]!.title).toBe('External')
    add(store, 'Local', 'local')
    store.receiveStorageChange()
    expect(store.getSnapshot().error).toContain('Another tab')
    expect(store.getSnapshot().workspace.scripts).toHaveLength(2)
    await store.flush()
    expect(JSON.parse(port.getItem()!).scripts).toHaveLength(1)
  })
})
