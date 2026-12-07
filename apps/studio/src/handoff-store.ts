import { ConnectError, readHandoffQrPayload } from '@oculyr/api-client'
import type { HandoffAccountClient } from '@oculyr/api-client'
import type { HandoffCandidate, HandoffReceipt, Script } from '@oculyr/shared-types'

type HandoffPort = Pick<HandoffAccountClient, 'lookup' | 'attach' | 'cancel' | 'close'>
export interface SavedSource {
  savedScript(id: string): Script | null
  subscribe(listener: () => void): () => void
}
export interface SendReceipt extends HandoffReceipt {
  readonly title: string
  readonly state: 'sending' | 'offered' | 'unknown' | 'cancelled' | 'unavailable'
}
export interface SendReview { readonly candidate: HandoffCandidate; readonly script: Script }
interface Snapshot {
  readonly review: SendReview | null
  readonly receipts: readonly SendReceipt[]
  readonly busy: 'lookup' | 'send' | 'cancel' | null
  readonly error: string | null
  readonly message: string | null
  readonly cooldownUntil: number
}
const initial = (): Snapshot => Object.freeze({
  review: null, receipts: [], busy: null, error: null, message: null, cooldownUntil: 0,
})
const messages = {
  auth: 'Your account session could not be verified. Sign in again.',
  invalid: 'Enter the eight-character Live session code or a valid Oculyr session QR payload.',
  forbidden: 'This operation is not permitted for this account.',
  unavailable: 'This handoff is unavailable. It may have expired, been cancelled, or already received a text. Start a fresh session in Live.',
  expired: 'This session code expired. Start a fresh session in Live.',
  conflict: 'The saved text or handoff changed. Reload the text and review again. Delivered text cannot be recalled.',
  rate: 'Too many session requests. Wait for the cooldown before trying again.',
  network: 'The service is unavailable. No success was confirmed. Do not automatically resend; check Live or cancel the pending transfer.',
  protocol: 'The service response could not be validated. Check Live or cancel the pending transfer before starting again.',
  cancelled: 'The request was interrupted. Its outcome may be unknown; check Live or cancel the pending transfer.',
} as const

export function sessionInput(value: string) {
  const text = value.trim()
  if (text.startsWith('oculyr-session:')) return readHandoffQrPayload(text)
  const code = text.toUpperCase().replace(/^(.{4})-(.{4})$/, '$1$2')
  if (!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(code)) throw new ConnectError('invalid')
  return { code, id: null }
}

