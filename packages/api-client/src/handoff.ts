import { CONNECT_PAIRING_TTL_MS, CONNECT_POLL_MS, parseIndex, parseRecord } from '@oculyr/shared-types'
import type { HandoffCandidate, HandoffReceipt, HandoffStatus, HandoffTicket, Script } from '@oculyr/shared-types'
import { AccountHttp, ConnectError, ConnectHttp, decoded } from './connect-http.js'
import type { ConnectOptions } from './connect-http.js'
import { delay, proofSecret } from './connect-secrets.js'
import { code, ticket as readTicket } from './connect-shapes.js'
import { readScript, timestamp, uuid } from './mapping.js'

function input<T>(read: () => T) { try { return read() } catch { throw new ConnectError('invalid') } }
function candidate(value: unknown): HandoffCandidate {
  const row = parseRecord(value, 'handoff')
  return Object.freeze({ id: uuid(row.id), expiresAt: timestamp(row.expiresAt) })
}
function cancelled(value: unknown) {
  if (parseRecord(value, 'cancellation').status !== 'cancelled') throw new Error('Invalid cancellation')
}
/** This payload is a public request locator, never a proof, bearer, or arbitrary URL. */
export function handoffQrPayload(request: Pick<HandoffTicket, 'id' | 'code'>) {
  return input(() => `oculyr-session:1:${uuid(request.id)}:${code(request.code)}`)
}
export function readHandoffQrPayload(value: string) {
  return input(() => {
    const parts = value.split(':')
    if (parts.length !== 4 || parts[0] !== 'oculyr-session' || parts[1] !== '1') throw new Error()
    return Object.freeze({ id: uuid(parts[2]), code: code(parts[3]) })
  })
}

