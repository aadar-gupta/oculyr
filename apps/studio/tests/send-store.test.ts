import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConnectError, UserRepository } from '@oculyr/api-client'
import type { HandoffAccountClient } from '@oculyr/api-client'
import { parseScript } from '@oculyr/shared-types'
import type { HandoffCandidate, HandoffReceipt, Script } from '@oculyr/shared-types'
import { document, id, MemoryTransport, owner } from '../../../packages/api-client/tests/fixtures.js'
import { CloudStore } from '../src/cloud-store.js'
import { editText } from '../src/model.js'
import { SendStore } from '../src/send-store.js'
import type { SendSource } from '../src/send-store.js'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
class Source implements SendSource {
  owner = owner
  blocked = false
  scripts = [document(), parseScript({ ...document(), id: id(11), title: 'Other draft' })]
  readonly listeners = new Set<() => void>()
  readonly saved = new Map(this.scripts.map(script => [script.id, script]))
  readonly statuses = new Map<string, ReturnType<SendSource['textStatus']>>()
  getSnapshot = () => ({ workspace: { scripts: this.scripts }, blocked: this.blocked })
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  emit() { for (const listener of this.listeners) listener() }
  textStatus = (key: string) => this.statuses.get(key) ?? 'saved'
  savedScript = (key: string) => this.textStatus(key) === 'saved' ? this.saved.get(key) ?? null : null
  edit(patch: Partial<Script>, key = id(10)) {
    this.scripts = this.scripts.map(script => script.id === key ? parseScript({ ...script, ...patch, version: script.version + 1 }) : script)
    this.statuses.set(key, 'dirty'); this.emit()
  }
  acknowledge(key = id(10), version = (this.saved.get(key)?.version ?? 0) + 1) {
    const script = parseScript({ ...this.scripts.find(script => script.id === key)!, version })
    this.scripts = this.scripts.map(current => current.id === key ? script : current)
    this.saved.set(key, script); this.statuses.set(key, 'saved'); this.emit()
  }
  saveText = vi.fn(async (key: string) => { if (this.textStatus(key) !== 'saved') this.acknowledge(key) })
}
const stores: SendStore[] = []
afterEach(() => { for (const store of stores.splice(0)) store.dispose(); vi.useRealTimers() })
function fixture(start = true) {
  let now = Date.parse('2026-12-09T00:00:00Z')
  const source = new Source()
  const target = { id: id(60), expiresAt: new Date(now + 600_000).toISOString() }
  const client = {
    lookup: vi.fn<HandoffAccountClient['lookup']>(async () => ({ ...target })),
    attach: vi.fn<HandoffAccountClient['attach']>(async (...args) => ({ ...args[0], scriptId: args[2], version: args[3] })),
    status: vi.fn<HandoffAccountClient['status']>(async requestId => ({ ...target, id: requestId, state: 'ready' })),
    cancel: vi.fn<HandoffAccountClient['cancel']>(async () => {}),
    close: vi.fn(),
  }
  const factory = vi.fn(() => client)
  const unauthorized = vi.fn()
  const store = new SendStore(factory, source, unauthorized, () => now); stores.push(store)
  if (start) store.start()
  const send = () => store.send(id(10), '2bc def gh3')
  return { source, client, target, store, send, factory, unauthorized, clock: (value: number) => { now = value }, now: () => now }
}

