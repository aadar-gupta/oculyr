import type { ScriptSummary } from './connect.js'

export const GLASSES_CREDENTIAL_PREFIX = 'oculyr_glasses_v1_'
export const GLASSES_PROOF_PREFIX = 'oculyr_glasses_proof_v1_'
export interface GlassesDevice {
  readonly id: string
  readonly ownerId: string
  readonly name: string
  readonly createdAt: string
  readonly lastSeenAt: string | null
  readonly revokedAt: string | null
  readonly state: 'pending' | 'connected' | 'expired' | 'revoked'
}
export interface GlassesTextSummary extends ScriptSummary {
  readonly folderId: string | null
}
