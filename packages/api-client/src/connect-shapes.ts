import { CONNECT_PAGE_SIZE, CONNECT_POLL_MS, parseIndex, parseRecord, parseString, parseSyncMode } from '@oculyr/shared-types'
import type {
  ConnectedDevice, ConnectPage, PairingCandidate, PairingStatus, PairingTicket, ScriptSummary,
} from '@oculyr/shared-types'
import { owned, timestamp, uuid } from './mapping.js'

function boundedText(value: unknown, max: number, empty = false) {
  const result = parseString(value, 'Connect text', empty)
  if (result.length > max) throw new Error('Invalid Connect text')
  return result
}
export function code(value: unknown) {
  const result = boundedText(value, 16).trim().toUpperCase().replace(/^(.{4})-(.{4})$/, '$1$2')
  if (!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(result)) throw new Error('Invalid pairing code')
  return result
}
function interval(value: unknown) {
  const result = parseIndex(value, 'pollAfterMs')
  if (result < CONNECT_POLL_MS || result > 10_000) throw new Error('Invalid polling interval')
  return result
}
export function ticket(value: unknown): PairingTicket {
  const data = parseRecord(value, 'pairing')
  return Object.freeze({ id: uuid(data.id), code: code(data.code), expiresAt: timestamp(data.expiresAt), pollAfterMs: interval(data.pollAfterMs) })
}
export function candidate(value: unknown): PairingCandidate {
  const data = parseRecord(value, 'candidate')
  return Object.freeze({ id: uuid(data.id), name: boundedText(data.name, 200), expiresAt: timestamp(data.expiresAt) })
}
export function pairingStatus(value: unknown): PairingStatus {
  const data = parseRecord(value, 'pairing status')
  if (data.status !== 'pending' && data.status !== 'approved') throw new Error('Invalid pairing status')
  return Object.freeze({ status: data.status, expiresAt: timestamp(data.expiresAt), pollAfterMs: interval(data.pollAfterMs) })
}
export function device(value: unknown, owner?: string): ConnectedDevice {
  const data = parseRecord(value, 'device')
  const ownerId = uuid(data.owner_id)
  if (owner !== undefined && owner !== ownerId) throw new Error('Unexpected device owner')
  if (data.state !== 'pending' && data.state !== 'paired' && data.state !== 'expired' && data.state !== 'revoked') throw new Error('Invalid device state')
  const revokedAt = data.revoked_at === null ? null : timestamp(data.revoked_at)
  if ((data.state === 'revoked') !== (revokedAt !== null)) throw new Error('Inconsistent device state')
  return Object.freeze({ id: uuid(data.id), ownerId, name: boundedText(data.name, 200),
    createdAt: timestamp(data.created_at), lastSeenAt: data.last_seen_at === null ? null : timestamp(data.last_seen_at),
    revokedAt, state: data.state })
}
export function credential(value: unknown): string {
  if (typeof value !== 'string' || !/^oculyr_device_v1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)) throw new Error('Invalid credential response')
  return value
}
export function scriptSummary(value: unknown, owner: string): ScriptSummary {
  const row = owned(value, owner)
  if (row.text_type !== 'song' && row.text_type !== 'speech') throw new Error('Invalid text type')
  const mode = parseSyncMode(row.default_mode)
  if ((row.text_type === 'song' && mode === 'time') || (row.text_type === 'speech' && mode === 'bpm')) throw new Error('Invalid mode')
  if (typeof row.favourite !== 'boolean') throw new Error('Invalid favourite')
  return Object.freeze({ id: uuid(row.id), ownerId: owner, title: boundedText(row.title, 200),
    textType: row.text_type, defaultMode: mode, description: boundedText(row.description, 4000, true),
    favourite: row.favourite, version: parseIndex(row.version, 'version'), updatedAt: timestamp(row.updated_at) })
}
export function page<T extends { readonly id: string }>(value: unknown, read: (item: unknown) => T, before: string | null): ConnectPage<T> {
  const row = parseRecord(value, 'page')
  if (!Array.isArray(row.items) || row.items.length > CONNECT_PAGE_SIZE) throw new Error('Invalid collection')
  const items = row.items.map(read)
  if (items.some((item, index) => item.id <= (index ? items[index - 1]!.id : before ?? ''))) throw new Error('Invalid collection order')
  const nextCursor = row.nextCursor === null ? null : uuid(row.nextCursor)
  if (nextCursor !== null && (!items.length || nextCursor !== items.at(-1)!.id)) throw new Error('Invalid cursor')
  return Object.freeze({ items: Object.freeze(items), nextCursor })
}
