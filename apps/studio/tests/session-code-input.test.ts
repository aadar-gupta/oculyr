import { describe, expect, it } from 'vitest'
import { sessionCodeEntry } from '../src/session-code-input.js'

describe('session code entry presentation', () => {
  it.each([
    ['', '', 0], ['a', 'A', 1], ['abc', 'ABC', 3], ['abc2', 'ABC 2', 5],
    ['abc234', 'ABC 234', 7], ['abc234x', 'ABC 234 X', 9],
    ['abc234xyz', 'ABC 234 XYZ', 11], ['abc 234 xyz', 'ABC 234 XYZ', 11],
    ['abc-234-xyz', 'ABC 234 XYZ', 11], ['ABCDEFGHI', 'ABCDEFGHI', 9],
    ['234567892', '234 567 892', 11],
  ])('groups ASCII entry without changing its symbols: %s', (value, formatted, caret) => {
    expect(sessionCodeEntry(value, value.length)).toEqual({ value: formatted, caret })
  })
  it.each(['ABC234XY0', 'ABC234XYI', 'ＡBC234XYZ', 'abc234xyz\n', 'ABC 234-XYZ', 'ABC234XYZ2', 'ABC🙂234XYZ'])('keeps invalid input visible: %s', value => {
    expect(sessionCodeEntry(value, 2)).toEqual({ value, caret: 2 })
  })
  it('preserves logical caret positions for middle editing and deletion', () => {
    expect(sessionCodeEntry('ABC 34 XYZ', 4)).toEqual({ value: 'ABC 34X YZ', caret: 3 })
    expect(sessionCodeEntry('AB234 XYZ', 2)).toEqual({ value: 'AB2 34X YZ', caret: 2 })
    expect(sessionCodeEntry('ABC 234 XYZ', 6)).toEqual({ value: 'ABC 234 XYZ', caret: 6 })
  })
})
