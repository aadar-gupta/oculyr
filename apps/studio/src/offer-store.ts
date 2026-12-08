import { ConnectError, OfferIssueError } from '@oculyr/api-client'
import type { OfferAccountClient, OfferQr } from '@oculyr/api-client'
import type { OfferInfo, Script } from '@oculyr/shared-types'
import { cueLengthIssues, MAX_CUE_CHARACTERS } from '@oculyr/shared-types'

interface SavedSource {
  savedScript(id: string): Script | null
  subscribe(listener: () => void): () => void
}
type Port = Pick<OfferAccountClient, 'issue' | 'status' | 'cancel' | 'close'>
export interface OfferReceipt {
  readonly id: string
  readonly scriptId: string
  readonly title: string
  readonly version: number
  readonly expiresAt: string | null
  readonly state: OfferInfo['state'] | 'unknown'
}
interface Snapshot {
  readonly review: Script | null
  readonly receipts: readonly OfferReceipt[]
  readonly busy: 'issue' | 'status' | 'cancel' | null
  readonly error: string | null
  readonly cooldownUntil: number
}
const initial = (): Snapshot => ({ review: null, receipts: [], busy: null, error: null, cooldownUntil: 0 })
const lengthIssue = `Split lines longer than ${MAX_CUE_CHARACTERS} characters before generating a new Live QR code.`
const errors = {
  auth: 'Your account session could not be verified. Sign in again.',
  invalid: 'Choose a saved cloud text and review it again.',
  forbidden: 'This operation is not permitted for this account.',
  unavailable: 'This offer is unavailable. No cancellation or delivery was confirmed.',
  expired: 'This QR expired. Generate a fresh QR after reviewing the saved text.',
  conflict: 'The saved text changed. Reload and review its saved version again.',
  rate: 'Too many session requests. Wait for the cooldown before trying again.',
  network: 'The outcome is unknown. Check status or cancel the offer before generating another QR.',
  protocol: 'The response could not be validated. Check status or cancel; do not automatically retry.',
  cancelled: 'The request was interrupted. Check status or cancel; no success was confirmed.',
}

