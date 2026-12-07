import type { Script } from './types.js'

/** No permanent device or continuing bearer authorization is issued. */
export interface HandoffTicket {
  readonly id: string
  readonly code: string
  readonly expiresAt: string
  readonly pollAfterMs: number
}
export interface HandoffCandidate { readonly id: string; readonly expiresAt: string }
export interface HandoffReceipt extends HandoffCandidate { readonly scriptId: string; readonly version: number }
export interface HandoffStatus {
  readonly status: 'waiting' | 'ready'
  readonly expiresAt: string
  readonly pollAfterMs: number
}
export interface ReceivedSession { readonly requestId: string; readonly script: Script }
