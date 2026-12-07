import type { Device, SyncMode, TextType } from './types.js'

export const CONNECT_PROTOCOL_VERSION = 1
export const CONNECT_PAIRING_TTL_MS = 600_000
export const CONNECT_POLL_MS = 2000
export const CONNECT_REQUEST_BYTES = 16_384
export const CONNECT_DOCUMENT_BYTES = 4_194_304
export const CONNECT_PAGE_SIZE = 100

export interface ConnectedDevice extends Device {
  readonly state: 'pending' | 'paired' | 'expired' | 'revoked'
}
export interface PairingTicket {
  readonly id: string
  readonly code: string
  readonly expiresAt: string
  readonly pollAfterMs: number
}
export interface PairingStatus {
  readonly status: 'pending' | 'approved'
  readonly expiresAt: string
  readonly pollAfterMs: number
}
export interface PairingCandidate {
  readonly id: string
  readonly name: string
  readonly expiresAt: string
}
export interface ConnectPage<T> {
  readonly items: readonly T[]
  readonly nextCursor: string | null
}
export interface ScriptSummary {
  readonly id: string
  readonly ownerId: string
  readonly title: string
  readonly textType: TextType
  readonly defaultMode: SyncMode
  readonly description: string
  readonly favourite: boolean
  readonly version: number
  readonly updatedAt: string
}
