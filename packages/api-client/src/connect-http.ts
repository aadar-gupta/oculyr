import { CONNECT_DOCUMENT_BYTES, CONNECT_REQUEST_BYTES, GUEST_REQUEST_BYTES } from '@oculyr/shared-types'
import { uuid } from './mapping.js'

export type ConnectErrorKind = 'auth' | 'forbidden' | 'unavailable' | 'conflict' | 'expired'
  | 'rate' | 'invalid' | 'network' | 'protocol' | 'cancelled'
const messages: Record<ConnectErrorKind, string> = {
  auth: 'Device or account authorization is required.', forbidden: 'This operation is not permitted.',
  unavailable: 'The requested record is unavailable.', conflict: 'This operation has already completed or the record changed.',
  expired: 'Pairing expired. Start a new pairing.', rate: 'Too many requests. Wait before trying again.',
  invalid: 'Invalid Connect configuration or input.', network: 'Connect is unavailable. Retry only safe read operations.',
  protocol: 'Invalid Connect response.', cancelled: 'Connect request cancelled.',
}

/** Client decoding prevents owner mix-ups; the server remains the authentication authority. */
export class AccountHttp {
  readonly #http: ConnectHttp
  readonly #owner: string
  readonly #token: () => string | null | Promise<string | null>
  readonly #lifetime = new AbortController()
  constructor(options: ConnectOptions, owner: string, token: () => string | null | Promise<string | null>) {
    this.#http = new ConnectHttp(options)
    try { this.#owner = uuid(owner).toLowerCase() } catch { throw new ConnectError('invalid') }
    this.#token = token
  }
  close() { this.#lifetime.abort() }
  async request(path: string, body: unknown, signal?: AbortSignal, method?: 'PATCH') {
    let token: string
    try {
      const value = await this.#token()
      if (!value || value.length > 8192) throw new Error()
      const claims = JSON.parse(atob(value.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/'))) as { sub?: unknown; role?: unknown; is_anonymous?: unknown }
      if (uuid(claims.sub).toLowerCase() !== this.#owner || claims.role !== 'authenticated' || claims.is_anonymous === true) throw new Error()
      token = value
    } catch { throw new ConnectError('auth') }
    return this.#http.request(true, path, body, token, signal, this.#lifetime.signal, method)
  }
}
export class ConnectError extends Error {
  constructor(readonly kind: ConnectErrorKind, readonly retryAfterMs = 0) {
    super(messages[kind]); this.name = 'ConnectError'
  }
}
export interface ConnectOptions {
  readonly projectUrl: string
  readonly publishableKey: string
  readonly allowLocalhost?: boolean
  readonly fetch?: typeof globalThis.fetch
}
function publicKey(value: string) {
  if (/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(value)) return true
  try {
    const parts = value.split('.')
    if (parts.length !== 3 || !parts[0] || !parts[2]) return false
    return (JSON.parse(atob(parts[1]!.replaceAll('-', '+').replaceAll('_', '/'))) as { role?: string }).role === 'anon'
  } catch { return false }
}
export function decoded<T>(read: () => T): T {
  try { return read() } catch { throw new ConnectError('protocol') }
}
function retryAfterMs(value: string | null): number {
  const fallback = 2000
  if (value === null || value.length > 128) return fallback
  const raw = value.trim()
  if (/^\d+$/.test(raw)) return Math.min(600_000, Number(raw) * 1000)
  // Do not let Date.parse interpret malformed numeric delays as calendar dates.
  if (!/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(raw)) return fallback
  const date = Date.parse(raw)
  if (!Number.isFinite(date) || new Date(date).toUTCString() !== raw) return fallback
  return Math.min(600_000, Math.max(0, date - Date.now()))
}
async function boundedResponse(response: Response, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get('content-length')
  if (length && (!/^\d+$/.test(length) || Number(length) > CONNECT_DOCUMENT_BYTES)) {
    void response.body?.cancel().catch(() => undefined)
    throw new ConnectError('protocol')
  }
  if (!/^application\/json(?:\s*;.*)?$/i.test(response.headers.get('content-type') ?? '')) {
    void response.body?.cancel().catch(() => undefined)
    throw new ConnectError('protocol')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new ConnectError('protocol')
  let rejectAbort: (() => void) | undefined
  const aborted = new Promise<never>((_, reject) => { rejectAbort = () => reject(new ConnectError('cancelled')) })
  const cancel = () => rejectAbort?.()
  signal.addEventListener('abort', cancel, { once: true })
  const chunks: Uint8Array[] = []; let size = 0
  try {
    if (signal.aborted) throw new ConnectError('cancelled')
    while (true) {
      const part = await Promise.race([reader.read(), aborted])
      if (part.done) break
      size += part.value.byteLength
      if (size > CONNECT_DOCUMENT_BYTES) throw new ConnectError('protocol')
      chunks.push(part.value)
    }
    const bytes = new Uint8Array(size); let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    return decoded(() => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown)
  } finally {
    signal.removeEventListener('abort', cancel)
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
export class ConnectHttp {
  readonly #base: string
  readonly #key: string
  readonly #fetch: typeof globalThis.fetch
  constructor(options: ConnectOptions) {
    try {
      const url = new URL(options.projectUrl)
      if (url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)
        || !publicKey(options.publishableKey)
        || (url.protocol !== 'https:' && !(options.allowLocalhost && url.protocol === 'http:'
          && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) throw new Error()
      this.#base = url.origin + '/functions/v1/'
      this.#key = options.publishableKey
      this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis)
    } catch { throw new ConnectError('invalid') }
  }
  request(account: boolean, path: string, body: unknown, authorization: string | null,
    signal?: AbortSignal, lifetime?: AbortSignal, method?: 'PATCH'): Promise<unknown> {
    return this.#request(account, path, body, authorization, signal, lifetime, method, CONNECT_REQUEST_BYTES)
  }
  guestAttach(body: unknown, signal?: AbortSignal, lifetime?: AbortSignal): Promise<unknown> {
    return this.#request(false, '/guest-handoffs/attach', body, null, signal, lifetime, undefined, GUEST_REQUEST_BYTES)
  }
  async #request(account: boolean, path: string, body: unknown, authorization: string | null,
    signal: AbortSignal | undefined, lifetime: AbortSignal | undefined, method: 'PATCH' | undefined, requestBytes: number): Promise<unknown> {
    const controller = new AbortController()
    const signals = [signal, lifetime].filter((item): item is AbortSignal => item !== undefined)
    const abort = () => controller.abort()
    if (signals.some(item => item.aborted)) throw new ConnectError('cancelled')
    for (const item of signals) item.addEventListener('abort', abort, { once: true })
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, 15_000)
    try {
      const encoded = body === undefined ? undefined : JSON.stringify(body)
      if (encoded !== undefined && new TextEncoder().encode(encoded).byteLength > requestBytes) throw new ConnectError('invalid')
      const headers = new Headers({ apikey: this.#key, 'content-type': 'application/json' })
      if (authorization !== null) headers.set('authorization', 'Bearer ' + authorization)
      const response = await this.#fetch(this.#base + (account ? 'connect-account' : 'connect') + path, {
        method: method ?? (encoded === undefined ? 'GET' : 'POST'),
        headers, ...(encoded === undefined ? {} : { body: encoded }), signal: controller.signal,
        redirect: 'error', credentials: 'omit', cache: 'no-store',
      })
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined)
        const kind: ConnectErrorKind = response.status === 401 ? 'auth' : response.status === 403 ? 'forbidden'
          : response.status === 404 ? 'unavailable' : response.status === 409 ? 'conflict'
          : response.status === 410 ? 'expired' : response.status === 429 ? 'rate'
          : response.status >= 500 ? 'network' : 'invalid'
        const retry = kind === 'rate' ? retryAfterMs(response.headers.get('retry-after')) : 0
        throw new ConnectError(kind, retry)
      }
      return await boundedResponse(response, controller.signal)
    } catch (error) {
      if (timedOut) throw new ConnectError('network')
      if (controller.signal.aborted) throw new ConnectError('cancelled')
      if (error instanceof ConnectError) throw error
      throw new ConnectError('network')
    } finally {
      clearTimeout(timer)
      for (const item of signals) item.removeEventListener('abort', abort)
    }
  }
}
