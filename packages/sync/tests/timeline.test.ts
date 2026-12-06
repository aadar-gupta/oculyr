import { describe, expect, it } from 'vitest'
import { createDefaultPresets } from '@oculyr/shared-types'
import { createBpmTimeline, createTimeTimeline, createTimeline, cueIndexAt } from '@oculyr/sync'
import { sampleCues } from './fixtures.js'

describe('absolute cue timelines', () => {
  const defaults = createDefaultPresets()

  it.each([1, 120, 137.5, 300])('generates a BPM timeline at %s BPM', bpm => {
    const timeline = createBpmTimeline(sampleCues(), { ...defaults.bpm, bpm })
    expect(timeline.entries[0]?.durationMs).toBe(60_000 / bpm * 4)
    expect(timeline.totalDurationMs).toBeCloseTo(60_000 / bpm * 16)
  })

  it('applies only the relevant per-cue override and preserves blank pauses', () => {
    const cues = [
      { id: 'a', position: 0, text: 'first', beatOverride: 0.5, durationOverrideMs: 1250.5 },
      { id: 'b', position: 1, text: '' },
    ]
    const bpm = createBpmTimeline(cues, defaults.bpm)
    const time = createTimeTimeline(cues, defaults.time)
    expect(bpm.entries.map(entry => entry.durationMs)).toEqual([250, 2000])
    expect(time.entries.map(entry => entry.durationMs)).toEqual([1250.5, 4000])
    expect(time.entries[1]?.cue.text).toBe('')
    expect(time.totalDurationMs).toBe(5250.5)
  })

  it('finds exact boundaries, last cue and terminal position', () => {
    const timeline = createBpmTimeline(sampleCues(), defaults.bpm)
    expect(cueIndexAt(timeline, 0)).toBe(0)
    expect(cueIndexAt(timeline, 1999.99)).toBe(0)
    expect(cueIndexAt(timeline, 2000)).toBe(1)
    expect(cueIndexAt(timeline, 7999.99)).toBe(3)
    expect(cueIndexAt(timeline, 8000)).toBe(4)
    expect(() => cueIndexAt(timeline, -1)).toThrow()
    expect(() => cueIndexAt(timeline, 8001)).toThrow()
  })

  it('allows empty scripts but not offsets beyond their length', () => {
    expect(createBpmTimeline([], defaults.bpm).totalDurationMs).toBe(0)
    expect(createTimeTimeline([], defaults.time).entries).toEqual([])
    expect(() => createBpmTimeline([], { ...defaults.bpm, startOffsetMs: 1 })).toThrow()
    expect(() => createTimeTimeline(sampleCues(), { ...defaults.time, startOffsetMs: 99_000 })).toThrow()
  })

  it('validates countdowns, manual starts, timeline overflow and unrepresentable cues', () => {
    const bpm = createBpmTimeline(sampleCues(), { ...defaults.bpm, countdownBeats: 4, startOffsetMs: 500 })
    expect(bpm.countdownMs).toBe(2000)
    expect(bpm.startOffsetMs).toBe(500)
    expect(createTimeline(sampleCues(), 'manual', defaults).mode).toBe('manual')
    expect(createTimeline([], 'manual', defaults).cues).toEqual([])
    expect(() => createTimeline(sampleCues(), 'manual', {
      ...defaults, manual: { ...defaults.manual, startCueIndex: 4 },
    })).toThrow()
    expect(() => createBpmTimeline(sampleCues(), { ...defaults.bpm, beatsPerCue: Number.MAX_VALUE })).toThrow()
    expect(() => createBpmTimeline(sampleCues(), { ...defaults.bpm, countdownBeats: Number.MAX_SAFE_INTEGER })).toThrow()
    expect(() => createBpmTimeline([
      { id: 'a', position: 0, text: '', beatOverride: 1e12 },
      { id: 'b', position: 1, text: '', beatOverride: 1e-12 },
    ], defaults.bpm)).toThrow()
    expect(Object.isFrozen(bpm)).toBe(true)
    expect(Object.isFrozen(bpm.entries[0])).toBe(true)
  })
})
