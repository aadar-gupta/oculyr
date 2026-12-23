import { describe, expect, it } from 'vitest'
import { cuePreview } from '../src/cue-preview.js'

describe('neighbor cue previews', () => {
  it('preserves empty, whitespace and exactly 80 code points unchanged', () => {
    for (const text of ['', '  First  ', '界'.repeat(80), '😀'.repeat(80)]) expect(cuePreview(text)).toBe(text)
  })
  it('adds a display ellipsis after 80 complete Unicode code points without changing source text', () => {
    const text = '😀界'.repeat(70) + ' full ending'
    expect(cuePreview(text)).toBe('😀界'.repeat(40) + '…')
    expect(text).toBe('😀界'.repeat(70) + ' full ending')
    expect(cuePreview(' '.repeat(81))).toBe(' '.repeat(80) + '…')
  })
})
