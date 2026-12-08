import { ConnectError } from '@oculyr/api-client'
import type { HandoffClient, LoadedSession, PendingHandoff } from '@oculyr/api-client'
import { cueLengthIssues, MAX_CUE_CHARACTERS, normalizeSessionCode, parseScript } from '@oculyr/shared-types'
import type { HandoffTicket, Script } from '@oculyr/shared-types'

export interface ReceiverSnapshot {
  readonly phase: 'idle' | 'starting' | 'waiting' | 'loading' | 'ready' | 'error'
  readonly ticket: HandoffTicket | null
  readonly script: Script | null
  readonly error: string | null
  readonly cooldownUntil: number
}
type Pending = Pick<PendingHandoff, 'ticket' | 'waitUntilReady' | 'consume' | 'cancel' | 'close'>
type Client = { start(signal?: AbortSignal): Promise<Pending> }
const initial = (): ReceiverSnapshot => Object.freeze({
  phase: 'idle', ticket: null, script: null, error: null, cooldownUntil: 0,
})
const failed = 'Unable to receive text. Start a fresh session.'
const interrupted = 'Receiving was interrupted. Start a fresh session.'

async function prepareUntilAborted(prepare: () => Promise<void>, signal: AbortSignal) {
  if (signal.aborted) throw new ConnectError('cancelled')
  let abort = () => {}
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new ConnectError('cancelled'))
    signal.addEventListener('abort', abort, { once: true })
  })
  try { await Promise.race([prepare(), cancelled]) }
  finally { signal.removeEventListener('abort', abort) }
}

/** Effect-owned controller. No network, timers, storage or proof is created by construction. */
export class ReceiverStore {
  readonly #factory: () => Client | Pick<HandoffClient, 'start'>
  readonly #clock: () => number
  readonly #prepare: () => Promise<void>
  readonly #listeners = new Set<() => void>()
  #snapshot = initial()
  #handoff: Pending | null = null
  #loaded: LoadedSession | null = null
  #creating: AbortController | null = null
  #watching: AbortController | null = null
  #generation = 0
  #started = false
  #active = true
  #visible = true

