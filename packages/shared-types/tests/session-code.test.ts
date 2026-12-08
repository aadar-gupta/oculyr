import { describe, expect, it } from 'vitest'
import { formatSessionCode, normalizeHandoffCode, normalizeSessionCode, SESSION_CODE_ALPHABET } from '../src/index.js'

describe('session routing codes', () => {
  it('normalizes only strict mixed ASCII nine-character codes and displays triples', () => {
    expect(SESSION_CODE_ALPHABET).toHaveLength(32)
    for (const value of ['2bcdefgh3', '2bc def gh3', '2bc-def-gh3']) {
      expect(normalizeSessionCode(value)).toBe('2BCDEFGH3')
      expect(formatSessionCode(value)).toBe('2BC DEF GH3')
    }
  })
  it('rejects ambiguity, inconsistent grouping, coercion, Unicode and unbounded input', () => {
    for (const value of [null, {}, 234567892, '', 'ABCDEFGHI', 'ABCDEFGHJ', '234567892', 'ABCDEF23',
      'ABC 234-XYZ', 'ABC-234 XYZ', 'ABC  234 XYZ', ' ABC234XYZ', 'ABC234XYZ ', 'ABC\t234\tXYZ',
      'ABC234XY0', 'ABC234XY1', 'ABC234XYI', 'ABC234XYO', 'ＡBC234XYZ', 'abc234xyſ',
      'ABC234XYZ\n', 'ABC234XYZ\u2028', 'ABCDEF23\u2029', 'A'.repeat(100_000)]) {
      expect(() => normalizeSessionCode(value)).toThrow()
    }
    expect(() => formatSessionCode('bad')).toThrow()
  })
  it('isolates legacy eight-character compatibility from the strict UI contract', () => {
    expect(normalizeHandoffCode('abcd-ef23')).toBe('ABCDEF23')
    expect(normalizeHandoffCode('abcdefgh')).toBe('ABCDEFGH')
    expect(normalizeHandoffCode('abc 234 xyz')).toBe('ABC234XYZ')
    for (const value of [' ABCDEF23', 'ABCD EF23', 'ABCDEF23\n', 'IO01ABCD']) {
      expect(() => normalizeHandoffCode(value)).toThrow()
    }
  })
})