export class OfferStore {
  readonly #factory: () => Port
  readonly #source: SavedSource
  readonly #unauthorized: () => void
  readonly #clock: () => number
  readonly #listeners = new Set<() => void>()
  readonly #offers = new Map<string, OfferQr>()
  #client: Port | null = null
  #state = initial()
  #lifetime = new AbortController()
  #generation = 0
  #presentation = 0
  #unsubscribe: (() => void) | undefined
  constructor(factory: () => Port, source: SavedSource, unauthorized: () => void, clock = () => Date.now()) {
    this.#factory = factory; this.#source = source; this.#unauthorized = unauthorized; this.#clock = clock
  }
  start() {
    if (this.#client) return
    this.#client = this.#factory(); this.#lifetime = new AbortController(); ++this.#generation
    this.#unsubscribe = this.#source.subscribe(() => {
      const review = this.#state.review
      if (review && this.#source.savedScript(review.id) !== review) {
        this.#publish({ review: null, error: 'The selected text changed. Save it and review again.' })
      }
    })
  }
  getSnapshot = () => this.#state
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #publish(patch: Partial<Snapshot>) {
    if (!this.#client) return
    this.#state = Object.freeze({ ...this.#state, ...patch })
    for (const listener of this.#listeners) listener()
  }
  #available() { return this.#client !== null && !this.#state.busy && this.#clock() >= this.#state.cooldownUntil }
  review(id: string) {
    if (!this.#available()) return
    const script = this.#source.savedScript(id)
    const error = !script ? errors.conflict : cueLengthIssues(script.cues).length > 0 ? lengthIssue : null
    this.#publish({ review: error ? null : script, error })
  }
  dismissReview() { this.#publish({ review: null }) }
  #receipt(receipt: OfferReceipt) {
    // Never discard an unresolved cancellation target to make space.
    this.#publish({ receipts: [receipt, ...this.#state.receipts.filter(item => item.id !== receipt.id)] })
  }
  async #run(kind: NonNullable<Snapshot['busy']>, work: (client: Port, signal: AbortSignal, active: () => boolean) => Promise<void>) {
    if (!this.#available() || !this.#client) return false
    const generation = this.#generation
    const active = () => this.#client !== null && generation === this.#generation
    this.#publish({ busy: kind, error: null })
    try {
      await work(this.#client, this.#lifetime.signal, active)
      if (!active()) return false
      this.#publish({ busy: null }); return true
    } catch (error) {
      if (!active()) return false
      const issue = error instanceof ConnectError ? error : new ConnectError('network')
      this.#publish({ busy: null, error: errors[issue.kind],
        ...(issue.kind === 'rate' ? { cooldownUntil: this.#clock() + Math.max(1000, issue.retryAfterMs) } : {}) })
      if (issue.kind === 'auth') this.#unauthorized()
      return false
    }
  }
  issue() {
    if (!this.#available()) return Promise.resolve(false)
    const script = this.#state.review
    if (!script || this.#source.savedScript(script.id) !== script) {
      this.#publish({ review: null, error: !script && this.#state.error === lengthIssue ? lengthIssue : errors.conflict })
      return Promise.resolve(false)
    }
    if (cueLengthIssues(script.cues).length > 0) {
      this.#publish({ review: null, error: lengthIssue }); return Promise.resolve(false)
    }
    if (this.#state.receipts.length >= 100) {
      this.#publish({ error: 'Session receipt limit reached for this sign-in. Cancel unresolved offers before signing in again.' })
      return Promise.resolve(false)
    }
    this.dismissReview()
    const presentation = this.#presentation
    return this.#run('issue', async (client, signal, active) => {
      if (this.#source.savedScript(script.id) !== script) throw new ConnectError('conflict')
      if (cueLengthIssues(script.cues).length > 0) throw new ConnectError('invalid')
      try {
        const offer = await client.issue(script.id, script.version, signal)
        if (!active()) { offer.dispose(); return }
        if (presentation === this.#presentation) this.#offers.set(offer.info.id, offer)
        else offer.dispose()
        this.#receipt({ ...offer.info, title: script.title })
      } catch (error) {
        if (active() && error instanceof OfferIssueError && ['network', 'cancelled', 'protocol'].includes(error.kind)) {
          this.#receipt({ id: error.offerId, scriptId: script.id, title: script.title, version: script.version, expiresAt: null, state: 'unknown' })
        }
        throw error
      }
    })
  }
  /** Only the local canvas renderer may consume this private payload. */
  qrPayload(id: string) { return this.#offers.get(id)?.qrPayload ?? null }
  forgetQrs() {
    ++this.#presentation
    for (const offer of this.#offers.values()) offer.dispose()
    this.#offers.clear()
  }
  expire() {
    for (const receipt of this.#state.receipts) {
      if (receipt.state === 'ready' && receipt.expiresAt && this.#clock() >= Date.parse(receipt.expiresAt)) {
        this.#offers.get(receipt.id)?.dispose(); this.#offers.delete(receipt.id)
        this.#receipt({ ...receipt, state: 'expired' })
      }
    }
  }
  manage(id: string, action: 'status' | 'cancel') {
    const receipt = this.#state.receipts.find(item => item.id === id)
    if (!receipt || !['ready', 'unknown'].includes(receipt.state)) return Promise.resolve(false)
    return this.#run(action, async (client, signal, active) => {
      const info = await client[action](id, signal)
      if (!active()) return
      if (info.scriptId !== receipt.scriptId || info.version !== receipt.version
        || (receipt.expiresAt !== null && info.expiresAt !== receipt.expiresAt)) throw new ConnectError('protocol')
      if (info.state !== 'ready') { this.#offers.get(id)?.dispose(); this.#offers.delete(id) }
      this.#receipt({ ...info, title: receipt.title })
    })
  }
  dispose() {
    ++this.#generation; this.#lifetime.abort(); this.forgetQrs(); this.#client?.close(); this.#client = null
    this.#unsubscribe?.(); this.#unsubscribe = undefined; this.#state = initial()
    for (const listener of this.#listeners) listener()
  }
}
