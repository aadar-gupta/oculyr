import { describe, expect, it, vi } from 'vitest'
import { ConnectError, HandoffClient, LoadedSession } from '@oculyr/api-client'
import { createDefaultDisplay, createDefaultPresets, parseScript } from '@oculyr/shared-types'
import type { HandoffStatus } from '@oculyr/shared-types'
import { ReceiverStore } from '../src/receiver-store.js'

const id = (n = 1) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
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
const settle = async () => { for (let n = 0; n < 12; n++) await Promise.resolve() }
function setup(prepare?: () => Promise<void>) {
  let now = Date.now()
  const ready = deferred<HandoffStatus>()
  const response = deferred<LoadedSession>()
  const ticket = { id: id(), code: 'ABC234XYZ', expiresAt: new Date(now + 600_000).toISOString(), pollAfterMs: 2000 }
  const waitUntilReady = vi.fn((signal?: AbortSignal) => {
    return new Promise<HandoffStatus>((resolve, reject) => {
      const abort = () => { reject(new ConnectError('cancelled')) }
      signal?.addEventListener('abort', abort, { once: true })
      void ready.promise.then(value => { signal?.removeEventListener('abort', abort); resolve(value) }, reject)
    })
  })
  const consume = vi.fn(() => response.promise)
  const cancel = vi.fn(async () => {})
  const close = vi.fn()
  const pending = { ticket, waitUntilReady, consume, cancel, close }
  const start = vi.fn(async () => pending)
  const factory = vi.fn(() => ({ start }))
  const store = new ReceiverStore(factory, () => now, prepare)
  return { store, pending, start, factory, ready, response, consume, cancel, close, waitUntilReady,
    advance: (value: number) => { now += value },
    async receiving() {
      store.start(); await store.startSession()
      ready.resolve({ status: 'ready', expiresAt: ticket.expiresAt, pollAfterMs: 2000 }); await settle()
    } }
}

