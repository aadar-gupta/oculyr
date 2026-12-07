import { OFFER_CAPABILITY_PREFIX, OFFER_TTL_MS, parseIndex, parseRecord } from '@oculyr/shared-types'
import type { OfferInfo } from '@oculyr/shared-types'
import { AccountHttp, ConnectError, ConnectHttp, decoded } from './connect-http.js'
import type { ConnectOptions } from './connect-http.js'
import { randomProof } from './connect-secrets.js'
import { LoadedSession } from './handoff.js'
import { readScript, timestamp, uuid } from './mapping.js'

const canonical = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/
function input<T>(read: () => T) { try { return read() } catch { throw new ConnectError('invalid') } }
function identity(value: unknown) { return uuid(value).toLowerCase() }
function metadata(value: unknown): OfferInfo {
  const row = parseRecord(value, 'offer metadata')
  if (!['ready', 'claimed', 'cancelled', 'expired'].includes(String(row.state))) throw new Error('Invalid offer state')
  return Object.freeze({ id: identity(row.id), scriptId: identity(row.scriptId), version: parseIndex(row.version, 'version'),
    expiresAt: timestamp(row.expiresAt), state: row.state as OfferInfo['state'] })
}
function readPayload(value: string) {
  if (typeof value !== 'string' || value.length > 180) throw new Error('Invalid QR')
  const parts = value.split(':')
  const capability = parts[3]
  if (parts.length !== 4 || parts[0] !== 'oculyr-text' || parts[1] !== '1'
    || !capability?.startsWith(OFFER_CAPABILITY_PREFIX)
    || !canonical.test(capability.slice(OFFER_CAPABILITY_PREFIX.length))) throw new Error('Invalid QR')
  return { id: identity(parts[2]), capability }
}
/** Validate without returning the private capability to ordinary UI metadata. */
export function offerQrIdentity(payload: string) { return input(() => readPayload(payload).id) }
async function claimHash(capability: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('offer-claim:v1:' + capability))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Only the safe offer identity is attached to an uncertain issuance error. */
export class OfferIssueError extends ConnectError {
  readonly offerId: string
  constructor(error: ConnectError, offerId: string) {
    super(error.kind, error.retryAfterMs); this.name = 'OfferIssueError'; this.offerId = offerId
  }
}

