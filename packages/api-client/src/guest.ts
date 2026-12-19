import { CONNECT_PAIRING_TTL_MS, GUEST_CAPABILITY_PREFIX, GUEST_RETENTION_MS, normalizeSessionCode, parseGuestText, parseRecord } from '@oculyr/shared-types'
import type { GuestText, HandoffCandidate } from '@oculyr/shared-types'
import { ConnectError, ConnectHttp, decoded } from './connect-http.js'
import type { ConnectOptions } from './connect-http.js'
import { randomProof } from './connect-secrets.js'
import { timestamp, uuid } from './mapping.js'

type GuestState = 'unknown' | 'ready' | 'consumed' | 'cancelled' | 'expired' | 'unavailable'
export interface GuestDeliveryInfo {
  readonly id: string
  readonly expiresAt: string
  readonly state: GuestState
}
function input<T>(read: () => T): T {
  try { return read() } catch { throw new ConnectError('invalid') }
}
function exact(value: unknown, keys: string[]) {
  const row = parseRecord(value, 'guest response')
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) throw new Error()
  return row
}
function candidate(value: unknown): HandoffCandidate {
  const row = exact(value, ['id', 'expiresAt'])
  return Object.freeze({ id: uuid(row.id).toLowerCase(), expiresAt: timestamp(row.expiresAt) })
}
function metadata(value: unknown): GuestDeliveryInfo {
  const row = exact(value, ['id', 'expiresAt', 'state'])
  if (!['ready', 'consumed', 'cancelled', 'expired'].includes(String(row.state))) throw new Error()
  return Object.freeze({ id: uuid(row.id).toLowerCase(), expiresAt: timestamp(row.expiresAt), state: row.state as GuestState })
}
async function managementHash(proof: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('guest-sender:v1:' + proof))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Public serialization contains no capability or text; keep the object in memory only. */
export class GuestDelivery {
  readonly #http: ConnectHttp
  readonly #forget: () => void
  readonly #lifetime = new AbortController()
  #info: GuestDeliveryInfo
  #proof: string | null
  #timer: ReturnType<typeof setTimeout> | undefined
  #busy = false
  constructor(http: ConnectHttp, target: HandoffCandidate, proof: string, forget: () => void) {
    this.#http = http; this.#proof = proof; this.#forget = forget
    this.#info = Object.freeze({ ...target, state: 'unknown' })
    // Management can resolve consumed vs expired after receive-code expiry.
    // That deadline alone is never treated as evidence of cancellation/deletion.
    const remaining = Math.min(GUEST_RETENTION_MS, Math.max(0,
      Date.parse(target.expiresAt) - CONNECT_PAIRING_TTL_MS + GUEST_RETENTION_MS - Date.now()))
    this.#timer = setTimeout(() => this.close(), remaining)
  }
  get info() { return this.#info }
  attached(value: unknown) {
    const info = decoded(() => metadata(value))
    if (info.state !== 'ready') throw new ConnectError('protocol')
    this.#accept(info)
  }
  #accept(info: GuestDeliveryInfo) {
    if (this.#proof === null) throw new ConnectError('cancelled')
    if (info.id !== this.#info.id || Date.parse(info.expiresAt) !== Date.parse(this.#info.expiresAt)) throw new ConnectError('protocol')
    this.#info = info
    if (info.state !== 'ready') this.close()
  }
  unavailable() {
    this.#info = Object.freeze({ ...this.#info, state: 'unavailable' })
    this.close()
  }
  async #manage(action: 'status' | 'cancel', signal?: AbortSignal) {
    if (this.#proof === null) throw new ConnectError('cancelled')
    if (this.#busy) throw new ConnectError('conflict')
    this.#busy = true
    try {
      const result = await this.#http.request(false, `/guest-handoffs/${this.#info.id}/${action}`,
        { proof: this.#proof }, null, signal, this.#lifetime.signal)
      const info = decoded(() => metadata(result))
      if (action === 'cancel' && info.state === 'ready') throw new ConnectError('protocol')
      this.#accept(info)
      return this.#info
    } catch (error) {
      // A timed-out attach may not have entered SQL yet. On a provisional receipt,
      // an unavailable read cannot prove that this delayed write will never commit.
      if (error instanceof ConnectError && error.kind === 'unavailable' && this.#info.state !== 'unknown') this.unavailable()
      throw error
    } finally { this.#busy = false }
  }
  status(signal?: AbortSignal) { return this.#manage('status', signal) }
  cancel(signal?: AbortSignal) { return this.#manage('cancel', signal) }
  close() {
    this.#proof = null
    clearTimeout(this.#timer); this.#timer = undefined
    this.#lifetime.abort()
    this.#forget()
  }
}

/** Uncertainty retains only a memory-owned management object, never the draft or secret as an error field. */
export class GuestAttachError extends ConnectError {
  constructor(error: ConnectError, readonly delivery: GuestDelivery) {
    super(error.kind, error.retryAfterMs); this.name = 'GuestAttachError'
  }
}

export class GuestHandoffClient {
  readonly #http: ConnectHttp
  readonly #lifetime = new AbortController()
  readonly #attempted = new Set<string>()
  readonly #deliveries = new Map<string, GuestDelivery>()
  readonly #expiries = new Map<string, string>()
  #closed = false
  constructor(options: ConnectOptions) { this.#http = new ConnectHttp(options) }
  #check(signal?: AbortSignal) {
    if (this.#closed || signal?.aborted) throw new ConnectError('cancelled')
  }
  async policy(signal?: AbortSignal) {
    this.#check(signal)
    const result = await this.#http.request(false, '/guest-handoffs/policy', {}, null, signal, this.#lifetime.signal)
    this.#check(signal)
    return decoded(() => {
      const row = exact(result, ['available', 'retentionMs', 'receiveWindowMs'])
      if (typeof row.available !== 'boolean' || row.retentionMs !== GUEST_RETENTION_MS ||
        row.receiveWindowMs !== CONNECT_PAIRING_TTL_MS) throw new Error()
      return Object.freeze({ available: row.available, retentionMs: GUEST_RETENTION_MS, receiveWindowMs: CONNECT_PAIRING_TTL_MS })
    })
  }
  #remember(target: HandoffCandidate) {
    const before = this.#expiries.get(target.id)
    if (before !== undefined && Date.parse(before) !== Date.parse(target.expiresAt)) throw new ConnectError('protocol')
    this.#expiries.delete(target.id); this.#expiries.set(target.id, target.expiresAt)
    if (this.#expiries.size > 256) this.#expiries.delete(this.#expiries.keys().next().value!)
    return target
  }
  async lookup(displayedCode: string, signal?: AbortSignal) {
    this.#check(signal)
    const code = input(() => normalizeSessionCode(displayedCode))
    const result = await this.#http.request(false, '/guest-handoffs/lookup', { code }, null, signal, this.#lifetime.signal)
    this.#check(signal)
    return decoded(() => this.#remember(candidate(result)))
  }
  async attach(target: HandoffCandidate, displayedCode: string, text: GuestText, signal?: AbortSignal): Promise<GuestDelivery> {
    this.#check(signal)
    const captured = input(() => ({
      target: this.#remember(candidate(target)), code: normalizeSessionCode(displayedCode), text: parseGuestText(text),
    }))
    if (Date.parse(captured.target.expiresAt) <= Date.now()) throw new ConnectError('expired')
    if (this.#attempted.has(captured.target.id) || this.#attempted.size >= 1000 || this.#deliveries.size >= 100) {
      throw new ConnectError('conflict')
    }
    // Reserve before the first await, not after a response or only after success.
    this.#attempted.add(captured.target.id)
    const id = captured.target.id
    const proof = GUEST_CAPABILITY_PREFIX + randomProof()
    const delivery = new GuestDelivery(this.#http, captured.target, proof, () => { this.#deliveries.delete(id) })
    this.#deliveries.set(captured.target.id, delivery)
    let dispatched = false
    try {
      const senderHash = await managementHash(proof)
      this.#check(signal)
      if (Date.parse(captured.target.expiresAt) <= Date.now()) throw new ConnectError('expired')
      dispatched = true
      const result = await this.#http.guestAttach({
        id: captured.target.id, code: captured.code, senderHash, text: captured.text,
      }, signal, this.#lifetime.signal)
      this.#check(signal)
      delivery.attached(result)
      return delivery
    } catch (error) {
      const issue = error instanceof ConnectError ? error : new ConnectError('network')
      if (!dispatched || ['auth', 'forbidden', 'invalid', 'unavailable', 'conflict', 'expired', 'rate'].includes(issue.kind)) {
        delivery.unavailable()
      }
      if (!dispatched) throw issue
      throw new GuestAttachError(issue, delivery)
    }
  }
  close() {
    this.#closed = true; this.#lifetime.abort()
    for (const delivery of this.#deliveries.values()) delivery.close()
    this.#deliveries.clear(); this.#expiries.clear(); this.#attempted.clear()
  }
}
