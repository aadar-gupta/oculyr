import { GLASSES_PROOF_PREFIX, normalizeSessionCode, parseGlassesSearchPage, parseGlassesSearchQuery, parseRecord } from '@oculyr/shared-types'
import type { GlassesDevice, GlassesLibraryPage, GlassesLibraryQuery, GlassesSearchQuery, GlassesTextSummary, PairingCandidate, PairingTicket } from '@oculyr/shared-types'
import { libraryPage, libraryQuery } from './glasses-library.js'
import { AccountHttp, ConnectError, ConnectHttp, decoded } from './connect-http.js'
import type { ConnectOptions } from './connect-http.js'
import { randomProof } from './connect-secrets.js'
import { readFolder, readScript, timestamp, uuid } from './mapping.js'
import { page, scriptSummary } from './connect-shapes.js'

function exact(value: unknown, keys: string[]) {
  const row = parseRecord(value, 'glasses')
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) throw new Error()
  return row
}
function input<T>(read: () => T) {
  try { return read() } catch { throw new ConnectError('invalid') }
}
function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new Error()
  return value
}
function credential(value: unknown) {
  if (typeof value !== 'string' || !/^oculyr_glasses_v1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)) throw new Error()
  return value
}
function device(value: unknown): GlassesDevice {
  const row = exact(value, ['id', 'ownerId', 'name', 'createdAt', 'lastSeenAt', 'revokedAt', 'state'])
  if (!['pending', 'connected', 'expired', 'revoked'].includes(String(row.state)) ||
    (row.state === 'revoked') !== (row.revokedAt !== null)) throw new Error()
  return Object.freeze({ id: uuid(row.id), ownerId: uuid(row.ownerId), name: label(row.name),
    createdAt: timestamp(row.createdAt), lastSeenAt: row.lastSeenAt === null ? null : timestamp(row.lastSeenAt),
    revokedAt: row.revokedAt === null ? null : timestamp(row.revokedAt), state: row.state as GlassesDevice['state'] })
}
async function proofHash(proof: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('glasses:proof:v1:' + proof))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}
export class GlassesClient {
  constructor(readonly options: ConnectOptions) {}
  async start(name = 'Oculyr Live', signal?: AbortSignal) {
    const validName = input(() => label(name))
    if (signal?.aborted) throw new ConnectError('cancelled')
    const proof = GLASSES_PROOF_PREFIX + randomProof()
    const http = new ConnectHttp(this.options)
    const result = await http.request(false, '/glasses/pairings', { name: validName, proofHash: await proofHash(proof) }, null, signal)
    const ticket = decoded(() => {
      const row = exact(result, ['id', 'code', 'expiresAt', 'pollAfterMs'])
      if (row.pollAfterMs !== 2000) throw new Error()
      return Object.freeze({ id: uuid(row.id), code: normalizeSessionCode(row.code),
        expiresAt: timestamp(row.expiresAt), pollAfterMs: 2000 })
    })
    return new GlassesPairing(this.options, http, ticket, proof)
  }
  restore(value: unknown) {
    return input(() => {
      const row = exact(value, ['version', 'credential', 'deviceId', 'ownerId'])
      if (row.version !== 1) throw new Error()
      return new GlassesConnection(this.options, credential(row.credential),
        { id: uuid(row.deviceId), ownerId: uuid(row.ownerId) })
    })
  }
}
export class GlassesPairing {
  readonly #http: ConnectHttp
  readonly #options: ConnectOptions
  readonly #lifetime = new AbortController()
  readonly #deadline: number
  #proof: string | null
  #nextPoll = 0
  #busy = false
  constructor(options: ConnectOptions, http: ConnectHttp, readonly ticket: PairingTicket, proof: string) {
    this.#options = options; this.#http = http; this.#proof = proof
    this.#deadline = performance.now() + Math.min(600_000, Math.max(0, Date.parse(ticket.expiresAt) - Date.now()))
  }
  #check() {
    if (!this.#proof) throw new ConnectError('cancelled')
    if (performance.now() >= this.#deadline) { this.close(); throw new ConnectError('expired') }
    if (this.#busy) throw new ConnectError('conflict')
    return this.#proof
  }
  async poll(signal?: AbortSignal) {
    const proof = this.#check()
    if (performance.now() < this.#nextPoll) throw new ConnectError('rate', this.#nextPoll - performance.now())
    this.#busy = true; this.#nextPoll = performance.now() + this.ticket.pollAfterMs
    try {
      const result = await this.#http.request(false, `/glasses/pairings/${this.ticket.id}/poll`, { proof }, null, signal, this.#lifetime.signal)
      return decoded(() => {
        const row = exact(result, ['status', 'expiresAt', 'pollAfterMs'])
        if (!['pending', 'approved'].includes(String(row.status)) || row.pollAfterMs !== 2000 ||
          Date.parse(timestamp(row.expiresAt)) !== Date.parse(this.ticket.expiresAt)) throw new Error()
        return row.status as 'pending' | 'approved'
      })
    } catch (error) {
      if (error instanceof ConnectError && error.kind === 'rate') this.#nextPoll = performance.now() + error.retryAfterMs
      throw error
    } finally { this.#busy = false }
  }
  async exchange(signal?: AbortSignal) {
    const proof = this.#check()
    this.#proof = null
    const result = await this.#http.request(false, `/glasses/pairings/${this.ticket.id}/exchange`, { proof }, null, signal, this.#lifetime.signal)
    return decoded(() => {
      const row = exact(result, ['device', 'credential'])
      const metadata = device(row.device)
      if (metadata.state !== 'connected') throw new Error()
      return new GlassesConnection(this.#options, credential(row.credential), metadata)
    })
  }
  async cancel() {
    const proof = this.#proof
    this.close()
    if (proof) await this.#http.request(false, `/glasses/pairings/${this.ticket.id}/cancel`, { proof }, null)
  }
  close() { this.#proof = null; this.#lifetime.abort() }
}
/** Only the explicit remember callback can copy authority out of private fields. */
export class GlassesConnection {
  readonly #http: ConnectHttp
  readonly #binding: { id: string; ownerId: string }
  readonly #lifetime = new AbortController()
  #credential: string | null
  #verified = false
  constructor(options: ConnectOptions, token: string, binding: { id: string; ownerId: string }) {
    this.#http = new ConnectHttp(options); this.#credential = input(() => credential(token))
    this.#binding = { id: input(() => uuid(binding.id)), ownerId: input(() => uuid(binding.ownerId)) }
  }
  async #call(path: string, body: unknown, signal?: AbortSignal) {
    if (!this.#credential) throw new ConnectError('auth')
    try {
      const result = await this.#http.request(false, '/glasses/' + path, body, this.#credential, signal, this.#lifetime.signal)
      if (this.#lifetime.signal.aborted) throw new ConnectError('cancelled')
      return result
    } catch (error) {
      if (error instanceof ConnectError && ['auth', 'forbidden'].includes(error.kind)) this.close()
      throw error
    }
  }
  #metadata(value: unknown) {
    const row = device(value)
    if (row.id !== this.#binding.id || row.ownerId !== this.#binding.ownerId) throw new Error()
    return row
  }
  async me(signal?: AbortSignal) {
    const value = await this.#call('device', {}, signal)
    const verified = decoded(() => this.#metadata(value))
    if (verified.state !== 'connected') { this.close(); throw new ConnectError('auth') }
    this.#verified = true
    return verified
  }
  #check() { if (!this.#verified || !this.#credential) throw new ConnectError('auth') }
  remember(write: (value: { version: 1; credential: string; deviceId: string; ownerId: string }) => void) {
    this.#check()
    write({ version: 1, credential: this.#credential!, deviceId: this.#binding.id, ownerId: this.#binding.ownerId })
  }
  async folders(cursor: string | null = null, signal?: AbortSignal) {
    this.#check()
    const result = await this.#call('folders', { cursor: cursor === null ? null : input(() => uuid(cursor)) }, signal)
    return decoded(() => page(result, row => readFolder(row, this.#binding.ownerId), cursor))
  }
  async library(query: GlassesLibraryQuery = { folderId: null, foldersCursor: null, textsCursor: null }, signal?: AbortSignal): Promise<GlassesLibraryPage> {
    this.#check()
    const captured = input(() => libraryQuery(query))
    const result = await this.#call('library', { version: 1, ...captured }, signal)
    if (signal?.aborted) throw new ConnectError('cancelled')
    return decoded(() => libraryPage(result, this.#binding.ownerId, captured))
  }
  async texts(folderId: string | null, cursor: string | null = null, signal?: AbortSignal) {
    this.#check()
    const folder = folderId === null ? null : input(() => uuid(folderId))
    const result = await this.#call('texts', { folderId: folder, cursor: cursor === null ? null : input(() => uuid(cursor)) }, signal)
    return decoded(() => page<GlassesTextSummary>(result, value => {
      const row = parseRecord(value, 'text')
      const actual = row.folder_id === null ? null : uuid(row.folder_id)
      if (actual !== folder) throw new Error()
      return Object.freeze({ ...scriptSummary(row, this.#binding.ownerId), folderId: actual })
    }, cursor))
  }
  async text(id: string, signal?: AbortSignal) {
    this.#check()
    const expected = input(() => uuid(id))
    const result = await this.#call('texts/' + expected, {}, signal)
    return decoded(() => {
      const row = exact(result, ['script', 'cues'])
      if (!Array.isArray(row.cues) || row.cues.length > 5000) throw new Error()
      const script = readScript(row.script, row.cues, this.#binding.ownerId)
      if (script.id !== expected) throw new Error()
      return script
    })
  }
  async search(query: GlassesSearchQuery, signal?: AbortSignal) {
    this.#check()
    const captured = input(() => parseGlassesSearchQuery(query))
    const result = await this.#call('search', captured, signal)
    if (signal?.aborted) throw new ConnectError('cancelled')
    return decoded(() => parseGlassesSearchPage(result, this.#binding.ownerId, captured))
  }
  async disconnect() {
    try {
      const value = await this.#call('disconnect', {})
      return decoded(() => {
        const result = this.#metadata(value)
        if (result.state !== 'revoked') throw new Error()
        return result
      })
    }
    finally { this.close() }
  }
  close() { this.#credential = null; this.#verified = false; this.#lifetime.abort() }
}
export class GlassesAccountClient {
  readonly #http: AccountHttp
  readonly #owner: string
  constructor(options: ConnectOptions, owner: string, token: () => string | null | Promise<string | null>) {
    this.#http = new AccountHttp(options, owner, token); this.#owner = input(() => uuid(owner))
  }
  async #call(body: unknown, signal?: AbortSignal) { return this.#http.request('/glasses/account', body, signal) }
  #device(value: unknown) {
    const result = device(value)
    if (result.ownerId !== this.#owner) throw new Error()
    return result
  }
  async lookup(code: string, signal?: AbortSignal): Promise<PairingCandidate> {
    const result = await this.#call({ action: 'lookup', code: input(() => normalizeSessionCode(code)) }, signal)
    return decoded(() => {
      const row = exact(result, ['id', 'name', 'expiresAt'])
      return Object.freeze({ id: uuid(row.id), name: label(row.name), expiresAt: timestamp(row.expiresAt) })
    })
  }
  async approve(target: PairingCandidate, code: string, signal?: AbortSignal) {
    return this.#manage({ action: 'approve', id: input(() => uuid(target.id)), code: input(() => normalizeSessionCode(code)) }, signal)
  }
  async #manage(body: Record<string, unknown>, signal?: AbortSignal) {
    const result = await this.#call(body, signal)
    return decoded(() => {
      const row = this.#device(result)
      if (body.action !== 'approve' && body.action !== 'request' && row.id !== body.id) throw new Error()
      return row
    })
  }
  request(id: string, signal?: AbortSignal) { return this.#manage({ action: 'request', id: input(() => uuid(id)) }, signal) }
  rename(id: string, name: string, signal?: AbortSignal) {
    return this.#manage({ action: 'rename', id: input(() => uuid(id)), name: input(() => label(name)) }, signal)
  }
  revoke(id: string, signal?: AbortSignal) { return this.#manage({ action: 'revoke', id: input(() => uuid(id)) }, signal) }
  async devices(cursor: string | null = null, signal?: AbortSignal) {
    const result = await this.#call({ action: 'devices', cursor: cursor === null ? null : input(() => uuid(cursor)) }, signal)
    return decoded(() => page(result, row => this.#device(row), cursor))
  }
  close() { this.#http.close() }
}
