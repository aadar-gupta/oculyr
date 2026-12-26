import { describe, expect, it } from 'vitest'
import { createDefaultPresets } from '@oculyr/shared-types'
import type { PlaybackSnapshot } from '@oculyr/sync'
import { bpmBeat } from '../src/bpm-beat.js'

const base = { mode: 'bpm', status: 'playing', positionMs: 0, countdownRemainingMs: 0,
  presets: createDefaultPresets() } satisfies Pick<PlaybackSnapshot, 'mode' | 'status' | 'positionMs' | 'countdownRemainingMs' | 'presets'>
describe('timeline-derived BPM display', () => {
  it.each([3, 6, 12])('wraps after %i configured beats', beatsPerCue => {
    const presets = { ...base.presets, bpm: { ...base.presets.bpm, beatsPerCue } }
    expect(bpmBeat({ ...base, presets, positionMs: (beatsPerCue - 1) * 500 })).toBe(beatsPerCue)
    expect(bpmBeat({ ...base, presets, positionMs: beatsPerCue * 500 })).toBe(1)
  })
  it.each([[0, 1], [499.9, 1], [500, 2], [1000, 3], [1500, 4], [2000, 1], [4350, 1], [5500, 4]])('maps %s ms to beat %s', (positionMs, beat) => {
    expect(bpmBeat({ ...base, positionMs })).toBe(beat)
  })
  it('keeps paused position and fractional cue settings without a separate clock', () => {
    const snapshot = { ...base, status: 'paused' as const, positionMs: 750,
      presets: { ...base.presets, bpm: { ...base.presets.bpm, beatsPerCue: 0.5 } } }
    expect(bpmBeat(snapshot)).toBe(2)
    expect(bpmBeat(snapshot)).toBe(2)
  })
  it.each(['idle', 'countdown', 'ended'] as const)('is absent while %s', status => {
    expect(bpmBeat({ ...base, status })).toBeNull()
  })
  it.each(['time', 'manual'] as const)('is absent in %s', mode => {
    expect(bpmBeat({ ...base, mode })).toBeNull()
  })
  it('is absent during paused count-in and rejects invalid clock positions or BPM', () => {
    expect(bpmBeat({ ...base, status: 'paused', countdownRemainingMs: 500 })).toBeNull()
    for (const positionMs of [null, NaN, Infinity, -1]) expect(bpmBeat({ ...base, positionMs })).toBeNull()
    for (const bpm of [NaN, Infinity, 0, 301]) {
      expect(bpmBeat({ ...base, presets: { ...base.presets, bpm: { ...base.presets.bpm, bpm } } })).toBeNull()
    }
    expect(bpmBeat({ ...base, positionMs: (60_000 / 93) * 3,
      presets: { ...base.presets, bpm: { ...base.presets.bpm, bpm: 93 } } })).toBe(4)
  })
})