describe('text-scoped Save and send controller', () => {
  it('is effect-owned, restartable and inert before start or after disposal', async () => {
    const m = fixture(false)
    expect(m.factory).not.toHaveBeenCalled()
    expect(await m.send()).toBe(false)
    const initial = m.store.getSnapshot()
    expect(m.store.getSnapshot()).toBe(initial)
    m.store.start(); m.store.start()
    expect(m.factory).toHaveBeenCalledTimes(1)
    expect(m.source.listeners.size).toBe(1)
    m.store.dispose()
    expect(m.client.close).toHaveBeenCalledTimes(1)
    expect(m.source.listeners.size).toBe(0)
    expect(await m.send()).toBe(false)
    m.store.start()
    expect(await m.send()).toBe(true)
    expect(m.factory).toHaveBeenCalledTimes(2)
  })
  it('removes only provisional receipts after definite rejection, blocks replay, and accepts a fresh candidate', async () => {
    for (const kind of ['conflict', 'unavailable', 'invalid', 'forbidden', 'expired', 'rate', 'auth'] as const) {
      const m = fixture()
      // Another text's uncertain receipt must survive this text's rejection.
      m.client.attach.mockRejectedValueOnce(new ConnectError('network'))
      expect(await m.store.send(id(11), 'ABC234XYZ')).toBe(false)
      const prior = m.store.getSnapshot().receipts[0]!
      m.target.id = id(61)
      m.client.attach.mockRejectedValueOnce(new ConnectError(kind, 1000))
      expect(await m.send()).toBe(false)
      expect(m.store.getSnapshot().receipts).toEqual([prior])
      if (kind === 'rate') m.clock(m.store.getSnapshot().cooldownUntil)
      expect(await m.send()).toBe(false)
      expect(m.client.attach).toHaveBeenCalledTimes(2)
      expect(m.store.getSnapshot().error).toMatch(/already attempted/)
      m.target.id = id(62)
      expect(await m.send()).toBe(true)
      expect(m.store.getSnapshot().receipts).toEqual([
        { ...m.target, scriptId: id(10), title: 'Draft', version: 1, state: 'ready' }, prior,
      ])
    }
  })
  it('bounds attempted IDs even when every attachment receives a definite rejection', async () => {
    const m = fixture()
    m.client.attach.mockRejectedValue(new ConnectError('unavailable'))
    for (let index = 0; index < 1000; index++) {
      m.target.id = id(2000 + index)
      expect(await m.send()).toBe(false)
    }
    expect(m.store.getSnapshot().receipts).toEqual([])
    expect(m.client.attach).toHaveBeenCalledTimes(1000)
    m.target.id = id(9999)
    expect(await m.send()).toBe(false)
    expect(m.client.lookup).toHaveBeenCalledTimes(1000)
    expect(m.source.saveText).toHaveBeenCalledTimes(1000)
    expect(m.store.getSnapshot().error).toMatch(/attempt limit/)
  })
  it('saves only the selected dirty draft and sends its actual acknowledged server version', async () => {
    const m = fixture(); m.source.edit({ title: 'Captured writing' }); m.source.edit({ title: 'Unrelated pending' }, id(11))
    m.source.saveText.mockImplementationOnce(async key => { m.source.acknowledge(key, 17) })
    const phases: unknown[] = []
    const stop = m.store.subscribe(() => phases.push(m.store.getSnapshot().busy))
    expect(await m.send()).toBe(true)
    expect(m.source.saveText).toHaveBeenCalledExactlyOnceWith(id(10))
    expect(m.source.textStatus(id(11))).toBe('dirty')
    expect(m.client.lookup.mock.calls[0]![0]).toBe('2BCDEFGH3')
    expect(m.client.attach).toHaveBeenCalledWith(m.target, '2BCDEFGH3', id(10), 17, expect.any(AbortSignal))
    expect(m.store.getSnapshot().savedVersion).toBe(17)
    expect(m.store.getSnapshot().receipts).toEqual([{ ...m.target, scriptId: id(10), title: 'Captured writing', version: 17, state: 'ready' }])
    expect(phases).toEqual(expect.arrayContaining(['save', 'lookup', 'send', null]))
    expect(JSON.stringify(m.store.getSnapshot())).not.toContain('2BCDEFGH3')
    expect(m.store.getSnapshot()).not.toHaveProperty('script')
    stop()
  })
  it('rejects old codes, malformed grouping, foreign/missing text and blocked sources before saving', async () => {
    for (const code of ['ABCDEF23', 'ABCDEFGHI', '234567892', 'ABC 234-XYZ', 'ＡBC234XYZ', 'ABC234XYZ\n']) {
      const m = fixture()
      expect(await m.store.send(id(10), code)).toBe(false)
      expect(m.source.saveText).not.toHaveBeenCalled()
    }
    for (const mode of ['missing', 'foreign', 'blocked']) {
      const m = fixture()
      if (mode === 'foreign') m.source.owner = id(99)
      if (mode === 'blocked') m.source.blocked = true
      expect(await m.store.send(mode === 'missing' ? id(999) : id(10), 'ABC234XYZ')).toBe(false)
      expect(m.client.lookup).not.toHaveBeenCalled()
    }
  })
  it('waits an older in-flight save, then explicitly saves the unchanged captured draft only once', async () => {
    const m = fixture(); m.source.edit({ title: 'Newest draft' })
    const gate = deferred<void>(); m.source.statuses.set(id(10), 'saving')
    m.source.saveText.mockImplementationOnce(async () => {
      await gate.promise
      m.source.saved.set(id(10), parseScript({ ...document(), title: 'Older in-flight text', version: 2 }))
      m.source.statuses.set(id(10), 'dirty'); m.source.emit()
    })
    const sending = m.send()
    expect(m.client.lookup).not.toHaveBeenCalled()
    gate.resolve()
    expect(await sending).toBe(true)
    expect(m.source.saveText).toHaveBeenCalledTimes(2)
    expect(m.client.attach.mock.calls[0]![3]).toBe(3)
  })
  it('waits event-driven if saveText returns before the older operation settles', async () => {
    const m = fixture(); m.source.edit({ title: 'Captured' }); m.source.statuses.set(id(10), 'saving')
    m.source.saveText.mockResolvedValueOnce()
    const sending = m.send()
    await vi.waitFor(() => expect(m.source.listeners.size).toBe(2))
    expect(m.client.lookup).not.toHaveBeenCalled()
    m.source.statuses.set(id(10), 'dirty'); m.source.emit()
    expect(await sending).toBe(true)
    expect(m.source.listeners.size).toBe(1)
    expect(m.source.saveText).toHaveBeenCalledTimes(2)
  })
  it('never treats a caught save failure, conflict or missing/mismatched acknowledgement as saved', async () => {
    for (const mode of ['error', 'dirty', 'missing', 'content', 'owner', 'version']) {
      const m = fixture(); m.source.edit({ title: 'Captured' })
      m.source.saveText.mockImplementationOnce(async () => {
        m.source.statuses.set(id(10), mode === 'error' ? 'error' : mode === 'dirty' ? 'dirty' : 'saved')
        if (mode === 'missing') m.source.saved.delete(id(10))
        else if (mode === 'content') m.source.saved.set(id(10), document())
        else if (mode === 'owner') m.source.saved.set(id(10), parseScript({ ...m.source.scripts[0], ownerId: id(99) }))
        else if (mode === 'version') m.source.saved.set(id(10), parseScript({ ...m.source.scripts[0], version: 0 }))
        m.source.emit()
      })
      expect(await m.send()).toBe(false)
      expect(m.source.saveText).toHaveBeenCalledTimes(1)
      expect(m.client.lookup).not.toHaveBeenCalled()
      expect(m.store.getSnapshot().savedVersion).toBeNull()
      expect(m.store.getSnapshot().error).toBeTruthy()
    }
  })
  it('saves long writing but guards sending by Unicode code points, including whitespace', async () => {
    for (const length of [80, 81]) {
      const m = fixture()
      m.source.edit({ cues: [{ id: id(100), position: 0, text: '😀'.repeat(length - 1) + ' ' }] })
      expect(await m.send()).toBe(length === 80)
      expect(m.source.textStatus(id(10))).toBe('saved')
      expect(m.store.getSnapshot().savedVersion).toBe(2)
      expect(m.client.lookup).toHaveBeenCalledTimes(length === 80 ? 1 : 0)
      if (length === 81) expect(m.store.getSnapshot().error).toMatch(/Text saved.*80/)
    }
  })
  it('detects intervening save-time edits even if reverted before the save resolves', async () => {
    const m = fixture(); m.source.edit({ title: 'Captured' })
    const gate = deferred<void>()
    m.source.saveText.mockImplementationOnce(async () => { await gate.promise; m.source.acknowledge() })
    const sending = m.send()
    m.source.edit({ title: 'Intervening edit' }); m.source.edit({ title: 'Captured' })
    gate.resolve()
    expect(await sending).toBe(false)
    expect(m.client.attach).not.toHaveBeenCalled()
    expect(m.store.getSnapshot().error).toMatch(/changed/)
  })
  it('detects lookup-time edits/reverts and never chases them with another save', async () => {
    const m = fixture(); const gate = deferred<HandoffCandidate>()
    m.client.lookup.mockReturnValueOnce(gate.promise)
    const sending = m.send()
    await vi.waitFor(() => expect(m.client.lookup).toHaveBeenCalledTimes(1))
    m.source.edit({ description: 'Changed' }); m.source.edit({ description: '' })
    gate.resolve(m.target)
    expect(await sending).toBe(false)
    expect(m.source.saveText).toHaveBeenCalledTimes(1)
    expect(m.client.attach).not.toHaveBeenCalled()
  })
  it('allows unrelated edits and metadata-only acknowledgements without adopting a later saved version', async () => {
    const m = fixture(); const gate = deferred<HandoffCandidate>()
    m.client.lookup.mockReturnValueOnce(gate.promise)
    const sending = m.send()
    await vi.waitFor(() => expect(m.client.lookup).toHaveBeenCalledTimes(1))
    m.source.edit({ title: 'Other changed' }, id(11))
    m.source.scripts[0] = parseScript({ ...m.source.scripts[0], version: 5, updatedAt: '2026-12-09T00:00:01Z' })
    m.source.emit()
    gate.resolve(m.target)
    expect(await sending).toBe(true)
    expect(m.client.attach.mock.calls[0]![3]).toBe(1)
    const second = fixture(); const later = deferred<HandoffCandidate>()
    second.client.lookup.mockReturnValueOnce(later.promise)
    const stale = second.send()
    await vi.waitFor(() => expect(second.client.lookup).toHaveBeenCalledTimes(1))
    second.source.acknowledge(id(10), 2)
    later.resolve(second.target)
    expect(await stale).toBe(false)
    expect(second.client.attach).not.toHaveBeenCalled()
  })
  it('serializes double activation and rejects source reentrancy before saving or attaching', async () => {
    const m = fixture(); const gate = deferred<HandoffReceipt>()
    m.client.attach.mockReturnValueOnce(gate.promise)
    const first = m.send()
    expect(await m.send()).toBe(false)
    await vi.waitFor(() => expect(m.client.attach).toHaveBeenCalledTimes(1))
    expect(await m.send()).toBe(false)
    gate.resolve({ ...m.target, scriptId: id(10), version: 1 })
    expect(await first).toBe(true)
    const reentrant = fixture()
    let activated = false
    reentrant.store.subscribe(() => {
      if (activated || reentrant.store.getSnapshot().busy !== 'save') return
      activated = true
      void reentrant.send()
      reentrant.source.edit({ title: 'Temporary' }); reentrant.source.edit({ title: 'Draft' })
    })
    expect(await reentrant.send()).toBe(false)
    expect(reentrant.source.saveText).not.toHaveBeenCalled()
    const atAttach = fixture()
    atAttach.store.subscribe(() => {
      if (atAttach.store.getSnapshot().busy === 'send' && !atAttach.client.attach.mock.calls.length) atAttach.source.edit({ title: 'Too late' })
    })
    expect(await atAttach.send()).toBe(false)
    expect(atAttach.client.attach).not.toHaveBeenCalled()
  })
  it('rechecks expiry after lookup and immediately before attach', async () => {
    for (const atPublish of [false, true]) {
      const m = fixture()
      if (atPublish) m.store.subscribe(() => {
        if (m.store.getSnapshot().busy === 'send') m.clock(Date.parse(m.target.expiresAt))
      })
      else m.target.expiresAt = new Date(m.now() - 1).toISOString()
      expect(await m.send()).toBe(false)
      expect(m.client.attach).not.toHaveBeenCalled()
    }
  })
  it('dismisses pre-attach work, keeps busy observable, and ignores late lookup', async () => {
    const m = fixture(); const gate = deferred<HandoffCandidate>()
    m.client.lookup.mockReturnValueOnce(gate.promise)
    const sending = m.send()
    await vi.waitFor(() => expect(m.client.lookup).toHaveBeenCalledTimes(1))
    m.store.dismiss()
    expect(m.client.lookup.mock.calls[0]![1]!.aborted).toBe(true)
    expect(m.store.getSnapshot().busy).toBe('lookup')
    gate.resolve(m.target)
    expect(await sending).toBe(false)
    expect(m.client.attach).not.toHaveBeenCalled()
    expect(m.store.getSnapshot()).toMatchObject({ busy: null, error: null, savedVersion: null })
  })
  it('interrupts lookup on tab hide while keeping the saved version and interruption visible', async () => {
    const m = fixture(); const gate = deferred<HandoffCandidate>()
    m.client.lookup.mockReturnValueOnce(gate.promise)
    const sending = m.send()
    await vi.waitFor(() => expect(m.client.lookup).toHaveBeenCalledTimes(1))
    m.store.interruptBeforeAttach()
    expect(m.client.lookup.mock.calls[0]![1]!.aborted).toBe(true)
    gate.resolve(m.target)
    expect(await sending).toBe(false)
    expect(m.client.attach).not.toHaveBeenCalled()
    expect(m.store.getSnapshot()).toMatchObject({ busy: null, error: expect.stringContaining('interrupted'), savedVersion: 1 })
  })
  it('retains a safe late attach receipt after dismissal without reviving presentation', async () => {
    for (const succeeds of [true, false]) {
      const m = fixture(); const gate = deferred<HandoffReceipt>()
      m.client.attach.mockReturnValueOnce(gate.promise)
      const sending = m.send()
      await vi.waitFor(() => expect(m.client.attach).toHaveBeenCalledTimes(1))
      m.store.dismiss()
      expect(m.store.getSnapshot().busy).toBe('send')
      expect(m.client.attach.mock.calls[0]![4]!.aborted).toBe(false)
      if (succeeds) gate.resolve({ ...m.target, scriptId: id(10), version: 1 })
      else gate.reject(new ConnectError('network'))
      expect(await sending).toBe(false)
      expect(m.store.getSnapshot()).toMatchObject({ busy: null, error: null, savedVersion: null })
      expect(m.store.getSnapshot().receipts[0]?.state).toBe(succeeds ? 'ready' : 'unknown')
    }
  })
  it('cannot restore old receipts or auth errors after disposal and Strict Mode restart', async () => {
    for (const authFailure of [false, true]) {
      const m = fixture(); const gate = deferred<HandoffReceipt>()
      m.client.attach.mockReturnValueOnce(gate.promise)
      const sending = m.send()
      await vi.waitFor(() => expect(m.client.attach).toHaveBeenCalledTimes(1))
      m.store.dispose(); m.store.start()
      if (authFailure) gate.reject(new ConnectError('auth'))
      else gate.resolve({ ...m.target, scriptId: id(10), version: 1 })
      expect(await sending).toBe(false)
      expect(m.store.getSnapshot().receipts).toEqual([])
      expect(m.unauthorized).not.toHaveBeenCalled()
    }
  })
  it('never retries an attempted candidate after unknown, interrupted or protocol results', async () => {
    for (const kind of ['network', 'cancelled', 'protocol'] as const) {
      const m = fixture(); m.client.attach.mockRejectedValueOnce(new ConnectError(kind))
      expect(await m.send()).toBe(false)
      expect(m.store.getSnapshot().receipts[0]?.state).toBe('unknown')
      m.store.dismiss()
      expect(await m.send()).toBe(false)
      expect(m.client.attach).toHaveBeenCalledTimes(1)
      expect(m.store.getSnapshot().error).toMatch(/current delivery/)
    }
  })
  it('does not rebind a receipt to different request, script, version or expiry metadata', async () => {
    for (const patch of [{ id: id(99) }, { scriptId: id(99) }, { version: 9 }, { expiresAt: '2027-01-01T00:00:00Z' }]) {
      const m = fixture()
      m.client.attach.mockResolvedValueOnce({ ...m.target, scriptId: id(10), version: 1, ...patch })
      expect(await m.send()).toBe(false)
      expect(m.store.getSnapshot().receipts).toEqual([{ ...m.target, scriptId: id(10), title: 'Draft', version: 1, state: 'unknown' }])
    }
    for (const patch of [{ id: id(99) }, { expiresAt: '2027-01-01T00:00:00Z' }]) {
      const m = fixture(); await m.send()
      m.client.status.mockResolvedValueOnce({ ...m.target, state: 'consumed', ...patch })
      expect(await m.store.manage(m.target.id, 'status')).toBe(false)
      expect(m.store.getSnapshot().receipts[0]?.state).toBe('ready')
    }
  })
  it('reconciles a cancellation conflict through one safe status read, not another write', async () => {
    for (const state of ['consumed', 'expired', 'cancelled'] as const) {
      const m = fixture(); await m.send()
      m.client.cancel.mockRejectedValueOnce(new ConnectError('conflict'))
      m.client.status.mockResolvedValueOnce({ ...m.target, state })
      expect(await m.store.manage(m.target.id, 'cancel')).toBe(true)
      expect(m.store.getSnapshot().receipts).toEqual([])
      expect(m.store.getSnapshot().notice).toBeTruthy()
      expect(m.client.cancel).toHaveBeenCalledTimes(1)
      expect(m.client.status).toHaveBeenCalledTimes(1)
    }
  })
  it('reports definite cancellation and keeps unknown cancellation/status outcomes reconcilable', async () => {
    const cancelled = fixture(); await cancelled.send()
    expect(await cancelled.store.manage(cancelled.target.id, 'cancel')).toBe(true)
    expect(cancelled.store.getSnapshot().receipts).toEqual([])
    expect(cancelled.store.getSnapshot().notice).toBe('Delivery cancelled.')
    expect(cancelled.client.status).not.toHaveBeenCalled()
    expect(await cancelled.store.manage(cancelled.target.id, 'cancel')).toBe(false)
    const unknown = fixture(); await unknown.send()
    unknown.client.cancel.mockRejectedValueOnce(new ConnectError('network'))
    expect(await unknown.store.manage(unknown.target.id, 'cancel')).toBe(false)
    expect(unknown.store.getSnapshot().receipts[0]?.state).toBe('unknown')
    expect(unknown.client.status).not.toHaveBeenCalled()
    unknown.client.status.mockRejectedValueOnce(new ConnectError('unavailable'))
    expect(await unknown.store.manage(unknown.target.id, 'status')).toBe(true)
    expect(unknown.store.getSnapshot().receipts).toEqual([])
    expect(unknown.store.getSnapshot().notice).toMatch(/no longer pending.*not confirmed/)
    expect(await unknown.store.manage(id(999), 'status')).toBe(false)
  })
  it('works with real CloudStore dirty-save acknowledgement rather than an optimistic draft version', async () => {
    const m = fixture(); const repository = new UserRepository(new MemoryTransport(), owner)
    const source = new CloudStore(repository)
    source.reload()
    await vi.waitFor(() => expect(source.getSnapshot().blocked).toBe(false))
    const sender = new SendStore(m.factory, source, m.unauthorized, m.now); stores.push(sender); sender.start()
    try {
      source.mutate(state => editText(state, id(10), () => ({ title: 'Dirty acknowledged text' })))
      expect(await sender.send(id(10), 'ABC234XYZ')).toBe(true)
      expect(source.textStatus(id(10))).toBe('saved')
      expect(m.client.attach.mock.calls[0]![3]).toBe(2)
      expect(sender.getSnapshot().receipts[0]?.title).toBe('Dirty acknowledged text')
    } finally { source.dispose() }
  })
  it('waits the real CloudStore older save, then explicitly saves its unchanged selected newer draft', async () => {
    const m = fixture(); const repository = new UserRepository(new MemoryTransport(), owner)
    const source = new CloudStore(repository)
    source.reload()
    await vi.waitFor(() => expect(source.getSnapshot().blocked).toBe(false))
    const gate = deferred<void>()
    const save = repository.saveScript.bind(repository)
    const write = vi.spyOn(repository, 'saveScript').mockImplementationOnce(async (...args) => { await gate.promise; return save(...args) })
    const sender = new SendStore(m.factory, source, m.unauthorized, m.now); stores.push(sender); sender.start()
    try {
      source.mutate(state => editText(state, id(10), () => ({ title: 'Older save' })))
      const older = source.saveText(id(10))
      source.mutate(state => editText(state, id(10), () => ({ title: 'Captured newer draft' })))
      const sending = sender.send(id(10), 'ABC234XYZ')
      gate.resolve(); await older
      expect(await sending).toBe(true)
      expect(write).toHaveBeenCalledTimes(2)
      expect(m.client.attach.mock.calls[0]![3]).toBe(3)
      expect(sender.getSnapshot().receipts[0]?.title).toBe('Captured newer draft')
    } finally { source.dispose() }
  })
  it('honors finite bounded cooldowns across dismissal and never polls in the background', async () => {
    for (const retry of [5000, Number.POSITIVE_INFINITY, 10_000_000]) {
      vi.useFakeTimers()
      const m = fixture(); m.client.lookup.mockRejectedValueOnce(new ConnectError('rate', retry))
      expect(await m.send()).toBe(false)
      const deadline = m.store.getSnapshot().cooldownUntil
      expect(deadline).toBeGreaterThan(m.now())
      expect(deadline - m.now()).toBeLessThanOrEqual(600_000)
      m.store.dismiss(); m.store.expire()
      expect(await m.send()).toBe(false)
      await vi.advanceTimersByTimeAsync(600_000)
      expect(m.client.lookup).toHaveBeenCalledTimes(1)
      expect(m.client.status).not.toHaveBeenCalled()
      m.clock(deadline)
      m.target.id = id(61); m.target.expiresAt = new Date(deadline + 600_000).toISOString()
      expect(await m.send()).toBe(true)
      vi.useRealTimers()
    }
  })
  it('retains late rate feedback across dismissal and handles only current-generation auth rejection', async () => {
    const m = fixture(); const gate = deferred<HandoffReceipt>()
    m.client.attach.mockReturnValueOnce(gate.promise)
    const sending = m.send()
    await vi.waitFor(() => expect(m.client.attach).toHaveBeenCalledTimes(1))
    m.store.dismiss(); gate.reject(new ConnectError('rate', 9000))
    expect(await sending).toBe(false)
    expect(m.store.getSnapshot()).toMatchObject({ error: null, cooldownUntil: m.now() + 9000 })
    expect(m.store.getSnapshot().receipts).toEqual([])
    const auth = fixture()
    auth.client.lookup.mockRejectedValueOnce(new ConnectError('auth'))
    expect(await auth.send()).toBe(false)
    expect(auth.unauthorized).toHaveBeenCalledTimes(1)
  })
  it('aborts an event-driven older-save wait on dismissal without leaving a source subscription', async () => {
    const m = fixture(); m.source.statuses.set(id(10), 'saving'); m.source.saveText.mockResolvedValueOnce()
    const sending = m.send()
    await vi.waitFor(() => expect(m.source.listeners.size).toBe(2))
    m.store.dismiss()
    expect(await sending).toBe(false)
    expect(m.source.listeners.size).toBe(1)
    expect(m.client.lookup).not.toHaveBeenCalled()
  })
  it('does not infer undelivered expiry from time alone, and accepts actual consumed status', async () => {
    const m = fixture(); await m.send()
    m.clock(Date.parse(m.target.expiresAt)); m.store.expire()
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('unknown')
    expect(m.client.status).not.toHaveBeenCalled()
    m.client.status.mockResolvedValueOnce({ ...m.target, state: 'consumed' })
    expect(await m.store.manage(m.target.id, 'status')).toBe(true)
    expect(m.store.getSnapshot().receipts).toEqual([])
    expect(m.store.getSnapshot().notice).toMatch(/Playback is not confirmed/)
  })
  it('bounds receipt admission without evicting any unresolved reconciliation target', async () => {
    const m = fixture()
    for (let index = 0; index < 100; index++) {
      const scriptId = id(3000 + index)
      m.source.scripts.push(parseScript({ ...document(), id: scriptId }))
      m.source.saved.set(scriptId, m.source.scripts.at(-1)!)
      m.target.id = id(1000 + index)
      expect(await m.store.send(scriptId, 'ABC234XYZ')).toBe(true)
    }
    m.target.id = id(9999)
    expect(await m.send()).toBe(false)
    expect(m.store.getSnapshot().receipts).toHaveLength(100)
    expect(m.store.getSnapshot().receipts.some(receipt => receipt.id === id(1000))).toBe(true)
    expect(m.client.attach).toHaveBeenCalledTimes(100)
  })
  it.each(['ready', 'unknown'] as const)('blocks replacements before saving or looking up while %s, but permits a new session after resolution', async state => {
    const m = fixture()
    if (state === 'unknown') m.client.attach.mockRejectedValueOnce(new ConnectError('network'))
    await m.send()
    const receipt = m.store.getSnapshot().receipts[0]!
    m.store.dismiss(); m.target.id = id(61)
    expect(await m.send()).toBe(false)
    expect(m.source.saveText).toHaveBeenCalledTimes(1)
    expect(m.client.lookup).toHaveBeenCalledTimes(1)
    expect(m.store.getSnapshot().receipts).toEqual([receipt])
    m.client.status.mockResolvedValueOnce({ ...receipt, state: 'consumed' })
    expect(await m.store.manage(receipt.id, 'status')).toBe(true)
    expect(await m.send()).toBe(true)
    expect(m.store.getSnapshot().receipts).toHaveLength(1)
    expect(m.store.getSnapshot().receipts[0]?.id).toBe(id(61))
  })
  it('does not replay a resolved attempted ID or revive dismissed terminal notices', async () => {
    const m = fixture(); await m.send()
    const gate = deferred<void>()
    m.client.cancel.mockReturnValueOnce(gate.promise)
    const cancelling = m.store.manage(m.target.id, 'cancel')
    expect(await m.store.manage(m.target.id, 'cancel')).toBe(false)
    m.store.dismiss(); gate.resolve()
    expect(await cancelling).toBe(false)
    expect(m.store.getSnapshot()).toMatchObject({ receipts: [], notice: null })
    expect(await m.send()).toBe(false)
    expect(m.store.getSnapshot().error).toMatch(/already attempted/)
    expect(m.client.attach).toHaveBeenCalledTimes(1)
    expect(m.client.cancel).toHaveBeenCalledTimes(1)
  })
  it.each(['status', 'cancel'] as const)('clears unavailable %s without claiming cancellation or receipt; retains other failures', async action => {
    for (const kind of ['unavailable', 'network', 'protocol', 'auth', 'forbidden', 'rate'] as const) {
      const m = fixture(); await m.send()
      m.client[action].mockRejectedValueOnce(new ConnectError(kind))
      expect(await m.store.manage(m.target.id, action)).toBe(kind === 'unavailable')
      expect(m.store.getSnapshot().receipts).toHaveLength(kind === 'unavailable' ? 0 : 1)
      if (kind === 'unavailable') expect(m.store.getSnapshot().notice).toBe('Delivery is no longer pending. Receipt and playback were not confirmed.')
      else expect(m.store.getSnapshot().notice).toBeNull()
    }
  })
})
