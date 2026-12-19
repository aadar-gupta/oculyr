export const REQUEST_BYTES = 16_384
export const DOCUMENT_BYTES = 4_194_304
export const DEVICE_PREFIX = 'oculyr_device_v1_'
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, readonly retryAfter = 0) {
    super(code)
  }
}
export function record(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'invalid_request')
  const data = value as Record<string, unknown>
  if (required.some(key => !Object.hasOwn(data, key)) ||
    Object.keys(data).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new HttpError(400, 'invalid_request')
  }
  return data
}
export function text(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, 'invalid_request')
  return value
}
export function uuid(value: unknown) {
  const result = text(value, 36)
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(result)) {
    throw new HttpError(400, 'invalid_request')
  }
  return result.toLowerCase()
}
export function hexDigest(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new HttpError(400, 'invalid_request')
  return '\\x' + value
}
export function secret(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)) {
    throw new HttpError(400, 'invalid_request')
  }
  return value
}
export function normalizeCode(value: unknown) {
  const result = text(value, 16).trim().toUpperCase().replace(/^(.{4})-(.{4})$/, '$1$2')
  if (result.length !== 8 || [...result].some(char => !alphabet.includes(char))) throw new HttpError(400, 'invalid_request')
  return result
}
export function randomSecret() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
export function randomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte & 31]).join('')
}
export async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return '\\x' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}
export async function hmac(key: CryptoKey, value: string) {
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return '\\x' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}
export async function readJson(request: Request, limit = REQUEST_BYTES) {
  if (!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get('content-type') ?? '')) {
    throw new HttpError(415, 'json_required')
  }
  const length = request.headers.get('content-length')
  if (length && (!/^\d+$/.test(length) || Number(length) > limit)) throw new HttpError(413, 'request_too_large')
  const reader = request.body?.getReader()
  if (!reader) throw new HttpError(400, 'invalid_request')
  const chunks: Uint8Array[] = []
  let size = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { reject(new HttpError(408, 'request_timeout')); void reader.cancel().catch(() => undefined) }, 5000)
    })
    while (true) {
      const next = await Promise.race([reader.read(), deadline])
      if (next.done) break
      size += next.value.byteLength
      if (size > limit) throw new HttpError(413, 'request_too_large')
      chunks.push(next.value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown }
    catch { throw new HttpError(400, 'invalid_json') }
  } finally {
    clearTimeout(timer)
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
export function presetPatch(mode: unknown, value: unknown): Record<string, number> {
  const keys = mode === 'bpm' ? ['bpm', 'beatsPerCue', 'countdownBeats', 'startOffsetMs']
    : mode === 'time' ? ['durationMs', 'countdownMs', 'startOffsetMs']
    : mode === 'manual' ? ['countdownMs', 'startCueIndex'] : null
  if (!keys) throw new HttpError(400, 'invalid_request')
  const data = record(value, keys)
  if (keys.some(key => typeof data[key] !== 'number' || !Number.isFinite(data[key]))) throw new HttpError(400, 'invalid_request')
  const columns = mode === 'bpm' ? ['bpm', 'beats_per_cue', 'bpm_countdown_beats', 'bpm_start_offset_ms']
    : mode === 'time' ? ['time_duration_ms', 'time_countdown_ms', 'time_start_offset_ms']
    : ['manual_countdown_ms', 'manual_start_cue_index']
  return Object.fromEntries(keys.map((key, index) => [columns[index]!, data[key] as number]))
}