/** This QR is a one-snapshot bearer capability. Never log, persist or capture it. */
export class OfferQr {
  #info: OfferInfo
  #capability: string | null
  #timer: ReturnType<typeof setTimeout> | undefined
  readonly #deadline: number
  readonly #forget: () => void
  constructor(info: OfferInfo, capability: string, forget: () => void = () => {}) {
    this.#info = info; this.#capability = capability; this.#forget = forget
    const remaining = Math.min(OFFER_TTL_MS, Math.max(0, Date.parse(info.expiresAt) - Date.now()))
    this.#deadline = performance.now() + remaining
    this.#timer = setTimeout(() => this.dispose(), remaining)
  }
  get info() { return this.#info }
  get qrPayload(): string | null {
    if (Date.now() >= Date.parse(this.#info.expiresAt) || performance.now() >= this.#deadline) this.dispose()
    return this.#capability === null ? null : `oculyr-text:1:${this.#info.id}:${this.#capability}`
  }
  reconcile(info: OfferInfo) {
    if (info.id !== this.#info.id || info.scriptId !== this.#info.scriptId || info.version !== this.#info.version
      || info.expiresAt !== this.#info.expiresAt) throw new ConnectError('protocol')
    this.#info = info
    if (info.state !== 'ready') this.dispose()
  }
  /** Forgetting/hiding a local copy is not server cancellation or offline recall. */
  dispose() {
    this.#capability = null
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#forget()
  }
}

export class OfferAccountClient {
  readonly #http: AccountHttp
  readonly #offers = new Map<string, OfferQr>()
  #closed = false
  #generation = 0
  constructor(options: ConnectOptions, owner: string, verifiedToken: () => string | null | Promise<string | null>) {
    this.#http = new AccountHttp(options, owner, verifiedToken)
  }
  async issue(scriptId: string, expectedVersion: number, signal?: AbortSignal): Promise<OfferQr> {
    if (this.#closed || signal?.aborted) throw new ConnectError('cancelled')
    const body = input(() => {
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw new Error()
      return { id: crypto.randomUUID(), scriptId: identity(scriptId), expectedVersion, claimHash: '' }
    })
    const generation = this.#generation
    const capability = OFFER_CAPABILITY_PREFIX + randomProof()
    try {
      body.claimHash = await claimHash(capability)
      if (this.#closed || generation !== this.#generation) throw new ConnectError('cancelled')
      const result = await this.#http.request('/offers', body, signal)
      if (this.#closed || generation !== this.#generation) throw new ConnectError('cancelled')
      const info = decoded(() => metadata(result))
      if (info.id !== body.id || info.scriptId !== body.scriptId || info.version !== body.expectedVersion || info.state !== 'ready') throw new ConnectError('protocol')
      const offer = new OfferQr(info, capability, () => { this.#offers.delete(body.id) })
      this.#offers.set(info.id, offer)
      return offer
    } catch (error) {
      throw new OfferIssueError(error instanceof ConnectError ? error : new ConnectError('network'), body.id)
    }
  }
  async #manage(id: string, action: 'status' | 'cancel', signal?: AbortSignal) {
    if (this.#closed) throw new ConnectError('cancelled')
    const expected = input(() => identity(id))
    const generation = this.#generation
    const result = await this.#http.request(`/offers/${expected}/${action}`, {}, signal)
    if (this.#closed || generation !== this.#generation) throw new ConnectError('cancelled')
    const info = decoded(() => metadata(result))
    if (info.id !== expected || (action === 'cancel' && info.state === 'ready')) throw new ConnectError('protocol')
    this.#offers.get(expected)?.reconcile(info)
    return info
  }
  status(id: string, signal?: AbortSignal) { return this.#manage(id, 'status', signal) }
  /** Returns the actual terminal state, which may already be claimed or expired. */
  cancel(id: string, signal?: AbortSignal) { return this.#manage(id, 'cancel', signal) }
  close() {
    this.#closed = true; ++this.#generation; this.#http.close()
    for (const offer of this.#offers.values()) offer.dispose()
    this.#offers.clear()
  }
}

export class OfferClaimClient {
  readonly #http: ConnectHttp
  readonly #lifetime = new AbortController()
  readonly #attempted = new Set<string>()
  #closed = false
  constructor(options: ConnectOptions) { this.#http = new ConnectHttp(options) }
  async claim(qrPayload: string, signal?: AbortSignal): Promise<LoadedSession> {
    if (this.#closed) throw new ConnectError('cancelled')
    const payload = input(() => readPayload(qrPayload))
    if (this.#attempted.has(payload.id) || this.#attempted.size >= 1000) throw new ConnectError('conflict')
    // Reserve before dispatch, including uncertain or non-successful responses.
    this.#attempted.add(payload.id)
    try {
      const result = await this.#http.request(false, `/offers/${payload.id}/claim`,
        { capability: payload.capability }, null, signal, this.#lifetime.signal)
      if (this.#closed) throw new ConnectError('cancelled')
      return decoded(() => {
        const row = parseRecord(result, 'offered snapshot')
        if (identity(row.requestId) !== payload.id || !Array.isArray(row.cues) || row.cues.length > 5000) throw new Error('Invalid snapshot')
        const script = parseRecord(row.script, 'script')
        return new LoadedSession(payload.id, readScript(script, row.cues, uuid(script.owner_id)))
      })
    } finally { payload.capability = '' }
  }
  close() { this.#closed = true; this.#lifetime.abort(); this.#attempted.clear() }
}
