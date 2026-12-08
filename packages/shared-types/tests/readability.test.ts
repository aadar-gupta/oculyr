import { describe, expect, it } from 'vitest'
import { countCueCharacters, cueLengthIssues, MAX_CUE_CHARACTERS, parseCue } from '../src/index.js'

describe('session cue readability policy', () => {
  it.each([
    ['', 0], [' \t ', 3], ['é', 1], ['e\u0301', 2], ['界', 1],
    ['🙂', 1], ['👩‍👩‍👧‍👦', 7], ['A\r\nB', 4],
  ])('counts code points without trimming, normalization or UTF-16 overcounting (%j)', (text, expected) => {
    expect(countCueCharacters(text)).toBe(expected)
  })
  it.each(['x', '界', '🙂'])('permits zero through exactly 80 characters, flagging 81 (%s)', glyph => {
    expect(MAX_CUE_CHARACTERS).toBe(80)
    for (const count of [0, 1, 79, 80]) expect(cueLengthIssues([{ text: glyph.repeat(count) }])).toEqual([])
    expect(cueLengthIssues([{ text: glyph.repeat(81) }])).toEqual([{ line: 1, characters: 81 }])
  })
  it('preserves blank-line numbering and returns immutable metadata without private text', () => {
    const cues = Object.freeze([
      Object.freeze({ text: '' }), Object.freeze({ text: 'a'.repeat(81) }),
      Object.freeze({ text: 'ok' }), Object.freeze({ text: 'b'.repeat(82) }), Object.freeze({ text: '' }),
    ])
    const before = JSON.stringify(cues)
    const issues = cueLengthIssues(cues)
    expect(issues).toEqual([{ line: 2, characters: 81 }, { line: 4, characters: 82 }])
    expect(Object.isFrozen(issues)).toBe(true)
    expect(issues.every(issue => Object.isFrozen(issue))).toBe(true)
    expect(JSON.stringify(issues)).not.toContain('aaaa')
    expect(JSON.stringify(cues)).toBe(before)
    expect(cueLengthIssues([])).toEqual([])
    expect(cueLengthIssues([{ text: ' '.repeat(81) }])).toEqual([{ line: 1, characters: 81 }])
  })
  it('leaves the saved-document parser compatible with old long cues and timing overrides', () => {
    const original = { id: 'legacy', position: 4, text: 'legacy '.repeat(100),
      beatOverride: 0.5, durationOverrideMs: 1234.5 }
    expect(parseCue(original)).toEqual(original)
    expect(cueLengthIssues([original])).toEqual([{ line: 1, characters: 700 }])
  })
})
