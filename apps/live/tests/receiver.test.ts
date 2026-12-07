import { describe, expect, it, vi } from 'vitest'
import { ConnectError, LoadedSession } from '@oculyr/api-client'
import { createDefaultDisplay, createDefaultPresets, parseScript } from '@oculyr/shared-types'
import { ReceiverStore } from '../src/receiver-store.js'

const id = (n = 1) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
// Synthetic syntax fixtures have no issued server authority.
const payload = (n = 1) => ['oculyr-text', '1', id(n), 'oculyr_claim_v1_' + 'A'.repeat(43)].join(':')
function script() {
  return parseScript({
    id: id(10), ownerId: id(20), folderId: null, title: 'Synthetic test', description: '',
    textType: 'speech', favourite: false, defaultMode: 'manual', presets: createDefaultPresets(),
    display: createDefaultDisplay(), createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    version: 1, cues: Array.from({ length: 1201 }, (_, position) => ({
      id: id(100 + position), position, text: position === 1 ? '' : 'Synthetic cue',
      beatOverride: 1.5, durationOverrideMs: 1250.5,
    })),
  })
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function setup() {
  const response = deferred<LoadedSession>()
  const claim = vi.fn(() => response.promise)
  const close = vi.fn()
  const factory = vi.fn(() => ({ claim, close }))
  let now = 1000
  const store = new ReceiverStore(factory, () => now)
  return { response, claim, close, factory, store, advance: (value: number) => { now += value } }
}

describe('ReceiverStore', () => {
  it('has stable snapshots and no construction, subscription or start network work', async () => {
    const { store, factory } = setup()
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    const initial = store.getSnapshot()
    expect(initial === store.getSnapshot()).toBe(true)
    expect(await store.claim(payload())).toBe(false)
    store.start()
    store.start()
    expect(factory.mock.calls.length).toBe(0)
    unsubscribe()
    store.end()
    expect(listener.mock.calls.length).toBe(0)
  })

  it('publishes a complete validated immutable snapshot once, never a partial script', async () => {
    const { store, response, claim } = setup()
    const phases: string[] = []
    const unsubscribe = store.subscribe(() => { phases.push(store.getSnapshot().phase) })
    store.start()
    const receiving = store.claim('  ' + payload() + '\n')
    expect(store.getSnapshot().script === null).toBe(true)
    expect(await store.claim(payload(2))).toBe(false)
    const loaded = new LoadedSession(id(), script())
    response.resolve(loaded)
    expect(await receiving).toBe(true)
    const received = store.getSnapshot().script!
    expect(received.cues.length === 1201 && received.cues[1]?.text === ''
      && received.cues[0]?.beatOverride === 1.5 && received.cues[0]?.durationOverrideMs === 1250.5).toBe(true)
    expect(Object.isFrozen(received) && Object.isFrozen(received.cues)).toBe(true)
    expect(phases.join(',')).toBe('loading,ready')
    store.cancelPending()
    expect(store.getSnapshot().phase).toBe('ready')
    expect(await store.claim(payload(2))).toBe(false)
    expect(claim.mock.calls.length).toBe(1)
    store.end()
    expect(loaded.ended && store.getSnapshot().script === null).toBe(true)
    expect(await store.claim(payload())).toBe(false)
    unsubscribe()
  })

  it('rejects invalid, old/public locators and URLs without creating clients or echoing inputs', async () => {
    const { store, factory } = setup()
    store.start()
    for (const value of ['', '12345678', 'https://example.invalid/', 'oculyr-session:1:' + id() + ':ABCDEFGH',
      payload().replace('oculyr-text:1', 'oculyr-text:2'), payload() + ':extra', payload().replace(/A$/, 'B')]) {
      expect(await store.claim(value)).toBe(false)
      expect(store.getSnapshot().script === null).toBe(true)
    }
    expect(factory.mock.calls.length).toBe(0)
    expect(store.getSnapshot().error === 'Use a valid new Studio text QR, not a link or old code.').toBe(true)
  })

  it.each(['cancel', 'end', 'dispose'] as const)('ends late snapshots after %s and ignores late errors', async action => {
    const { store, response, close } = setup()
    store.start()
    const result = store.claim(payload())
    if (action === 'cancel') store.cancelPending()
    if (action === 'end') store.end()
    if (action === 'dispose') store.dispose()
    const before = store.getSnapshot()
    const loaded = new LoadedSession(id(), script())
    response.resolve(loaded)
    expect(await result).toBe(false)
    expect(loaded.ended && store.getSnapshot() === before).toBe(true)
    expect(close.mock.calls.length).toBe(1)
    store.start()
    expect(await store.claim(payload())).toBe(false)
  })

  it('survives Strict Mode restart without old success or error replacing new work', async () => {
    const old = deferred<LoadedSession>()
    const fresh = deferred<LoadedSession>()
    const clients = [old, fresh]
    const factory = vi.fn(() => ({ claim: () => clients.shift()!.promise, close: vi.fn() }))
    const store = new ReceiverStore(factory)
    store.start()
    const first = store.claim(payload())
    store.dispose()
    store.start()
    const second = store.claim(payload(2))
    old.reject(new Error('Untrusted transport details'))
    expect(await first).toBe(false)
    expect(store.getSnapshot().phase).toBe('loading')
    fresh.resolve(new LoadedSession(id(2), script()))
    expect(await second).toBe(true)
    expect(store.getSnapshot().phase).toBe('ready')
    store.dispose()
  })

  it('applies cooldown to all offers across End and never replays a failed claim', async () => {
    const { store, response, advance, claim } = setup()
    store.start()
    const first = store.claim(payload())
    advance(4000)
    response.reject(new ConnectError('rate', 5000))
    expect(await first).toBe(false)
    expect(store.getSnapshot().cooldownUntil).toBe(10_000)
    store.end()
    expect(await store.claim(payload(2))).toBe(false)
    advance(5000)
    expect(await store.claim(payload())).toBe(false)
    expect(await store.claim(payload(2))).toBe(false)
    expect(claim.mock.calls.length).toBe(2)
  })

  it('retains reservation across failure, cancellation, End and recreation', async () => {
    const factory = vi.fn(() => ({ claim: async () => { throw new Error('untrusted') }, close: vi.fn() }))
    const store = new ReceiverStore(factory)
    store.start()
    expect(await store.claim(payload())).toBe(false)
    expect(store.getSnapshot().error === 'Unable to receive this text. Generate a fresh QR in Studio.').toBe(true)
    store.end()
    expect(await store.claim(payload())).toBe(false)
    expect(await store.claim(payload(2))).toBe(false)
    expect(factory.mock.calls.length).toBe(2)
  })

  it('does not dispatch when a subscriber cancels synchronously on loading', async () => {
    const { store, factory } = setup()
    store.start()
    const unsubscribe = store.subscribe(() => {
      if (store.getSnapshot().phase === 'loading') store.cancelPending()
    })
    expect(await store.claim(payload())).toBe(false)
    expect(factory.mock.calls.length).toBe(0)
    expect(store.getSnapshot().phase).toBe('error')
    unsubscribe()
  })

  it('releases a late old success without disturbing a newly loaded generation', async () => {
    const old = deferred<LoadedSession>()
    const fresh = deferred<LoadedSession>()
    const replies = [old, fresh]
    const store = new ReceiverStore(() => ({ claim: () => replies.shift()!.promise, close() {} }))
    store.start()
    const first = store.claim(payload())
    store.dispose()
    store.start()
    const second = store.claim(payload(2))
    const current = new LoadedSession(id(2), script())
    fresh.resolve(current)
    expect(await second).toBe(true)
    const before = store.getSnapshot()
    const stale = new LoadedSession(id(), script())
    old.resolve(stale)
    expect(await first).toBe(false)
    expect(stale.ended && !current.ended && store.getSnapshot() === before).toBe(true)
    store.dispose()
  })

  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY, 900_000])('bounds untrusted retry delay %s', async delay => {
    const store = new ReceiverStore(() => ({
      async claim() { throw new ConnectError('rate', delay) }, close() {},
    }), () => 1000)
    store.start()
    expect(await store.claim(payload())).toBe(false)
    const deadline = store.getSnapshot().cooldownUntil
    expect(Number.isFinite(deadline) && deadline >= 3000 && deadline <= 601_000).toBe(true)
  })

  it('fails closed at 1000 attempted safe identities without evicting earlier reservations', async () => {
    const claim = vi.fn(async () => { throw new ConnectError('network') })
    const store = new ReceiverStore(() => ({ claim, close() {} }))
    store.start()
    for (let n = 1; n <= 1000; n++) expect(await store.claim(payload(n))).toBe(false)
    store.end()
    expect(await store.claim(payload(1001))).toBe(false)
    expect(await store.claim(payload())).toBe(false)
    expect(claim.mock.calls.length).toBe(1000)
  })

  it.each(['mismatch', 'ended', 'invalid', 'gap'] as const)('ends a rejected %s LoadedSession', async kind => {
    const { store, response } = setup()
    const value = kind === 'invalid' ? { ...script(), cues: [{ ...script().cues[0], text: 123 }] }
      : kind === 'gap' ? { ...script(), cues: [{ ...script().cues[0], position: 2 }] } : script()
    const loaded = new LoadedSession(kind === 'mismatch' ? id(2) : id(), value as ReturnType<typeof script>)
    if (kind === 'ended') loaded.end()
    store.start()
    const result = store.claim(payload())
    response.resolve(loaded)
    expect(await result).toBe(false)
    expect(loaded.ended && store.getSnapshot().script === null).toBe(true)
  })
})
