export const OFFER_CAPABILITY_PREFIX = 'oculyr_claim_v1_'
export const OFFER_TTL_MS = 600_000
export type OfferState = 'ready' | 'claimed' | 'cancelled' | 'expired'
/** Metadata never contains the bearer QR capability or private snapshot. */
export interface OfferInfo {
  readonly id: string
  readonly scriptId: string
  readonly version: number
  readonly expiresAt: string
  readonly state: OfferState
}