  constructor(factory: () => Client, clock = () => Date.now(), prepare = async () => {}) {
    this.#factory = factory; this.#clock = clock; this.#prepare = prepare
  }
  getSnapshot = (): ReceiverSnapshot => this.#snapshot
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #publish(patch: Partial<ReceiverSnapshot>) {
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch })
    for (const listener of this.#listeners) listener()
  }
  start() { this.#started = true }
  #canReceive() { return this.#started && this.#active && this.#visible }
  #release(cancel: boolean) {
    ++this.#generation
    this.#creating?.abort(); this.#creating = null
    this.#watching?.abort(); this.#watching = null
    const handoff = this.#handoff; this.#handoff = null
    if (cancel && handoff) void handoff.cancel().catch(() => {})
    handoff?.close()
    this.#loaded?.end(); this.#loaded = null
  }
  #failure(error: unknown, message = failed) {
    const retry = error instanceof ConnectError && error.kind === 'rate'
      ? Math.min(600_000, Math.max(2000, Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : 2000)) : 0
    const now = this.#clock()
    this.#release(false)
    this.#publish({ phase: 'error', ticket: null, script: null,
      error: error instanceof ConnectError && error.kind === 'expired' ? 'Session expired. Start a fresh session.'
        : retry ? 'Too many requests. Wait before starting a new session.' : message,
      cooldownUntil: retry && Number.isFinite(now) ? now + retry : this.#snapshot.cooldownUntil })
  }
  async startSession(): Promise<boolean> {
    const now = this.#clock()
    if (!this.#canReceive() || this.#creating || this.#handoff || this.#loaded
      || !Number.isFinite(now) || now < this.#snapshot.cooldownUntil) return false
    const generation = ++this.#generation
    const operation = new AbortController(); this.#creating = operation
    this.#publish({ phase: 'starting', ticket: null, script: null, error: null })
    let pending: Pending | null = null
    try {
      if (generation !== this.#generation || !this.#canReceive() || operation.signal.aborted) return false
      pending = await this.#factory().start(operation.signal)
      if (generation !== this.#generation || !this.#canReceive() || operation.signal.aborted) {
        void pending.cancel().catch(() => {}); pending.close(); return false
      }
      normalizeSessionCode(pending.ticket.code)
      if (!Number.isFinite(Date.parse(pending.ticket.expiresAt)) || Date.parse(pending.ticket.expiresAt) <= this.#clock()) {
        throw new ConnectError('expired')
      }
      this.#handoff = pending
      this.#creating = null
      this.#publish({ phase: 'waiting', ticket: pending.ticket, error: null })
      void this.#watch()
      return true
    } catch (error) {
      if (pending !== this.#handoff) { void pending?.cancel().catch(() => {}); pending?.close() }
      if (generation === this.#generation) this.#failure(error)
      return false
    } finally { if (this.#creating === operation) this.#creating = null }
  }
  async #watch() {
    const pending = this.#handoff
    if (!pending || this.#watching || !this.#canReceive() || this.#snapshot.phase !== 'waiting') return
    const generation = this.#generation
    const operation = new AbortController(); this.#watching = operation
    let loaded: LoadedSession | null = null
    let consuming = false
    let overLimit = false
    try {
      await pending.waitUntilReady(operation.signal)
      if (generation !== this.#generation || !this.#canReceive() || operation.signal.aborted) return
      this.#publish({ phase: 'loading' })
      if (generation !== this.#generation || !this.#canReceive() || operation.signal.aborted) return
      consuming = true
      loaded = await pending.consume(operation.signal)
      if (generation !== this.#generation || !this.#canReceive() || operation.signal.aborted) { loaded.end(); return }
      if (loaded.requestId !== pending.ticket.id || loaded.script === null) throw new Error()
      const script = parseScript(loaded.script)
      if (script.cues.length > 5000 || script.cues.some((cue, index) => cue.position !== index)) throw new Error()
      overLimit = cueLengthIssues(script.cues).length > 0
      if (overLimit) throw new Error()
      this.#loaded = loaded
      await prepareUntilAborted(this.#prepare, operation.signal)
      if (generation !== this.#generation || !this.#canReceive() || operation.signal.aborted) { loaded.end(); return }
      pending.close(); this.#handoff = null
      this.#publish({ phase: 'ready', ticket: null, script, error: null })
    } catch (error) {
      loaded?.end()
      if (generation !== this.#generation || (operation.signal.aborted && !consuming)) return
      if (!loaded && error instanceof ConnectError && error.kind === 'unavailable') {
        // Sender cancellation removes the receiver authority. A missing request
        // can also have another terminal cause; never infer cancellation or replay.
        this.#release(false)
        this.#publish({ phase: 'idle', ticket: null, script: null, error: 'Session ended.' })
        return
      }
      this.#failure(error, overLimit
        ? `A line exceeds ${MAX_CUE_CHARACTERS} characters. Split it in Studio and start a new session.` : failed)
    } finally {
      if (this.#watching === operation) {
        this.#watching = null
        if (this.#canReceive() && this.#snapshot.phase === 'waiting') void this.#watch()
      }
    }
  }
  #suspend() {
    this.#watching?.abort()
    if (this.#snapshot.phase === 'starting' || this.#snapshot.phase === 'loading') {
      this.#release(true)
      this.#publish({ phase: 'error', ticket: null, script: null, error: interrupted })
    }
  }
  setVisible(visible: boolean) {
    this.#visible = visible
    if (!visible) this.#suspend()
    else { this.expire(); void this.#watch() }
  }
  setActive(active: boolean) {
    this.#active = active
    if (!active) this.#suspend()
    else { this.expire(); void this.#watch() }
  }
  /** Pausing a safe status read retains the waiting proof, never a partial consume. */
  cancelPending() { this.setActive(false) }
  expire() {
    if (this.#snapshot.ticket && this.#clock() >= Date.parse(this.#snapshot.ticket.expiresAt)) {
      this.#failure(new ConnectError('expired'))
    }
  }
  end() {
    this.#release(true)
    this.#publish({ phase: 'idle', ticket: null, script: null, error: null })
  }
  dispose() { this.#started = false; this.end() }
}
