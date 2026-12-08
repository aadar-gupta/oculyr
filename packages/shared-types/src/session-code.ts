export const SESSION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Strict ASCII locator input; never trims, guesses or corrects ambiguous symbols. */
export function normalizeSessionCode(value: unknown): string {
  if (typeof value !== 'string' || value.length > 11 || /[^\x20-\x7e]/.test(value) ||
    !/^(?:[A-HJ-NP-Za-hj-np-z2-9]{9}|[A-HJ-NP-Za-hj-np-z2-9]{3}([ -])[A-HJ-NP-Za-hj-np-z2-9]{3}\1[A-HJ-NP-Za-hj-np-z2-9]{3})$/.test(value)) {
    throw new Error('Invalid session code')
  }
  const code = value.toUpperCase().replaceAll(' ', '').replaceAll('-', '')
  if (!/[A-Z]/.test(code) || !/[2-9]/.test(code)) throw new Error('Invalid session code')
  return code
}

export function formatSessionCode(value: string): string {
  const code = normalizeSessionCode(value)
  return `${code.slice(0, 3)} ${code.slice(3, 6)} ${code.slice(6)}`
}

/** Transitional handoff transport only. Device/QR parsers retain their old contract. */
export function normalizeHandoffCode(value: unknown): string {
  if (typeof value === 'string' && value.length <= 9 && !/[^\x20-\x7e]/.test(value) &&
    /^(?:[A-HJ-NP-Za-hj-np-z2-9]{8}|[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4})$/.test(value)) {
    return value.toUpperCase().replace('-', '')
  }
  return normalizeSessionCode(value)
}
