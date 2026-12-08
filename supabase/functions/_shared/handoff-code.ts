import { HttpError } from './core.ts'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Keep transport parity with shared-types/session-code; do not alter device codes. */
export function normalizeSessionCode(value: unknown): string {
  if (typeof value !== 'string' || value.length > 11 || /[^\x20-\x7e]/.test(value) ||
    !/^(?:[A-HJ-NP-Za-hj-np-z2-9]{9}|[A-HJ-NP-Za-hj-np-z2-9]{3}([ -])[A-HJ-NP-Za-hj-np-z2-9]{3}\1[A-HJ-NP-Za-hj-np-z2-9]{3})$/.test(value)) {
    throw new HttpError(400, 'invalid_request')
  }
  const code = value.toUpperCase().replaceAll(' ', '').replaceAll('-', '')
  if (!/[A-Z]/.test(code) || !/[2-9]/.test(code)) throw new HttpError(400, 'invalid_request')
  return code
}

export function normalizeHandoffCode(value: unknown): string {
  if (typeof value === 'string' && value.length <= 9 && !/[^\x20-\x7e]/.test(value) &&
    /^(?:[A-HJ-NP-Za-hj-np-z2-9]{8}|[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4})$/.test(value)) {
    return value.toUpperCase().replace('-', '')
  }
  return normalizeSessionCode(value)
}

/** 32 divides 256: masking is unbiased. Reject whole unmixed samples, not symbols. */
export function randomSessionCode(): string {
  for (let attempt = 0; attempt < 128; attempt++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(9)), byte => alphabet[byte & 31]).join('')
    if (/[A-Z]/.test(code) && /[2-9]/.test(code)) return code
  }
  throw new HttpError(503, 'unavailable')
}
