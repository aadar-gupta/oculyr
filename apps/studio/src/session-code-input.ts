import { normalizeSessionCode } from '@oculyr/shared-types'

/** Presentation only: invalid characters remain visible and cannot become a valid code. */
export function sessionCodeEntry(value: string, caret: number) {
  let source = value
  if (value.includes('-')) {
    try { source = normalizeSessionCode(value) } catch { return { value, caret } }
  }
  if (!/^[A-HJ-NP-Za-hj-np-z2-9 ]*$/.test(source)) return { value, caret }
  const compact = source.replaceAll(' ', '')
  if (compact.length > 9) return { value, caret }
  const count = source === value ? value.slice(0, caret).replaceAll(' ', '').length : compact.length
  const formatted = compact.toUpperCase().match(/.{1,3}/g)?.join(' ') ?? ''
  return { value: formatted, caret: Math.min(formatted.length, count + Math.floor(Math.max(0, count - 1) / 3)) }
}
