import { ConnectError, cueRows, scriptPatch, timestamp, uuid } from '@oculyr/api-client'
import type { HandoffAccountClient } from '@oculyr/api-client'
import { cueLengthIssues, MAX_CUE_CHARACTERS, normalizeSessionCode, parseScript } from '@oculyr/shared-types'
import type { HandoffCandidate, HandoffManagementStatus, Script } from '@oculyr/shared-types'

export interface SendSource {
  readonly owner: string
  getSnapshot(): { readonly workspace: { readonly scripts: readonly Script[] }; readonly blocked: boolean }
  savedScript(id: string): Script | null
  saveText(id: string): Promise<void>
  textStatus(id: string): 'dirty' | 'saving' | 'saved' | 'error' | 'loading'
  subscribe(listener: () => void): () => void
}
type Port = Pick<HandoffAccountClient, 'lookup' | 'attach' | 'status' | 'cancel' | 'close'>
export interface SendReceipt {
  readonly id: string
  readonly scriptId: string
  readonly title: string
  readonly version: number
  readonly expiresAt: string
  readonly state: HandoffManagementStatus['state'] | 'unknown'
}
export interface SendSnapshot {
  readonly receipts: readonly SendReceipt[]
  readonly busy: 'save' | 'lookup' | 'send' | 'status' | 'cancel' | null
  readonly error: string | null
  readonly notice: string | null
  readonly cooldownUntil: number
  readonly savedVersion: number | null
}
interface Operation {
  readonly generation: number
  readonly presentation: number
  readonly controller: AbortController
  dispatched: boolean
  changed: boolean
  checkSource?: () => boolean
}
const initial = (): SendSnapshot => Object.freeze({
  receipts: Object.freeze([]), busy: null, error: null, notice: null, cooldownUntil: 0, savedVersion: null,
})
const signature = (script: Script) => JSON.stringify([script.id, script.ownerId, scriptPatch(script), cueRows(script.cues)])
const changed = 'The selected text changed. Review its current edits and send again.'
const unsaved = 'The selected text was not saved. Resolve its save error or conflict before sending.'
class SendIssue extends Error {}
const errors = {
  auth: 'Your account session could not be verified. Sign in again.',
  forbidden: 'This operation is not permitted for this account.',
  invalid: 'Enter the nine-character letters-and-numbers code displayed in Live.',
  unavailable: 'This session is unavailable. Start a fresh session in Live.',
  expired: 'The session expired. Start a fresh session in Live.',
  conflict: 'The session or saved text changed. Check status or start a fresh session.',
  rate: 'Too many session requests. Wait before trying again.',
  network: 'The outcome could not be confirmed. Check the retained session status; do not resend automatically.',
  protocol: 'The response could not be validated. Check session status; no delivery or cancellation was confirmed.',
  cancelled: 'The operation was interrupted. No delivery or cancellation was confirmed.',
}

