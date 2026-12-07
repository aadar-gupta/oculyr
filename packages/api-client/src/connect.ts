import {
  CONNECT_PAIRING_TTL_MS, createDefaultPresets, parseIndex, parseRecord, parseSyncMode, parseSyncPresets,
} from '@oculyr/shared-types'
import type {
  ConnectedDevice, PairingCandidate, PairingStatus, PairingTicket, Script, SyncMode, SyncPresets,
} from '@oculyr/shared-types'
import { readScript, uuid } from './mapping.js'
import { AccountHttp, ConnectError, ConnectHttp, decoded } from './connect-http.js'
import type { ConnectOptions } from './connect-http.js'
import * as shape from './connect-shapes.js'
import { delay, proofSecret } from './connect-secrets.js'

function input<T>(read: () => T) {
  try { return read() } catch { throw new ConnectError('invalid') }
}
function name(value: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new ConnectError('invalid')
  return value
}
function id(value: string) { return input(() => uuid(value).toLowerCase()) }
function cursorPath(path: string, cursor: string | null) { return path + (cursor === null ? '' : '?cursor=' + id(cursor)) }

export class ConnectClient {
  readonly #http: ConnectHttp
  readonly #clock: () => number
  constructor(options: ConnectOptions, clock: () => number = () => performance.now()) {
    this.#http = new ConnectHttp(options); this.#clock = clock
  }
  async startPairing(deviceName: string, signal?: AbortSignal): Promise<PendingPairing> {
    name(deviceName)
    if (signal?.aborted) throw new ConnectError('cancelled')
    const generated = await proofSecret()
    const result = await this.#http.request(false, '/pairings', { proofHash: generated.proofHash, name: deviceName }, null, signal)
    return new PendingPairing(this.#http, decoded(() => shape.ticket(result)), generated.proof, this.#clock)
  }
}

export class PendingPairing {
  readonly ticket: PairingTicket
  readonly #http: ConnectHttp
  readonly #clock: () => number
  readonly #deadline: number
  readonly #lifetime = new AbortController()
  #proof: string | null
  #nextPoll = 0
  #generation = 0
  constructor(http: ConnectHttp, ticket: PairingTicket, proof: string, clock: () => number) {
    this.#http = http; this.ticket = ticket; this.#proof = proof; this.#clock = clock
    this.#deadline = clock() + Math.min(CONNECT_PAIRING_TTL_MS, Math.max(0, Date.parse(ticket.expiresAt) - Date.now()))
  }
  cancel() { this.#proof = null; this.#generation++; this.#lifetime.abort() }
  #check() {
    if (this.#proof === null) throw new ConnectError('auth')
    if (!Number.isFinite(this.#clock()) || this.#clock() >= this.#deadline) {
      this.cancel(); throw new ConnectError('expired')
    }
    return this.#proof
  }
  async poll(signal?: AbortSignal): Promise<PairingStatus> {
    const proof = this.#check()
    if (this.#clock() < this.#nextPoll) throw new ConnectError('rate', this.#nextPoll - this.#clock())
    const generation = this.#generation
    this.#nextPoll = this.#clock() + this.ticket.pollAfterMs
    try {
      const result = await this.#http.request(false, `/pairings/${this.ticket.id}/poll`, { proof }, null, signal, this.#lifetime.signal)
      if (generation !== this.#generation) throw new ConnectError('cancelled')
      const status = decoded(() => shape.pairingStatus(result))
      this.#nextPoll = this.#clock() + status.pollAfterMs
      return status
    } catch (error) {
      if (error instanceof ConnectError) {
        if (error.kind === 'rate') this.#nextPoll = this.#clock() + error.retryAfterMs
        if (error.kind === 'expired') this.cancel()
      }
      throw error
    }
  }
  async waitForApproval(signal?: AbortSignal): Promise<PairingStatus> {
    while (true) {
      this.#check()
      const remaining = this.#deadline - this.#clock()
      await delay(Math.min(Math.max(0, this.#nextPoll - this.#clock()), remaining), signal, this.#lifetime.signal)
      this.#check()
      try {
        const state = await this.poll(signal)
        if (state.status === 'approved') return state
      } catch (error) { if (!(error instanceof ConnectError) || error.kind !== 'rate') throw error }
    }
  }
  async exchange(signal?: AbortSignal): Promise<DeviceSession> {
    const proof = this.#check()
    this.#proof = null; this.#generation++
    const result = await this.#http.request(false, `/pairings/${this.ticket.id}/exchange`, { proof }, null, signal, this.#lifetime.signal)
    if (this.#lifetime.signal.aborted) throw new ConnectError('cancelled')
    return decoded(() => {
      const row = parseRecord(result, 'exchange')
      return new DeviceSession(this.#http, shape.device(row.device), shape.credential(row.credential))
    })
  }
}

export class DeviceSession {
  readonly #http: ConnectHttp
  #device: ConnectedDevice
  #credential: string | null
  #lifetime = new AbortController()
  #generation = 0
  constructor(http: ConnectHttp, device: ConnectedDevice, credential: string) {
    if (device.state !== 'paired') throw new ConnectError('protocol')
    this.#http = http; this.#device = device; this.#credential = credential
  }
  get device() { return this.#device }
  get authorized() { return this.#credential !== null }
  disconnect() { this.#credential = null; this.#generation++; this.#lifetime.abort() }
  async #call(path: string, body: unknown, signal?: AbortSignal) {
    if (this.#credential === null) throw new ConnectError('auth')
    const generation = this.#generation
    try {
      const result = await this.#http.request(false, path, body, this.#credential, signal, this.#lifetime.signal)
      if (generation !== this.#generation) throw new ConnectError('cancelled')
      return result
    } catch (error) {
      if (error instanceof ConnectError && error.kind === 'auth') this.disconnect()
      throw error
    }
  }
  #sameDevice(value: unknown) {
    const result = shape.device(value, this.#device.ownerId)
    if (result.id !== this.#device.id || result.state !== 'paired') throw new Error('Unexpected device')
    return result
  }
  async me(signal?: AbortSignal) {
    const result = await this.#call('/device', undefined, signal)
    this.#device = decoded(() => this.#sameDevice(result))
    return this.#device
  }
  async scripts(cursor: string | null = null, signal?: AbortSignal) {
    const result = await this.#call(cursorPath('/scripts', cursor), undefined, signal)
    return decoded(() => shape.page(result, row => shape.scriptSummary(row, this.#device.ownerId), cursor))
  }
  #script(value: unknown, expectedId: string) {
    const row = parseRecord(value, 'script bundle')
    if (!Array.isArray(row.cues) || row.cues.length > 5000) throw new Error('Invalid cue bundle')
    const result = readScript(row.script, row.cues, this.#device.ownerId)
    if (result.id !== expectedId) throw new Error('Unexpected script')
    return result
  }
  async script(scriptId: string, signal?: AbortSignal) {
    const expected = id(scriptId)
    const result = await this.#call('/scripts/' + expected, undefined, signal)
    return decoded(() => this.#script(result, expected))
  }
  async saveDefaults<M extends SyncMode>(script: Script, mode: M, preset: SyncPresets[M], signal?: AbortSignal) {
    const selected = input(() => parseSyncMode(mode))
    if (script.ownerId !== this.#device.ownerId || (script.textType === 'song' ? selected === 'time' : selected === 'bpm')) throw new ConnectError('invalid')
    const validated = input(() => parseSyncPresets({ ...createDefaultPresets(), [selected]: preset }))[selected]
    if ('bpm' in validated && !Number.isInteger(validated.bpm)) throw new ConnectError('invalid')
    const expected = id(script.id)
    const result = await this.#call('/scripts/' + expected + '/defaults', {
      expectedVersion: input(() => parseIndex(script.version, 'version')), mode: selected, preset: validated,
    }, signal)
    return decoded(() => this.#script(result, expected))
  }
  async rotate(signal?: AbortSignal) {
    const current = this.#credential
    if (current === null) throw new ConnectError('auth')
    this.#credential = null; this.#generation++; this.#lifetime.abort(); this.#lifetime = new AbortController()
    const generation = this.#generation
    try {
      const value = await this.#http.request(false, '/credentials/rotate', {}, current, signal, this.#lifetime.signal)
      if (generation !== this.#generation) throw new ConnectError('cancelled')
      const result = decoded(() => {
        const row = parseRecord(value, 'rotation')
        return { device: this.#sameDevice(row.device), credential: shape.credential(row.credential) }
      })
      this.#credential = result.credential; this.#device = result.device
      return this.#device
    } catch (error) { this.disconnect(); throw error }
  }
}

export class AccountConnectClient {
  readonly #http: AccountHttp
  readonly #owner: string
  constructor(options: ConnectOptions, owner: string, verifiedToken: () => string | null | Promise<string | null>) {
    this.#http = new AccountHttp(options, owner, verifiedToken); this.#owner = id(owner)
  }
  close() { this.#http.close() }
  #call(path: string, body: unknown, signal?: AbortSignal, method?: 'PATCH') {
    return this.#http.request(path, body, signal, method)
  }
  async lookup(displayedCode: string, signal?: AbortSignal) {
    const result = await this.#call('/lookup', { code: input(() => shape.code(displayedCode)) }, signal)
    return decoded(() => shape.candidate(result))
  }
  async approve(request: PairingCandidate, displayedCode: string, signal?: AbortSignal) {
    const result = await this.#call('/approve', { id: id(request.id), code: input(() => shape.code(displayedCode)) }, signal)
    return decoded(() => shape.device(result, this.#owner))
  }
  async devices(cursor: string | null = null, signal?: AbortSignal) {
    const result = await this.#call(cursorPath('/devices', cursor), undefined, signal)
    return decoded(() => shape.page(result, row => shape.device(row, this.#owner), cursor))
  }
  async rename(deviceId: string, deviceName: string, signal?: AbortSignal) {
    const expected = id(deviceId)
    const result = await this.#call('/devices/' + expected, { name: name(deviceName) }, signal, 'PATCH')
    return decoded(() => {
      const device = shape.device(result, this.#owner)
      if (device.id !== expected) throw new Error('Unexpected device')
      return device
    })
  }
  async revoke(deviceId: string, signal?: AbortSignal) {
    const expected = id(deviceId)
    const result = await this.#call('/devices/' + expected + '/revoke', {}, signal)
    return decoded(() => {
      const device = shape.device(result, this.#owner)
      if (device.id !== expected || device.state !== 'revoked') throw new Error('Unexpected device')
      return device
    })
  }
}
