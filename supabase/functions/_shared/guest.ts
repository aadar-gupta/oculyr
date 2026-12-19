import { digest, DOCUMENT_BYTES, hexDigest, hmac, HttpError, readJson, record, secret, uuid } from './core.ts'
import { normalizeHandoffCode } from './handoff-code.ts'
import type { ConnectDependencies } from './handler.ts'

const prefix = 'oculyr_guest_v1_'
function management(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith(prefix)) throw new HttpError(400, 'invalid_request')
  secret(value.slice(prefix.length))
  return digest('guest-sender:v1:' + value)
}
function scalar(value: unknown) {
  if (typeof value === 'string' && (value.includes(String.fromCharCode(0)) || /[\uD800-\uDFFF]/u.test(value))) {
    throw new HttpError(400, 'invalid_request')
  }
}
export async function guestRequest(request: Request, path: string, deps: ConnectDependencies) {
  if (request.method !== 'POST' || new URL(request.url).search || request.headers.has('authorization')) {
    throw new HttpError(400, 'invalid_request')
  }
  const action = path === '/guest-handoffs/policy' || path === '/guest-handoffs/lookup' ? 'lookup'
    : path === '/guest-handoffs/attach' ? 'attach' : 'manage'
  async function budget(kind: string, subject: string) {
    const retry = await deps.rpc('guest_handoff_budget', { p_kind: kind, p_subject: subject })
    if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) throw new HttpError(503, 'unavailable')
    if (retry) throw new HttpError(429, 'rate_limited', retry)
  }
  await budget(action + '-global', await hmac(deps.key, 'guest:global'))
  await budget(action + '-source', await hmac(deps.key, 'guest:source:unverified'))
  if (path === '/guest-handoffs/policy') {
    record(await readJson(request), [])
    const available = await deps.rpc('guest_retention_ready', {})
    if (typeof available !== 'boolean') throw new HttpError(503, 'unavailable')
    return { available, retentionMs: 604800000, receiveWindowMs: 600000 }
  }
  if (path === '/guest-handoffs/lookup') {
    const data = record(await readJson(request), ['code'])
    return deps.rpc('guest_handoff', { p_action: 'lookup',
      p_code: await hmac(deps.key, 'handoff:code:' + normalizeHandoffCode(data.code)) })
  }
  if (path === '/guest-handoffs/attach') {
    const data = record(await readJson(request, DOCUMENT_BYTES), ['id', 'code', 'senderHash', 'text'])
    const text = record(data.text, ['title', 'description', 'textType', 'defaultMode', 'presets', 'cues'])
    scalar(text.title); scalar(text.description)
    if (!Array.isArray(text.cues) || text.cues.length < 1 || text.cues.length > 5000) throw new HttpError(400, 'invalid_request')
    for (const value of text.cues) {
      const cue = record(value, ['id', 'position', 'text', 'beatOverride', 'durationOverrideMs'])
      scalar(cue.text)
    }
    return deps.rpc('guest_handoff', { p_action: 'attach', p_id: uuid(data.id),
      p_code: await hmac(deps.key, 'handoff:code:' + normalizeHandoffCode(data.code)),
      p_sender: hexDigest(data.senderHash), p_text: text })
  }
  const match = /^\/guest-handoffs\/([^/]+)\/(status|cancel)$/.exec(path)
  if (!match) throw new HttpError(404, 'unavailable')
  const id = uuid(match[1])
  await budget('request', await hmac(deps.key, 'guest:request:' + id))
  const data = record(await readJson(request), ['proof'])
  return deps.rpc('guest_handoff', { p_action: match[2], p_id: id, p_sender: await management(data.proof) })
}