describe('receiver-started memory-only session controller', () => {
  it('has stable snapshots and no construction, subscription or mounting network work', async () => {
    const t = setup(); const listener = vi.fn(); const stop = t.store.subscribe(listener)
    expect(t.store.getSnapshot()).toBe(t.store.getSnapshot())
    expect(await t.store.startSession()).toBe(false)
    t.store.start(); t.store.start()
    expect(t.factory).not.toHaveBeenCalled()
    stop(); t.store.end(); expect(listener).not.toHaveBeenCalled()
  })
  it('one explicit start creates one request and rejects duplicate activations', async () => {
    const t = setup(); t.store.start()
    const first = t.store.startSession()
    expect(await t.store.startSession()).toBe(false)
    expect(await first).toBe(true)
    expect(t.store.getSnapshot().ticket?.code).toBe('ABC234XYZ')
    expect(t.start).toHaveBeenCalledOnce()
    expect(await t.store.startSession()).toBe(false)
    t.store.dispose()
  })
  it('reconciles a sender-ended session after returning visible without background polling', async () => {
    const t = setup(); t.store.start(); await t.store.startSession()
    t.store.setVisible(false); await settle()
    t.ready.reject(new ConnectError('unavailable')); await settle()
    expect(t.store.getSnapshot().phase).toBe('waiting')
    expect(t.waitUntilReady).toHaveBeenCalledOnce()
    t.store.setVisible(true); await settle()
    expect(t.store.getSnapshot()).toMatchObject({ phase: 'idle', ticket: null, script: null, error: 'Session ended.' })
    expect(t.waitUntilReady).toHaveBeenCalledTimes(2)
    expect(t.consume).not.toHaveBeenCalled()
    expect(t.start).toHaveBeenCalledOnce()
    t.store.dispose()
  })
  it('installs all 1201 immutable cues with blank and fractional timing then clears everything on End', async () => {
    const t = setup(); const phases: string[] = []
    t.store.subscribe(() => { phases.push(t.store.getSnapshot().phase) })
    await t.receiving()
    const loaded = new LoadedSession(id(), script()); t.response.resolve(loaded); await settle()
    const value = t.store.getSnapshot()
    expect(value.phase).toBe('ready')
    expect(value.ticket).toBeNull()
    expect(value.script?.cues).toHaveLength(1201)
    expect(value.script?.cues[1]?.text).toBe('')
    expect(value.script?.cues[0]?.durationOverrideMs).toBe(1250.5)
    expect(Object.isFrozen(value.script?.cues)).toBe(true)
    expect(phases).toEqual(['starting', 'waiting', 'loading', 'ready'])
    t.store.cancelPending(); expect(t.store.getSnapshot().script).toBe(value.script)
    t.store.end(); expect(loaded.ended).toBe(true)
    expect(t.store.getSnapshot().ticket).toBeNull()
    expect(t.store.getSnapshot().script).toBeNull()
  })
  it('does not install a consumed snapshot until its playback screens are prepared', async () => {
    const prepared = deferred<void>()
    const prepare = vi.fn(() => prepared.promise)
    const t = setup(prepare)
    expect(prepare).not.toHaveBeenCalled()
    await t.receiving()
    const loaded = new LoadedSession(id(), script())
    t.response.resolve(loaded); await settle()
    expect(prepare).toHaveBeenCalledOnce()
    expect(t.store.getSnapshot()).toMatchObject({ phase: 'loading', script: null })
    expect(t.consume).toHaveBeenCalledOnce()
    prepared.resolve(); await settle()
    expect(t.store.getSnapshot().phase).toBe('ready')
    expect(t.store.getSnapshot().script?.cues).toHaveLength(1201)
    t.store.dispose()
  })
  it.each(['end', 'dispose', 'hidden', 'help'] as const)('clears consumed text immediately during screen preparation after %s', async action => {
    const prepared = deferred<void>()
    const t = setup(() => prepared.promise)
    await t.receiving()
    const loaded = new LoadedSession(id(), script())
    t.response.resolve(loaded); await settle()
    expect(t.store.getSnapshot().phase).toBe('loading')
    if (action === 'end') t.store.end()
    if (action === 'dispose') t.store.dispose()
    if (action === 'hidden') t.store.setVisible(false)
    if (action === 'help') t.store.cancelPending()
    expect(loaded.ended).toBe(true)
    const snapshot = t.store.getSnapshot()
    prepared.resolve(); await settle()
    expect(t.store.getSnapshot()).toBe(snapshot)
    expect(t.store.getSnapshot().script).toBeNull()
    expect(t.consume).toHaveBeenCalledOnce()
    t.store.dispose()
  })
  it('clears a snapshot when screen preparation fails without exposing details or replaying consume', async () => {
    const t = setup(async () => { throw new Error('untrusted asset diagnostic') })
    await t.receiving()
    const loaded = new LoadedSession(id(), script())
    t.response.resolve(loaded); await settle()
    expect(loaded.ended).toBe(true)
    expect(t.store.getSnapshot()).toMatchObject({ phase: 'error', script: null })
    expect(t.store.getSnapshot().error).not.toContain('untrusted')
    t.store.setVisible(true); t.store.setActive(true); await settle()
    expect(t.consume).toHaveBeenCalledOnce()
    t.store.dispose()
  })
  it.each(['x', '界', '🙂'])('independently enforces 80 Unicode code points (%s)', async glyph => {
    for (const length of [80, 81]) {
      const t = setup(); await t.receiving()
      const source = script()
      const loaded = new LoadedSession(id(), { ...source, cues: [{ ...source.cues[0]!, text: glyph.repeat(length) }] })
      t.response.resolve(loaded); await settle()
      expect(t.store.getSnapshot().phase).toBe(length === 80 ? 'ready' : 'error')
      expect(loaded.ended).toBe(length > 80)
      if (length > 80) expect(t.store.getSnapshot().error).toContain('80 characters')
      expect(t.consume).toHaveBeenCalledOnce()
      t.store.dispose()
    }
  })
  it.each(['end', 'dispose', 'hidden', 'help'] as const)('disposes late consumed text after %s without replay', async action => {
    const t = setup(); await t.receiving()
    if (action === 'end') t.store.end()
    if (action === 'dispose') t.store.dispose()
    if (action === 'hidden') t.store.setVisible(false)
    if (action === 'help') t.store.cancelPending()
    const before = t.store.getSnapshot()
    const loaded = new LoadedSession(id(), script()); t.response.resolve(loaded); await settle()
    expect(loaded.ended).toBe(true)
    expect(t.store.getSnapshot()).toBe(before)
    t.store.setVisible(true); t.store.setActive(true); await settle()
    expect(t.consume).toHaveBeenCalledOnce()
  })
  it('stops waiting reads while hidden/help is open and safely resumes the same request', async () => {
    const t = setup(); t.store.start(); await t.store.startSession()
    t.store.setVisible(false); await settle()
    expect(t.store.getSnapshot().phase).toBe('waiting')
    expect(t.waitUntilReady).toHaveBeenCalledOnce()
    t.store.setActive(false); t.store.setVisible(true); await settle()
    expect(t.waitUntilReady).toHaveBeenCalledOnce()
    t.store.setActive(true); await settle()
    expect(t.waitUntilReady).toHaveBeenCalledTimes(2)
    expect(t.start).toHaveBeenCalledOnce()
    t.store.dispose()
  })
  it('expires a hidden waiting request before resuming and clears the displayed code', async () => {
    const t = setup(); t.store.start(); await t.store.startSession()
    t.store.setVisible(false); await settle(); t.advance(600_001); t.store.setVisible(true)
    expect(t.store.getSnapshot().phase).toBe('error')
    expect(t.store.getSnapshot().error).toContain('expired')
    expect(t.store.getSnapshot().ticket).toBeNull()
    expect(t.consume).not.toHaveBeenCalled()
  })
  it('cancels a late creation after End and permits a clean Strict Mode restart', async () => {
    const t = setup(); const late = deferred<typeof t.pending>()
    const start = vi.fn().mockReturnValueOnce(late.promise).mockResolvedValue(t.pending)
    const store = new ReceiverStore(() => ({ start }))
    store.start(); const creating = store.startSession()
    store.dispose(); store.start(); store.setActive(true)
    await store.startSession()
    const before = store.getSnapshot()
    late.resolve(t.pending); expect(await creating).toBe(false)
    expect(store.getSnapshot()).toBe(before)
    expect(t.cancel).toHaveBeenCalledOnce()
    store.dispose()
  })
  it.each(['old-code', 'expired'] as const)('rejects an incompatible %s ticket and releases its proof', async kind => {
    const t = setup()
    if (kind === 'old-code') t.pending.ticket.code = 'ABCDEFGH'
    else t.pending.ticket.expiresAt = new Date(Date.now() - 1000).toISOString()
    t.store.start(); expect(await t.store.startSession()).toBe(false)
    expect(t.store.getSnapshot().ticket).toBeNull()
    expect(t.cancel).toHaveBeenCalledOnce()
    expect(t.close).toHaveBeenCalled()
  })
  it.each([NaN, -1, Infinity, 900_000])('bounds cooldown across End (%s)', async delay => {
    const start = vi.fn(async () => { throw new ConnectError('rate', delay) })
    let now = 1000
    const store = new ReceiverStore(() => ({ start }), () => now)
    store.start(); expect(await store.startSession()).toBe(false)
    const deadline = store.getSnapshot().cooldownUntil
    expect(deadline >= 3000 && deadline <= 601_000).toBe(true)
    store.end(); expect(await store.startSession()).toBe(false)
    now = deadline; await store.startSession(); expect(start).toHaveBeenCalledTimes(2)
  })
  it.each(['60', 'Tue, 08 Dec 2026 06:01:00 GMT'])('carries HTTP 429 Retry-After %s through session creation', async retryAfter => {
    let now = Date.parse('2026-12-08T06:00:00Z')
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    const fetch = vi.fn(async () => new Response('private gateway diagnostic', {
      status: 429, headers: { 'retry-after': retryAfter },
    }))
    const store = new ReceiverStore(() => new HandoffClient({
      projectUrl: 'https://fixture.example.invalid',
      publishableKey: 'sb_publishable_nonAuthorizingUnitFixture', fetch,
    }), () => now)
    try {
      store.start()
      expect(await store.startSession()).toBe(false)
      expect(store.getSnapshot()).toMatchObject({
        phase: 'error', error: 'Too many requests. Wait before starting a new session.',
        cooldownUntil: now + 60_000, ticket: null, script: null,
      })
      store.end()
      now += 59_999
      expect(await store.startSession()).toBe(false)
      expect(fetch).toHaveBeenCalledOnce()
      now++
      expect(fetch).toHaveBeenCalledOnce()
      await store.startSession()
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally { store.dispose(); clock.mockRestore() }
  })
  it('does not dispatch creation after synchronous subscriber cancellation', async () => {
    const t = setup(); t.store.start()
    const stop = t.store.subscribe(() => { if (t.store.getSnapshot().phase === 'starting') t.store.end() })
    expect(await t.store.startSession()).toBe(false)
    expect(t.factory).not.toHaveBeenCalled()
    stop()
  })
  it.each(['mismatch', 'ended', 'invalid', 'gap'] as const)('clears a rejected %s snapshot', async kind => {
    const t = setup(); await t.receiving(); const source = script()
    const value = kind === 'invalid' ? { ...source, cues: [{ ...source.cues[0], text: 123 }] }
      : kind === 'gap' ? { ...source, cues: [{ ...source.cues[0], position: 2 }] } : source
    const loaded = new LoadedSession(kind === 'mismatch' ? id(2) : id(), value as ReturnType<typeof script>)
    if (kind === 'ended') loaded.end()
    t.response.resolve(loaded); await settle()
    expect(loaded.ended).toBe(true)
    expect(t.store.getSnapshot().script).toBeNull()
    expect(t.store.getSnapshot().phase).toBe('error')
  })
  it('an uncertain consume is never retried and no untrusted exception text reaches the UI', async () => {
    const t = setup(); await t.receiving(); t.response.reject(new Error('private untrusted details')); await settle()
    expect(t.store.getSnapshot().error).not.toContain('private')
    t.store.setVisible(false); t.store.setVisible(true); t.store.setActive(true); await settle()
    expect(t.consume).toHaveBeenCalledOnce()
    expect(t.store.getSnapshot().ticket).toBeNull()
  })
  it.each(['waiting', 'consuming'] as const)('ends an unavailable %s request without failure, replay or automatic creation', async phase => {
    const t = setup()
    if (phase === 'consuming') await t.receiving()
    else { t.store.start(); await t.store.startSession() }
    if (phase === 'waiting') t.ready.reject(new ConnectError('unavailable'))
    else t.response.reject(new ConnectError('unavailable'))
    await settle()
    expect(t.store.getSnapshot()).toMatchObject({ phase: 'idle', ticket: null, script: null, error: 'Session ended.' })
    expect(t.close).toHaveBeenCalledOnce()
    expect(t.cancel).not.toHaveBeenCalled()
    expect(t.consume).toHaveBeenCalledTimes(phase === 'waiting' ? 0 : 1)
    const before = t.store.getSnapshot()
    t.store.setVisible(false); t.store.setVisible(true); t.store.setActive(false); t.store.setActive(true)
    await settle()
    expect(t.store.getSnapshot()).toBe(before)
    expect(t.start).toHaveBeenCalledOnce()
    const fresh = deferred<typeof t.pending>()
    t.start.mockReturnValueOnce(fresh.promise)
    const restarting = t.store.startSession()
    expect(t.start).toHaveBeenCalledTimes(2)
    t.store.end(); fresh.resolve(t.pending)
    expect(await restarting).toBe(false)
  })
  it.each(['network', 'protocol', 'auth', 'rate', 'expired', 'conflict'] as const)('does not label %s failures as an ended session', async kind => {
    const t = setup(); t.store.start(); await t.store.startSession()
    t.ready.reject(new ConnectError(kind)); await settle()
    expect(t.store.getSnapshot().phase).toBe('error')
    expect(t.store.getSnapshot().error).not.toBe('Session ended.')
    expect(t.store.getSnapshot().ticket).toBeNull()
    expect(t.consume).not.toHaveBeenCalled()
    t.store.dispose()
  })
  it('does not mistake a post-download preparation error for remote cancellation', async () => {
    const t = setup(async () => { throw new ConnectError('unavailable') })
    await t.receiving()
    const loaded = new LoadedSession(id(), script())
    t.response.resolve(loaded); await settle()
    expect(loaded.ended).toBe(true)
    expect(t.store.getSnapshot()).toMatchObject({ phase: 'error', ticket: null, script: null })
    expect(t.store.getSnapshot().error).not.toBe('Session ended.')
    expect(t.consume).toHaveBeenCalledOnce()
    t.store.dispose()
  })
})
