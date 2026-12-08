import { describe, expect, it } from 'vitest'
import { STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS } from '@oculyr/shared-types'
import { adjustTiming, decimalInput, dialPosition, normalizeLivePresets, timingInput, timingText, timingProblem } from '../src/timing-values.js'
import { createDefaultPresets, ValidationError } from '@oculyr/shared-types'

describe('Live timing values', () => {
  it.each([
    ['BPM', 'exact'], ['bpm', 'exact'], ['Seconds', 'exact'], ['durationMs', 'exact'],
    ['Beats per cue', 'beats'], ['beatsPerCue', 'beats'],
    ['Start offset', 'offset'], ['startOffsetMs', 'offset'],
    ['Count in', 'countdown'], ['countdown', 'countdown'], ['countdownMs', 'countdown'], ['countdownBeats', 'countdown'],
  ])('maps %s to concise editable %s feedback without reflecting diagnostics', (field, expected) => {
    const problem = timingProblem(new ValidationError(field, 'untrusted diagnostic marker'))
    expect(problem.field).toBe(expected)
    expect(problem.message.length).toBeLessThanOrEqual(40)
    expect(problem.message).not.toContain('untrusted')
  })
  it('uses fixed fallback feedback for unknown errors and validation fields', () => {
    for (const error of [new Error('untrusted'), null, new ValidationError('unknown', 'untrusted')]) {
      expect(timingProblem(error)).toEqual({ field: 'unknown', message: 'Check the timing values.' })
    }
  })
  it.each(['', '-1', 'NaN', 'Infinity', '1e3', '1,25', '1.2.3'])('rejects invalid decimal %s', text => {
    expect(() => decimalInput(text, 'value')).toThrow()
  })
  it.each([
    [120, -10, 110], [120, -1, 119], [120, 1, 121], [120, 10, 130],
    [5, -10, 1], [295, 10, 300], [1, -1, 1], [300, 1, 300],
  ] as const)('adjusts BPM %s by %s to %s', (value, step, expected) => {
    expect(adjustTiming(value, 'bpm', step)).toBe(expected)
  })
  it('uses standard time stops and rounds only BPM in saved presets', () => {
    expect(adjustTiming(59_000, 'time', 1)).toBe(60_000)
    expect(adjustTiming(1000, 'time', 10)).toBe(11_000)
    expect(adjustTiming(600_000, 'time', 10)).toBe(600_000)
    const defaults = createDefaultPresets()
    const normalized = normalizeLivePresets({
      ...defaults, bpm: { ...defaults.bpm, bpm: 87.5, beatsPerCue: 0.5 },
      time: { ...defaults.time, durationMs: 1234.5 },
    })
    expect(normalized.bpm.bpm).toBe(88)
    expect(normalized.bpm.beatsPerCue).toBe(0.5)
    expect(normalized.time.durationMs).toBe(1234.5)
  })
  it('preserves valid fractional input and validates mode bounds in milliseconds', () => {
    expect(timingInput('120.5', 'bpm')).toBe(121)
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
    expect(timingText(120.5, 'bpm')).toBe('121 BPM')
  })
})