/** Effect-owned, account-bound memory only. Construction performs no work. */
export class SendStore {
  readonly #factory: () => Port
  readonly #source: SendSource
  readonly #owner: string
  readonly #unauthorized: () => void
  readonly #clock: () => number
  readonly #listeners = new Set<() => void>()
  readonly #attempted = new Set<string>()
  #client: Port | null = null
  #state = initial()
  #operation: Operation | null = null
  #generation = 0
  #presentation = 0
  #unsubscribe: (() => void) | undefined
  constructor(factory: () => Port, source: SendSource, unauthorized: () => void, clock = () => Date.now()) {
    this.#factory = factory; this.#source = source; this.#owner = source.owner
    this.#unauthorized = unauthorized; this.#clock = clock
  }
  getSnapshot = () => this.#state
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  start() {
    if (this.#client) return
    this.#client = this.#factory(); ++this.#generation
    this.#unsubscribe = this.#source.subscribe(() => {
      const operation = this.#operation
      if (operation?.checkSource && !operation.dispatched && !operation.checkSource()) {
        operation.changed = true
        operation.controller.abort()
      }
    })
  }
  #publish(patch: Partial<SendSnapshot>) {
    if (!this.#client) return
    this.#state = Object.freeze({ ...this.#state, ...patch })
    for (const listener of this.#listeners) listener()
  }
  #alive(operation: Operation) { return this.#client !== null && operation.generation === this.#generation }
  #available() {
    const now = this.#clock()
    return this.#client !== null && this.#operation === null && Number.isFinite(now) && now >= this.#state.cooldownUntil
  }
  #assert(operation: Operation) {
    if (!this.#alive(operation)) throw new ConnectError('cancelled')
    if (operation.changed || (operation.checkSource && !operation.checkSource())) throw new SendIssue(changed)
    if (operation.presentation !== this.#presentation || operation.controller.signal.aborted) throw new ConnectError('cancelled')
  }
  #stage(operation: Operation, busy: SendSnapshot['busy']) {
    if (this.#alive(operation) && operation.presentation === this.#presentation) this.#publish({ busy })
  }
  #receipt(value: SendReceipt) {
    this.#publish({ receipts: Object.freeze([Object.freeze(value), ...this.#state.receipts.filter(item => item.id !== value.id)]) })
  }
  #finished(id: string, notice: string, operation: Operation) {
    this.#publish({ receipts: Object.freeze(this.#state.receipts.filter(item => item.id !== id)),
      ...(operation.presentation === this.#presentation ? { notice } : {}) })
  }
  async #run(busy: NonNullable<SendSnapshot['busy']>, work: (client: Port, operation: Operation) => Promise<void>, checkSource?: () => boolean) {
    if (!this.#available() || !this.#client) return false
    const client = this.#client
    const operation: Operation = { generation: this.#generation, presentation: this.#presentation,
      controller: new AbortController(), dispatched: false, changed: false, ...(checkSource ? { checkSource } : {}) }
    // Reserve before notifying listeners, including reentrant/double activation.
    this.#operation = operation
    this.#publish({ busy, error: null, notice: null, ...(busy === 'save' ? { savedVersion: null } : {}) })
    try {
      this.#assert(operation)
      await work(client, operation)
      return this.#alive(operation) && operation.presentation === this.#presentation
    } catch (error) {
      if (!this.#alive(operation)) return false
      const issue = error instanceof ConnectError ? error : new ConnectError('network')
      if (issue.kind === 'rate') {
        const delay = Number.isFinite(issue.retryAfterMs) ? Math.min(600_000, Math.max(1000, issue.retryAfterMs)) : 1000
        this.#publish({ cooldownUntil: Math.max(this.#state.cooldownUntil, this.#clock() + delay) })
      }
      if (operation.presentation === this.#presentation) {
        this.#publish({ error: operation.changed ? changed : error instanceof SendIssue ? error.message : errors[issue.kind] })
      }
      if (issue.kind === 'auth') this.#unauthorized()
      return false
    } finally {
      operation.controller.abort()
      if (this.#operation === operation) {
        this.#operation = null
        this.#publish({ busy: null })
      }
    }
  }
  #draft(id: string) {
    if (this.#source.owner !== this.#owner || this.#source.getSnapshot().blocked) return null
    const value = this.#source.getSnapshot().workspace.scripts.find(script => script.id === id)
    if (!value || value.ownerId !== this.#owner) return null
    return parseScript(value)
  }
  /** Event-driven wait also handles saveText returning early while an older save is active. */
  #settled(id: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new ConnectError('cancelled'))
    if (this.#source.textStatus(id) !== 'saving') return Promise.resolve()
    return new Promise((resolve, reject) => {
      let unsubscribe = () => {}
      let done = false
      const finish = (error?: Error) => {
        if (done) return
        done = true; clearTimeout(timer); unsubscribe(); signal.removeEventListener('abort', aborted)
        if (error) reject(error); else resolve()
      }
      const aborted = () => finish(new ConnectError('cancelled'))
      const check = () => { if (this.#source.textStatus(id) !== 'saving') finish() }
      const timer = setTimeout(() => finish(new SendIssue(unsaved)), 30_000)
      signal.addEventListener('abort', aborted, { once: true })
      unsubscribe = this.#source.subscribe(check)
      if (done) unsubscribe()
      if (signal.aborted) aborted(); else check()
    })
  }
  send(scriptId: string, displayedCode: string): Promise<boolean> {
    if (!this.#available()) return Promise.resolve(false)
    if (this.#state.receipts.some(receipt => receipt.scriptId === scriptId)) {
      this.#publish({ error: 'Check or cancel this text’s current delivery before sending another.' })
      return Promise.resolve(false)
    }
    let code: string
    let captured: Script
    let content: string
    try {
      code = normalizeSessionCode(displayedCode)
      uuid(scriptId)
      const draft = this.#draft(scriptId)
      if (!draft) throw new SendIssue(unsaved)
      captured = draft; content = signature(captured)
    } catch {
      this.#publish({ error: 'Choose your cloud text and enter Live’s nine-character letters-and-numbers code.', savedVersion: null })
      return Promise.resolve(false)
    }
    if (this.#attempted.size >= 1000) {
      this.#publish({ error: 'Session attempt limit reached for this sign-in. Sign in again before starting another send.' })
      return Promise.resolve(false)
    }
    if (this.#state.receipts.length >= 100) {
      this.#publish({ error: 'Session receipt limit reached for this sign-in. Keep unresolved receipts for status or cancellation.' })
      return Promise.resolve(false)
    }
    const checkSource = () => {
      try { const current = this.#draft(scriptId); return !!current && signature(current) === content }
      catch { return false }
    }
    return this.#run('save', async (client, operation) => {
      this.#assert(operation)
      const older = this.#source.textStatus(scriptId) === 'saving'
      await this.#source.saveText(scriptId)
      await this.#settled(scriptId, operation.controller.signal)
      this.#assert(operation)
      if (older && this.#source.textStatus(scriptId) === 'dirty') {
        await this.#source.saveText(scriptId)
        await this.#settled(scriptId, operation.controller.signal)
        this.#assert(operation)
      }
      const acknowledged = this.#source.savedScript(scriptId)
      if (this.#source.textStatus(scriptId) !== 'saved' || !acknowledged ||
        signature(acknowledged) !== content || !Number.isSafeInteger(acknowledged.version) || acknowledged.version < 1) throw new SendIssue(unsaved)
      const version = acknowledged.version
      this.#publish({ savedVersion: version })
      if (cueLengthIssues(acknowledged.cues).length) {
        throw new SendIssue(`Text saved. Split lines longer than ${MAX_CUE_CHARACTERS} characters before sending to Live.`)
      }
      const recheck = () => {
        this.#assert(operation)
        const saved = this.#source.savedScript(scriptId)
        if (this.#source.textStatus(scriptId) !== 'saved' || !saved || saved.version !== version ||
          signature(saved) !== content) throw new SendIssue(changed)
      }
      this.#stage(operation, 'lookup'); recheck()
      const candidate = await client.lookup(code, operation.controller.signal)
      recheck()
      const target: HandoffCandidate = { id: uuid(candidate.id), expiresAt: timestamp(candidate.expiresAt) }
      if (Date.parse(target.expiresAt) <= this.#clock()) throw new ConnectError('expired')
      if (this.#attempted.has(target.id)) throw new SendIssue('This session was already attempted. Check its status or start a fresh session in Live.')
      this.#stage(operation, 'send'); recheck()
      if (Date.parse(target.expiresAt) <= this.#clock()) throw new ConnectError('expired')
      const receipt: SendReceipt = { ...target, scriptId, title: captured.title, version, state: 'unknown' }
      this.#attempted.add(target.id); operation.dispatched = true
      try {
        const pending = client.attach(target, code, scriptId, version, operation.controller.signal)
        if (this.#alive(operation)) this.#receipt(receipt)
        const attached = await pending
        if (!this.#alive(operation)) return
        if (attached.id !== target.id || attached.scriptId !== scriptId || attached.version !== version ||
          Date.parse(timestamp(attached.expiresAt)) !== Date.parse(target.expiresAt)) throw new ConnectError('protocol')
        this.#receipt({ ...receipt, state: 'ready' })
      } catch (error) {
        if (this.#alive(operation)) {
          if (error instanceof ConnectError && ['invalid', 'forbidden', 'unavailable', 'expired', 'conflict', 'rate', 'auth'].includes(error.kind)) {
            // A definite rejection did not attach. Its provisional target cannot be
            // owner-managed; retain only the attempted-ID guard, never replay it.
            this.#publish({ receipts: Object.freeze(this.#state.receipts.filter(item => item.id !== receipt.id)) })
          } else this.#receipt(receipt)
        }
        throw error
      }
    }, checkSource)
  }
  manage(id: string, action: 'status' | 'cancel'): Promise<boolean> {
    const receipt = this.#state.receipts.find(value => value.id === id)
    if (!receipt || !['ready', 'unknown'].includes(receipt.state)) return Promise.resolve(false)
    return this.#run(action, async (client, operation) => {
      const readStatus = async () => {
        const info = await client.status(id, operation.controller.signal)
        if (!this.#alive(operation)) return
        if (info.id !== receipt.id || Date.parse(timestamp(info.expiresAt)) !== Date.parse(receipt.expiresAt) ||
          !['ready', 'consumed', 'cancelled', 'expired'].includes(info.state)) throw new ConnectError('protocol')
        if (info.state === 'ready') this.#receipt({ ...receipt, state: 'ready' })
        else this.#finished(id, info.state === 'consumed'
          ? 'Delivery consumed. Playback is not confirmed; end downloaded text in Live.'
          : info.state === 'cancelled' ? 'Delivery cancelled.' : 'Receive window expired.', operation)
      }
      try {
        if (action === 'status') { await readStatus(); return }
        operation.dispatched = true
        try {
          await client.cancel(id, operation.controller.signal)
          if (this.#alive(operation)) this.#finished(id, 'Delivery cancelled.', operation)
        } catch (error) {
          if (!this.#alive(operation)) return
          this.#receipt({ ...receipt, state: 'unknown' })
          if (error instanceof ConnectError && error.kind === 'conflict') await readStatus()
          else throw error
        }
      } catch (error) {
        if (!this.#alive(operation)) return
        if (error instanceof ConnectError && error.kind === 'unavailable') {
          this.#finished(id, 'Delivery is no longer pending. Receipt and playback were not confirmed.', operation)
        }
        else throw error
      }
    })
  }
  /** Clear popup/route presentation, not cancellation authority for an in-flight write. */
  dismiss() {
    ++this.#presentation
    if (this.#operation && !this.#operation.dispatched) this.#operation.controller.abort()
    this.#publish({ error: null, notice: null, savedVersion: null })
  }
  interruptBeforeAttach() {
    const operation = this.#operation
    if (operation?.checkSource && !operation.dispatched) operation.controller.abort()
  }
  expire() {
    for (const receipt of this.#state.receipts) {
      // Deadline alone cannot distinguish expired from already consumed offline.
      if (receipt.state === 'ready' && this.#clock() >= Date.parse(receipt.expiresAt)) this.#receipt({ ...receipt, state: 'unknown' })
    }
  }
  dispose() {
    ++this.#generation; ++this.#presentation
    this.#operation?.controller.abort(); this.#operation = null
    this.#unsubscribe?.(); this.#unsubscribe = undefined
    this.#client?.close(); this.#client = null
    this.#attempted.clear(); this.#state = initial()
    for (const listener of this.#listeners) listener()
  }
}