export class HandoffAccountClient {
  readonly #http: AccountHttp
  constructor(options: ConnectOptions, owner: string, verifiedToken: () => string | null | Promise<string | null>) {
    this.#http = new AccountHttp(options, owner, verifiedToken)
  }
  close() { this.#http.close() }
  async lookup(displayedCode: string, signal?: AbortSignal): Promise<HandoffCandidate> {
    const result = await this.#http.request('/handoffs/lookup', { code: input(() => code(displayedCode)) }, signal)
    return decoded(() => candidate(result))
  }
  async attach(request: HandoffCandidate, displayedCode: string, scriptId: string, expectedVersion: number, signal?: AbortSignal): Promise<HandoffReceipt> {
    const body = input(() => ({ id: uuid(request.id), code: code(displayedCode), scriptId: uuid(scriptId),
      expectedVersion: parseIndex(expectedVersion, 'version') }))
    const result = await this.#http.request('/handoffs/attach', body, signal)
    return decoded(() => {
      const row = parseRecord(result, 'receipt')
      const response = { ...candidate(row), scriptId: uuid(row.scriptId), version: parseIndex(row.version, 'version') }
      if (response.id !== body.id || response.scriptId !== body.scriptId || response.version !== body.expectedVersion) throw new Error('Unexpected receipt')
      return Object.freeze(response)
    })
  }
  async cancel(requestId: string, signal?: AbortSignal) {
    const result = await this.#http.request('/handoffs/' + input(() => uuid(requestId)) + '/cancel', {}, signal)
    decoded(() => cancelled(result))
  }
}

/** A complete private snapshot, with no account API access or credential to retain. */
export class LoadedSession {
  readonly requestId: string
  #script: Script | null
  constructor(requestId: string, script: Script) { this.requestId = requestId; this.#script = script }
  get script() { return this.#script }
  get ended() { return this.#script === null }
  end() { this.#script = null }
}

export class HandoffClient {
  readonly #http: ConnectHttp
  readonly #clock: () => number
  constructor(options: ConnectOptions, clock: () => number = () => performance.now()) {
    this.#http = new ConnectHttp(options); this.#clock = clock
  }
  async start(signal?: AbortSignal): Promise<PendingHandoff> {
    if (signal?.aborted) throw new ConnectError('cancelled')
    const generated = await proofSecret()
    const result = await this.#http.request(false, '/handoffs', { proofHash: generated.proofHash }, null, signal)
    return new PendingHandoff(this.#http, decoded(() => readTicket(result)), generated.proof, this.#clock)
  }
}

export class PendingHandoff {
  readonly ticket: HandoffTicket
  readonly #http: ConnectHttp
  readonly #clock: () => number
  readonly #deadline: number
  #proof: string | null
  #lifetime = new AbortController()
  #generation = 0
  #nextPoll = 0
  #polling = false
  constructor(http: ConnectHttp, ticket: HandoffTicket, proof: string, clock: () => number) {
    this.#http = http; this.ticket = ticket; this.#proof = proof; this.#clock = clock
    this.#deadline = clock() + Math.min(CONNECT_PAIRING_TTL_MS, Math.max(0, Date.parse(ticket.expiresAt) - Date.now()))
  }
  /** Local disposal; server expiry is the fallback when cancellation cannot reach it. */
  close() { this.#proof = null; ++this.#generation; this.#lifetime.abort(); this.#polling = false }
  #check() {
    if (this.#proof === null) throw new ConnectError('auth')
    if (!Number.isFinite(this.#clock()) || this.#clock() >= this.#deadline) {
      this.close(); throw new ConnectError('expired')
    }
    return this.#proof
  }
  async poll(signal?: AbortSignal): Promise<HandoffStatus> {
    const proof = this.#check()
    if (this.#polling || this.#clock() < this.#nextPoll) throw new ConnectError('rate', Math.max(CONNECT_POLL_MS, this.#nextPoll - this.#clock()))
    const generation = this.#generation
    this.#polling = true
    this.#nextPoll = this.#clock() + this.ticket.pollAfterMs
    try {
      const result = await this.#http.request(false, `/handoffs/${this.ticket.id}/poll`, { proof }, null, signal, this.#lifetime.signal)
      if (generation !== this.#generation) throw new ConnectError('cancelled')
      const status = decoded(() => {
        const row = parseRecord(result, 'handoff status')
        if (row.status !== 'waiting' && row.status !== 'ready') throw new Error('Invalid handoff state')
        const pollAfterMs = parseIndex(row.pollAfterMs, 'pollAfterMs')
        if (pollAfterMs < CONNECT_POLL_MS || pollAfterMs > 10_000) throw new Error('Invalid polling interval')
        return Object.freeze({ status: row.status, expiresAt: timestamp(row.expiresAt), pollAfterMs })
      })
      this.#nextPoll = this.#clock() + status.pollAfterMs
      return status
    } catch (error) {
      if (error instanceof ConnectError) {
        if (error.kind === 'rate') this.#nextPoll = this.#clock() + error.retryAfterMs
        if (['expired', 'unavailable', 'auth'].includes(error.kind)) this.close()
      }
      throw error
    } finally { if (generation === this.#generation) this.#polling = false }
  }
  async waitUntilReady(signal?: AbortSignal): Promise<HandoffStatus> {
    while (true) {
      this.#check()
      await delay(Math.min(Math.max(0, this.#nextPoll - this.#clock()), this.#deadline - this.#clock()), signal, this.#lifetime.signal)
      this.#check()
      try {
        const status = await this.poll(signal)
        if (status.status === 'ready') return status
      } catch (error) { if (!(error instanceof ConnectError) || error.kind !== 'rate') throw error }
    }
  }
  async consume(signal?: AbortSignal): Promise<LoadedSession> {
    const proof = this.#check()
    this.#proof = null; ++this.#generation; this.#lifetime.abort(); this.#lifetime = new AbortController()
    const generation = this.#generation
    try {
      const result = await this.#http.request(false, `/handoffs/${this.ticket.id}/consume`, { proof }, null, signal, this.#lifetime.signal)
      if (generation !== this.#generation) throw new ConnectError('cancelled')
      return decoded(() => {
        const row = parseRecord(result, 'session snapshot')
        if (uuid(row.requestId) !== this.ticket.id || !Array.isArray(row.cues) || row.cues.length > 5000) throw new Error('Invalid snapshot')
        const script = parseRecord(row.script, 'script')
        return new LoadedSession(this.ticket.id, readScript(script, row.cues, uuid(script.owner_id)))
      })
    } finally { if (generation === this.#generation) this.#lifetime.abort() }
  }
  async cancel(signal?: AbortSignal) {
    const proof = this.#check()
    this.close()
    const result = await this.#http.request(false, `/handoffs/${this.ticket.id}/cancel`, { proof }, null, signal)
    decoded(() => cancelled(result))
  }
}
