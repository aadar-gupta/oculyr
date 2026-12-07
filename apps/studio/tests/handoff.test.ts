import { describe, expect, it, vi } from 'vitest'
import { ConnectError, handoffQrPayload } from '@oculyr/api-client'
import type { HandoffCandidate, Script } from '@oculyr/shared-types'
import { document, id } from '../../../packages/api-client/tests/fixtures.js'
import { HandoffStore, sessionInput } from '../src/handoff-store.js'

function fixture() {
  let time = Date.now()
  const script = document()
  let saved: Script | null = script
  const listeners = new Set<() => void>()
  const source = { savedScript: (key: string) => saved?.id === key ? saved : null,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } } }
  const candidate = { id: id(60), expiresAt: new Date(time + 600_000).toISOString() }
  const client = {
    lookup: vi.fn(async () => candidate),
    attach: vi.fn(async () => ({ ...candidate, scriptId: script.id, version: script.version })),
    cancel: vi.fn(async () => {}), close: vi.fn(),
  }
  const unauthorized = vi.fn()
  const factory = vi.fn(() => client)
  const store = new HandoffStore(factory, source, unauthorized, () => time)
  store.start()
  return { store, client, source, factory, unauthorized, candidate, script,
    change: (value: Script | null) => { saved = value; for (const listener of listeners) listener() },
    advance: (ms: number) => { time += ms } }
}
function gate<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
describe('Studio saved-text handoff', () => {
  it('restarts effect-owned clients without reviving late private responses', async () => {
    const m = fixture()
    await m.store.lookup(m.script.id, 'ABCDEF23')
    const response = gate<Awaited<ReturnType<typeof m.client.attach>>>()
    m.client.attach.mockReturnValueOnce(response.promise)
    const pending = m.store.send()
    m.store.dispose(); m.store.start()
    await m.store.lookup(m.script.id, 'ABCDEF23')
    response.resolve({ ...m.candidate, scriptId: m.script.id, version: 1 })
    expect(await pending).toBe(false)
    expect(m.factory).toHaveBeenCalledTimes(2)
    expect(m.store.getSnapshot().receipts).toEqual([])
    expect(m.store.getSnapshot().review?.script).toBe(m.script)
    const old = fixture(); const failure = gate<void>()
    old.client.lookup.mockImplementationOnce(async () => { await failure.promise; throw new ConnectError('auth') })
    const rejected = old.store.lookup(old.script.id, 'ABCDEF23')
    old.store.dispose(); old.store.start()
    await old.store.lookup(old.script.id, 'ABCDEF23')
    failure.resolve()
    expect(await rejected).toBe(false)
    expect(old.unauthorized).not.toHaveBeenCalled()
    expect(old.store.getSnapshot().review?.script).toBe(old.script)
  })
  it('parses only session codes and versioned public QR locators', () => {
    const m = fixture()
    expect(sessionInput(' abcd-ef23 ')).toEqual({ id: null, code: 'ABCDEF23' })
    expect(sessionInput(handoffQrPayload({ ...m.candidate, code: 'ABCDEF23' }))).toEqual({ id: m.candidate.id, code: 'ABCDEF23' })
    for (const value of ['https://other.invalid', 'bad', 'IO01ABCD', 'oculyr-session:99:bad:ABCDEF23']) expect(() => sessionInput(value)).toThrow()
  })
  it('requires an acknowledged snapshot, separates lookup from send and tracks only acknowledged outcomes', async () => {
    const m = fixture(); const listener = vi.fn(); const stop = m.store.subscribe(listener)
    m.change(null)
    expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(false)
    expect(m.client.lookup).not.toHaveBeenCalled()
    m.change(m.script)
    expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(true)
    expect(m.client.attach).not.toHaveBeenCalled()
    expect(m.store.getSnapshot().review?.script).toBe(m.script)
    expect(await m.store.send()).toBe(true)
    expect(m.client.attach).toHaveBeenCalledWith(m.candidate, 'ABCDEF23', m.script.id, m.script.version, expect.any(AbortSignal))
    expect(m.store.getSnapshot().review).toBeNull()
    expect(m.store.getSnapshot().receipts[0]!.state).toBe('offered')
    expect(m.store.getSnapshot().message).toContain('Ready for Live to receive')
    expect(listener).toHaveBeenCalled(); stop()
  })
  it('invalidates a review when the selected saved record changes or becomes dirty', async () => {
    const m = fixture()
    await m.store.lookup(m.script.id, 'ABCDEF23')
    m.change(null)
    expect(m.store.getSnapshot().review).toBeNull()
    expect(await m.store.send()).toBe(false)
    expect(m.client.attach).not.toHaveBeenCalled()
    m.change(m.script); await m.store.lookup(m.script.id, 'ABCDEF23')
    m.change({ ...m.script, title: 'New saved snapshot', version: 2 })
    expect(m.store.getSnapshot().error).toContain('selected text changed')
    expect(m.store.getSnapshot().review).toBeNull()
  })
  it('rejects a mismatched QR request and invalid inputs without sending anything', async () => {
    const m = fixture()
    expect(await m.store.lookup(m.script.id, 'invalid')).toBe(false)
    expect(m.client.lookup).not.toHaveBeenCalled()
    expect(await m.store.lookup(m.script.id, handoffQrPayload({ id: id(99), code: 'ABCDEF23' }))).toBe(false)
    expect(m.store.getSnapshot().error).toContain('valid Oculyr')
    expect(m.client.attach).not.toHaveBeenCalled()
  })
  it('ignores dismissed/stale lookups and duplicate activation without losing a valid original result', async () => {
    const m = fixture(); const response = gate<HandoffCandidate>()
    m.client.lookup.mockReturnValueOnce(response.promise)
    const pending = m.store.lookup(m.script.id, 'ABCDEF23')
    expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(false)
    response.resolve(m.candidate); await pending
    expect(m.client.lookup).toHaveBeenCalledOnce()
    expect(m.store.getSnapshot().review).not.toBeNull()
    m.store.dismissReview()
    const late = gate<HandoffCandidate>(); m.client.lookup.mockReturnValueOnce(late.promise)
    const second = m.store.lookup(m.script.id, 'ABCDEF23')
    m.store.dismissReview(); late.resolve(m.candidate); await second
    expect(m.store.getSnapshot().review).toBeNull()
    const dirty = gate<HandoffCandidate>(); m.client.lookup.mockReturnValueOnce(dirty.promise)
    const third = m.store.lookup(m.script.id, 'ABCDEF23')
    m.change(null); dirty.resolve(m.candidate); await third
    expect(m.store.getSnapshot().review).toBeNull()
  })
  it('blocks expiry during lookup or review and never sends an expired session', async () => {
    const m = fixture()
    await m.store.lookup(m.script.id, 'ABCDEF23')
    m.advance(600_000)
    expect(await m.store.send()).toBe(false)
    expect(m.client.attach).not.toHaveBeenCalled()
    expect(m.store.getSnapshot().error).toContain('expired')
    expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(false)
  })
  it('keeps an unknown receipt after uncertain send instead of automatically replaying', async () => {
    const m = fixture()
    await m.store.lookup(m.script.id, 'ABCDEF23')
    m.client.attach.mockRejectedValueOnce(new ConnectError('network'))
    expect(await m.store.send()).toBe(false)
    expect(m.store.getSnapshot().receipts[0]!.state).toBe('unknown')
    expect(await m.store.send()).toBe(false)
    expect(m.client.attach).toHaveBeenCalledOnce()
    expect(await m.store.cancel(m.candidate.id)).toBe(true)
    expect(m.store.getSnapshot().receipts[0]!.state).toBe('cancelled')
  })
  it('does not claim success after known send rejection and enforces shared cooldowns', async () => {
    const m = fixture()
    await m.store.lookup(m.script.id, 'ABCDEF23')
    m.client.attach.mockRejectedValueOnce(new ConnectError('rate', 7000))
    expect(await m.store.send()).toBe(false)
    expect(m.store.getSnapshot().receipts).toHaveLength(0)
    expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(false)
    m.advance(6999); expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(false)
    m.advance(1); expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(true)
  })
  it('cancels only pending acknowledged/uncertain receipts and reports already-received or unknown cancellation truthfully', async () => {
    const m = fixture()
    expect(await m.store.cancel(id(99))).toBe(false)
    await m.store.lookup(m.script.id, 'ABCDEF23'); await m.store.send()
    m.client.cancel.mockRejectedValueOnce(new ConnectError('network'))
    expect(await m.store.cancel(m.candidate.id)).toBe(false)
    expect(m.store.getSnapshot().receipts[0]!.state).toBe('unknown')
    m.client.cancel.mockRejectedValueOnce(new ConnectError('conflict'))
    expect(await m.store.cancel(m.candidate.id)).toBe(false)
    expect(m.store.getSnapshot().receipts[0]!.state).toBe('unavailable')
    expect(await m.store.cancel(m.candidate.id)).toBe(false)
  })
  it('serializes send/cancel and refuses cancellation after the receive window', async () => {
    const m = fixture()
    await m.store.lookup(m.script.id, 'ABCDEF23')
    const response = gate<Awaited<ReturnType<typeof m.client.attach>>>()
    m.client.attach.mockReturnValueOnce(response.promise)
    const pending = m.store.send()
    expect(await m.store.send()).toBe(false)
    expect(await m.store.cancel(m.candidate.id)).toBe(false)
    response.resolve({ ...m.candidate, scriptId: m.script.id, version: 1 }); await pending
    m.advance(600_000)
    expect(await m.store.cancel(m.candidate.id)).toBe(false)
    expect(m.client.cancel).not.toHaveBeenCalled()
  })
  it('clears private reviews/receipts and ignores late lookup, send and cancellation after account disposal', async () => {
    for (const operation of ['lookup', 'attach', 'cancel'] as const) {
      const m = fixture(); const delayed = gate<never>()
      await m.store.lookup(m.script.id, 'ABCDEF23')
      if (operation === 'cancel') await m.store.send()
      m.client[operation].mockReturnValueOnce(delayed.promise)
      const pending = operation === 'lookup' ? m.store.lookup(m.script.id, 'ABCDEF23')
        : operation === 'attach' ? m.store.send() : m.store.cancel(m.candidate.id)
      m.store.dispose()
      delayed.resolve((operation === 'lookup' ? m.candidate : { ...m.candidate, scriptId: m.script.id, version: 1 }) as never)
      await pending
      expect(m.store.getSnapshot().review).toBeNull()
      expect(m.store.getSnapshot().receipts).toEqual([])
      expect(m.client.close).toHaveBeenCalledOnce()
      expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(false)
    }
  })
  it('uses safe fixed errors and invalidates only active unauthorized sessions', async () => {
    const m = fixture()
    for (const kind of ['auth', 'forbidden', 'unavailable', 'conflict', 'expired', 'network', 'protocol', 'cancelled'] as const) {
      m.client.lookup.mockRejectedValueOnce(new ConnectError(kind))
      expect(await m.store.lookup(m.script.id, 'ABCDEF23')).toBe(false)
      expect(m.store.getSnapshot().error).toBeTruthy()
    }
    expect(m.unauthorized).toHaveBeenCalledOnce()
  })
})