export class HandoffStore {
  readonly #factory: () => HandoffPort
  #client: HandoffPort | null = null
  readonly #source: SavedSource
  readonly #unauthorized: () => void
  readonly #clock: () => number
  #lifetime = new AbortController()
  readonly #listeners = new Set<() => void>()
  #unsubscribe: (() => void) | undefined
  #state = initial()
  #disposed = true
  #lifecycle = 0
  #reviewGeneration = 0
  #code = ''
  constructor(factory: () => HandoffPort, source: SavedSource, unauthorized: () => void, clock = () => Date.now()) {
    this.#factory = factory; this.#source = source; this.#unauthorized = unauthorized; this.#clock = clock
  }
  start() {
    if (!this.#disposed) return
    this.#client = this.#factory(); this.#lifetime = new AbortController(); this.#disposed = false
    const lifecycle = ++this.#lifecycle
    this.#unsubscribe = this.#source.subscribe(() => {
      if (this.#disposed || lifecycle !== this.#lifecycle) return
      const review = this.#state.review
      if (review && this.#source.savedScript(review.script.id) !== review.script) {
        this.dismissReview()
        this.#publish({ error: 'The selected text changed. Save it and review the session again before sending.' })
      }
    })
  }
  getSnapshot = () => this.#state
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #publish(patch: Partial<Snapshot>) {
    if (this.#disposed) return
    this.#state = Object.freeze({ ...this.#state, ...patch })
    for (const listener of this.#listeners) listener()
  }
  #available() { return !this.#disposed && this.#state.busy === null && this.#clock() >= this.#state.cooldownUntil }
  async #run(kind: NonNullable<Snapshot['busy']>, work: (client: HandoffPort, signal: AbortSignal, active: () => boolean) => Promise<boolean>) {
    if (!this.#available() || !this.#client) return false
    const lifecycle = this.#lifecycle
    const active = () => !this.#disposed && lifecycle === this.#lifecycle
    this.#publish({ busy: kind, error: null, message: null })
    try {
      const result = await work(this.#client, this.#lifetime.signal, active)
      if (!active()) return false
      this.#publish({ busy: null })
      return result
    } catch (error) {
      if (!active()) return false
      const issue = error instanceof ConnectError ? error : new ConnectError('network')
      this.#publish({ busy: null, error: messages[issue.kind],
        ...(issue.kind === 'rate' ? { cooldownUntil: this.#clock() + Math.max(1000, issue.retryAfterMs) } : {}) })
      if (issue.kind === 'auth') this.#unauthorized()
      return false
    }
  }
  dismissReview() { ++this.#reviewGeneration; this.#code = ''; this.#publish({ review: null }) }
  lookup(scriptId: string, value: string) {
    if (!this.#available()) return Promise.resolve(false)
    this.dismissReview()
    const generation = this.#reviewGeneration
    return this.#run('lookup', async (client, signal, active) => {
      const script = this.#source.savedScript(scriptId)
      if (!script) throw new ConnectError('conflict')
      const input = sessionInput(value)
      const candidate = await client.lookup(input.code, signal)
      if (!active() || generation !== this.#reviewGeneration) return false
      if (this.#source.savedScript(scriptId) !== script) throw new ConnectError('conflict')
      if (input.id !== null && input.id.toLowerCase() !== candidate.id.toLowerCase()) throw new ConnectError('invalid')
      if (this.#clock() >= Date.parse(candidate.expiresAt)) throw new ConnectError('expired')
      this.#code = input.code
      this.#publish({ review: { candidate, script } })
      return true
    })
  }
  #receipt(receipt: SendReceipt) {
    this.#publish({ receipts: [receipt, ...this.#state.receipts.filter(item => item.id !== receipt.id)].slice(0, 100) })
  }
  send() {
    if (!this.#available()) return Promise.resolve(false)
    const review = this.#state.review
    if (!review || this.#source.savedScript(review.script.id) !== review.script) {
      this.dismissReview(); this.#publish({ error: 'Save the selected text and review this session before sending.' })
      return Promise.resolve(false)
    }
    if (this.#clock() >= Date.parse(review.candidate.expiresAt)) {
      this.dismissReview(); this.#publish({ error: messages.expired }); return Promise.resolve(false)
    }
    const code = this.#code
    return this.#run('send', async (client, signal, active) => {
      const receipt: SendReceipt = { ...review.candidate, scriptId: review.script.id,
        title: review.script.title, version: review.script.version, state: 'sending' }
      this.dismissReview()
      this.#receipt(receipt)
      try {
        const saved = await client.attach(review.candidate, code, review.script.id, review.script.version, signal)
        if (!active()) return false
        this.#receipt({ ...receipt, ...saved, state: 'offered' })
        this.#publish({ message: 'Ready for Live to receive. Only the reviewed saved version was offered; later edits are not included.' })
        return true
      } catch (error) {
        if (!active()) return false
        const kind = error instanceof ConnectError ? error.kind : 'network'
        if (['network', 'cancelled', 'protocol'].includes(kind)) this.#receipt({ ...receipt, state: 'unknown' })
        else this.#publish({ receipts: this.#state.receipts.filter(item => item.id !== receipt.id) })
        throw error
      }
    })
  }
  cancel(id: string) {
    if (!this.#available()) return Promise.resolve(false)
    const receipt = this.#state.receipts.find(item => item.id === id)
    if (!receipt || !['offered', 'unknown'].includes(receipt.state) || this.#clock() >= Date.parse(receipt.expiresAt)) return Promise.resolve(false)
    return this.#run('cancel', async (client, signal, active) => {
      try {
        await client.cancel(id, signal)
        if (!active()) return false
        this.#receipt({ ...receipt, state: 'cancelled' })
        this.#publish({ message: 'Pending transfer cancelled. Text already received by Live cannot be erased from Studio.' })
        return true
      } catch (error) {
        if (!active()) return false
        if (error instanceof ConnectError && ['conflict', 'unavailable', 'expired'].includes(error.kind)) this.#receipt({ ...receipt, state: 'unavailable' })
        else this.#receipt({ ...receipt, state: 'unknown' })
        throw error
      }
    })
  }
  dispose() {
    this.#disposed = true; ++this.#lifecycle; ++this.#reviewGeneration
    this.#lifetime.abort(); this.#client?.close(); this.#client = null; this.#unsubscribe?.(); this.#unsubscribe = undefined; this.#code = ''
    this.#state = initial()
    for (const listener of this.#listeners) listener()
    this.#listeners.clear()
  }
}
