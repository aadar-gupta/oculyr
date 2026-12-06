import { describe, expect, it } from 'vitest'
import { STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS } from '@oculyr/shared-types'
import { decimalInput, dialPosition, timingInput, timingText } from '../src/timing-values.js'

describe('Live timing values', () => {
  it.each(['', '-1', 'NaN', 'Infinity', '1e3', '1,25', '1.2.3'])('rejects invalid decimal %s', text => {
    expect(() => decimalInput(text, 'value')).toThrow()
  })
  it('preserves valid fractional input and validates mode bounds in milliseconds', () => {
    expect(timingInput('120.5', 'bpm')).toBe(120.5)
    expect(timingInput('1.2345', 'time')).toBe(1234.5)
    expect(timingInput('600', 'time')).toBe(600_000)
    expect(() => timingInput('0.9', 'time')).toThrow()
    expect(() => timingInput('301', 'bpm')).toThrow()
    expect(() => decimalInput('9'.repeat(400), 'value')).toThrow()
  })
  it('positions custom values between stops without snapping and formats their units', () => {
    expect(dialPosition(120.5, STANDARD_BPM_VALUES)).toBe(119.5)
    expect(dialPosition(1250, STANDARD_DURATION_VALUES_MS)).toBe(0.25)
    expect(dialPosition(1, STANDARD_BPM_VALUES)).toBe(0)
    expect(dialPosition(300, STANDARD_BPM_VALUES)).toBe(299)
    expect(dialPosition(301, STANDARD_BPM_VALUES)).toBe(299)
    expect(timingText(1250, 'time')).toBe('1.25 seconds')
    expect(timingText(120.5, 'bpm')).toBe('120.5 BPM')
  })
})
