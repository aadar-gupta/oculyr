import { ConnectError, offerQrIdentity } from '@oculyr/api-client'
import type { LoadedSession, OfferClaimClient } from '@oculyr/api-client'
import { parseScript } from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'

export interface ReceiverSnapshot {
  readonly phase: 'idle' | 'loading' | 'ready' | 'error'
  readonly script: Script | null
  readonly error: string | null
  readonly cooldownUntil: number
}

const interrupted = 'Receiving was interrupted. Generate a fresh QR in Studio.'
const failed = 'Unable to receive this text. Generate a fresh QR in Studio.'
type Client = Pick<OfferClaimClient, 'claim' | 'close'>

/** Effect-owned, memory-only controller. Construction never opens a client. */
export class ReceiverStore {
  readonly #factory: () => Client
  readonly #clock: () => number
  readonly #listeners = new Set<() => void>()
  readonly #attempted = new Set<string>()
  #snapshot: ReceiverSnapshot = Object.freeze({ phase: 'idle', script: null, error: null, cooldownUntil: 0 })
  #client: Client | null = null
  #loaded: LoadedSession | null = null
  #pending: AbortController | null = null
  #generation = 0
  #started = false

  constructor(factory: () => Client, clock = () => Date.now()) {
    this.#factory = factory
    this.#clock = clock
  }
  getSnapshot = (): ReceiverSnapshot => this.#snapshot
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  #publish(phase: ReceiverSnapshot['phase'], script: Script | null, error: string | null, cooldownUntil = this.#snapshot.cooldownUntil) {
    this.#snapshot = Object.freeze({ phase, script, error, cooldownUntil })
    for (const listener of this.#listeners) listener()
  }
  start() {
    if (this.#started) return
    this.#started = true
    ++this.#generation
  }
  #close() {
    ++this.#generation
    this.#pending?.abort()
    this.#pending = null
    const client = this.#client
    this.#client = null
    client?.close()
  }
  async claim(payload: string): Promise<boolean> {
    if (!this.#started || this.#pending || this.#loaded) return false
    const now = this.#clock()
    if (!Number.isFinite(now) || now < this.#snapshot.cooldownUntil) return false
    let id: string
    try { payload = payload.trim(); id = offerQrIdentity(payload) } catch {
      this.#publish('error', null, 'Use a valid new Studio text QR, not a link or old code.')
      return false
    }
    if (this.#attempted.has(id) || this.#attempted.size >= 1000) {
      this.#publish('error', null, 'This QR cannot be retried. Generate a fresh QR in Studio.')
      return false
    }
    this.#attempted.add(id)
    const generation = this.#generation
    const pending = new AbortController()
    this.#pending = pending
    this.#publish('loading', null, null)
    let loaded: LoadedSession | null = null
    try {
      if (!this.#started || generation !== this.#generation || pending.signal.aborted) return false
      this.#client ??= this.#factory()
      const response = this.#client.claim(payload, pending.signal)
      payload = ''
      loaded = await response
      if (!this.#started || generation !== this.#generation || pending.signal.aborted) {
        loaded.end()
        return false
      }
      if (loaded.requestId.toLowerCase() !== id || loaded.script === null) throw new Error()
      const script = parseScript(loaded.script)
      if (script.cues.length > 5000 || script.cues.some((cue, index) => cue.position !== index)) throw new Error()
      this.#loaded = loaded
      this.#pending = null
      this.#publish('ready', script, null)
      return true
    } catch (error) {
      loaded?.end()
      if (!this.#started || generation !== this.#generation || pending.signal.aborted) return false
      const retry = error instanceof ConnectError && error.kind === 'rate'
        ? Math.min(600_000, Math.max(2000, Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : 2000)) : 0
      const receivedAt = this.#clock()
      this.#publish('error', null, error instanceof ConnectError && error.kind === 'rate'
        ? 'Too many requests. Wait, then use a fresh Studio QR.' : failed,
      retry ? Math.max(now, Number.isFinite(receivedAt) ? receivedAt : now) + retry : this.#snapshot.cooldownUntil)
      return false
    } finally {
      if (this.#pending === pending) this.#pending = null
    }
  }
  cancelPending(): void {
    if (!this.#pending) return
    this.#close()
    this.#publish('error', null, interrupted)
  }
  end(): void {
    this.#close()
    this.#loaded?.end()
    this.#loaded = null
    this.#publish('idle', null, null)
  }
  dispose(): void {
    this.#started = false
    this.end()
  }
}
