import { id, now, owner } from './fixtures.js'

export const deviceRow = { id: id(50), owner_id: owner, name: 'Display', created_at: now,
  last_seen_at: null, revoked_at: null, state: 'paired' }
export const ticketRow = { id: id(60), code: 'ABCDEF23',
  expiresAt: new Date(Date.now()+600_000).toISOString(), pollAfterMs: 2000 }
