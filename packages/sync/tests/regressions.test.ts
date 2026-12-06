import { describe, expect, it } from 'vitest'
import {
  BPM_TAP_RESET_MS, DUPLICATE_TAP_THRESHOLD_MS, TIME_TAP_RESET_MS,
  createDefaultPresets,
} from '@oculyr/shared-types'
import {
  PlaybackEngine, TapMeasurement, createBpmTimeline, createTimeTimeline, cueIndexAt,
} from '@oculyr/sync'
import { fixture, sampleCues } from './fixtures.js'

describe('fractional and long-running timing regressions', () => {
  it('reports exactly complete cue progress at the end for all 300 integer BPMs', () => {
    const defaults = createDefaultPresets()
    const cues = sampleCues(10)
    for (let bpm = 1; bpm <= 300; bpm++) {
      let now = 0
      const presets = { ...defaults, bpm: { ...defaults.bpm, bpm } }
      const engine = new PlaybackEngine({ cues, presets, clock: () => now })
      engine.start()
      now = createBpmTimeline(cues, presets.bpm).totalDurationMs
      expect(engine.tick(), `${bpm} BPM`).toMatchObject({
        status: 'ended', cueIndex: 9, cueProgress: 1, progress: 1,
      })
    }
  })

  it('counts down across a fractional beat and transitions on its exact boundary', () => {
    const defaults = createDefaultPresets()
    const { engine, advance } = fixture('bpm', {
      ...defaults, bpm: { ...defaults.bpm, countdownBeats: 0.5 },
    })
    expect(engine.start().countdownBeatsRemaining).toBe(1)
    expect(advance(249.5)).toMatchObject({
      status: 'countdown', countdownBeatsRemaining: 1, countdownRemainingMs: 0.5,
    })
    expect(advance(0.5)).toMatchObject({
      status: 'playing', countdownBeatsRemaining: 0, positionMs: 0,
    })
    expect(advance(500).positionMs).toBe(500)
  })

  it('handles a nonzero clock origin and multi-minute time cues without interval drift', () => {
    let now = 12_345
    const defaults = createDefaultPresets()
    const engine = new PlaybackEngine({
      cues: sampleCues(), mode: 'time', clock: () => now,
      presets: { ...defaults, time: { ...defaults.time, durationMs: 600_000 } },
    })
    engine.start()
    now += 900_000
    expect(engine.tick()).toMatchObject({ cueIndex: 1, positionMs: 900_000, cueProgress: 0.5 })
    engine.pause()
    now += 3_600_000
    engine.resume()
    now += 300_000
    expect(engine.tick()).toMatchObject({ cueIndex: 2, positionMs: 1_200_000, cueProgress: 0 })
  })

  it('keeps binary lookup consistent with a linear oracle on varied decimal cue lengths', () => {
    const cues = sampleCues(64).map((cue, index) => ({
      ...cue, durationOverrideMs: 1000 + (index * 977 % 12_000) + index / 10,
    }))
    const timeline = createTimeTimeline(cues, createDefaultPresets().time)
    for (const entry of timeline.entries) {
      for (const position of [entry.startMs, entry.startMs + entry.durationMs / 2, entry.endMs]) {
        const linear = timeline.entries.findIndex(candidate => position < candidate.endMs)
        expect(cueIndexAt(timeline, position)).toBe(linear === -1 ? cues.length : linear)
      }
    }
    expect(cueIndexAt(createTimeTimeline([], createDefaultPresets().time), 0)).toBe(0)
  })

  it('rejects cumulative timeline overflow even when each cue duration fits', () => {
    const cues = sampleCues(3).map(cue => ({ ...cue, beatOverride: 8e12 }))
    expect(() => createBpmTimeline(cues, createDefaultPresets().bpm)).toThrow('timeline.totalDurationMs')
  })
})

describe('atomic configuration and state isolation', () => {
  it.each(['bpm', 'time', 'manual'] as const)(
    'preserves a %s session when commands or presets are invalid', mode => {
      const { engine, advance, setClock } = fixture(mode)
      engine.start()
      advance(500)
      const previous = engine.getSnapshot()
      setClock(1000)
      for (const invalidCommand of [
        () => engine.seekCue(99),
        () => engine.seekCue(NaN),
        () => engine.switchMode('invalid' as never),
        () => engine.setPreset('time', {
          ...previous.presets.time, durationMs: Infinity,
        }),
        () => engine.setPreset('manual', {
          ...previous.presets.manual, startCueIndex: 99,
        }),
      ]) {
        expect(invalidCommand).toThrow()
        expect(engine.getSnapshot()).toBe(previous)
      }
      expect(engine.tick().status).toBe('playing')
      expect(engine.getSnapshot().positionMs).toBe(mode === 'manual' ? null : 1000)
    },
  )

  it('does not reset automatic playback or its countdown when an inactive preset changes', () => {
    const defaults = createDefaultPresets()
    const { engine, advance } = fixture('bpm', {
      ...defaults, bpm: { ...defaults.bpm, countdownBeats: 4 },
    })
    engine.start()
    advance(500)
    engine.setPreset('time', { ...defaults.time, durationMs: 2000 })
    expect(engine.getSnapshot()).toMatchObject({ status: 'countdown', countdownRemainingMs: 1500 })
    expect(advance(2000)).toMatchObject({ status: 'playing', positionMs: 500 })
    engine.setPreset('manual', { countdownMs: 0, startCueIndex: 2 })
    expect(advance(500).positionMs).toBe(1000)
  })

  it('preserves paused state on an active-preset change and ignores its offset mid-session', () => {
    const { engine, advance } = fixture('time')
    engine.start()
    advance(5000)
    engine.pause()
    engine.setPreset('time', { durationMs: 2000, countdownMs: 5000, startOffsetMs: 6000 })
    expect(engine.getSnapshot()).toMatchObject({
      cueIndex: 1, status: 'paused', positionMs: 2000, countdownRemainingMs: 0,
    })
    engine.resume()
    expect(advance(1000)).toMatchObject({ status: 'playing', cueIndex: 1, positionMs: 3000 })
    expect(engine.restart()).toMatchObject({
      status: 'countdown', cueIndex: 3, positionMs: 6000, countdownRemainingMs: 5000,
    })
  })

  it('rejects an inactive offset outside its own timeline without changing saved settings', () => {
    const { engine } = fixture()
    const previous = engine.getSnapshot()
    expect(() => engine.setPreset('time', {
      ...previous.presets.time, startOffsetMs: 20_000,
    })).toThrow()
    expect(engine.getSnapshot()).toBe(previous)
  })

  it('retains old immutable snapshots and copies caller-owned cues and presets', () => {
    const cues = sampleCues().map(cue => ({ ...cue }))
    const defaults = createDefaultPresets()
    const bpm = { ...defaults.bpm }
    const engine = new PlaybackEngine({
      cues, presets: { ...defaults, bpm }, clock: () => 0,
    })
    const old = engine.getSnapshot()
    cues[0]!.text = 'Changed outside engine'
    cues.reverse()
    bpm.bpm = 200
    expect(old.currentCue?.text).toBe('Cue 0')
    expect(old.presets.bpm.bpm).toBe(120)
    engine.setPreset('bpm', { ...defaults.bpm, bpm: 90 })
    expect(old.presets.bpm.bpm).toBe(120)
    expect(engine.getSnapshot().presets.bpm.bpm).toBe(90)
    expect(old.status).toBe('idle')
  })

  it('uses sorted cue indices, not potentially gapped stored positions, for navigation', () => {
    const engine = new PlaybackEngine({
      cues: [
        { id: 'later', position: 15, text: 'Later' },
        { id: 'first', position: 5, text: 'First' },
      ],
      mode: 'manual', clock: () => 0,
    })
    expect(engine.start().currentCue?.id).toBe('first')
    expect(engine.select()).toMatchObject({ cueIndex: 1, currentCue: { id: 'later' } })
    expect(engine.select().status).toBe('ended')
  })
})

describe('tap rejection, reset and confirmation boundaries', () => {
  it.each(['bpm', 'time'] as const)('accepts exactly the duplicate threshold in %s mode', mode => {
    const taps = new TapMeasurement(mode)
    taps.tap(0)
    expect(taps.tap(DUPLICATE_TAP_THRESHOLD_MS - 0.001).accepted).toBe(false)
    expect(taps.tap(DUPLICATE_TAP_THRESHOLD_MS).accepted).toBe(true)
    expect(taps.getSnapshot().intervalsMs).toEqual([DUPLICATE_TAP_THRESHOLD_MS])
    expect(taps.getSnapshot().canConfirm).toBe(false)
  })

  it.each([['bpm', BPM_TAP_RESET_MS], ['time', TIME_TAP_RESET_MS]] as const)(
    'only resets %s history strictly after its threshold', (mode, threshold) => {
      const taps = new TapMeasurement(mode)
      taps.tap(0)
      expect(taps.tap(threshold).resetByInactivity).toBe(false)
      expect(taps.getSnapshot().tapCount).toBe(2)
      expect(taps.tap(2 * threshold + 0.5).resetByInactivity).toBe(true)
      expect(taps.getSnapshot()).toMatchObject({
        tapCount: 1, measuredValue: null, canConfirm: false, stability: 'collecting',
      })
      taps.reset()
      for (const timestamp of [0, 1500, 3000, 4500]) taps.tap(timestamp)
      expect(taps.getSnapshot().canConfirm).toBe(true)
    },
  )

  it('cannot reach four taps through rejected duplicate activations', () => {
    const taps = new TapMeasurement('bpm')
    taps.tap(0)
    taps.tap(500)
    for (const timestamp of [500, 501, 510, 520, 530]) taps.tap(timestamp)
    taps.tap(1000)
    expect(taps.getSnapshot().tapCount).toBe(3)
    expect(() => taps.confirm()).toThrow()
    taps.tap(1500)
    expect(taps.confirm()).toEqual({ mode: 'bpm', bpm: 120 })
  })

  it('calculates numeric stability and preserves earlier snapshots after resets', () => {
    const taps = new TapMeasurement('time')
    for (const timestamp of [0, 1000, 2250, 3750]) taps.tap(timestamp)
    const old = taps.getSnapshot()
    expect(old.averageIntervalMs).toBe(1250)
    expect(old.variation).toBeCloseTo(Math.sqrt(125_000 / 3) / 1250)
    expect(old.stability).toBe('variable')
    expect(taps.confirm()).toEqual({ mode: 'time', durationMs: 1250 })
    taps.reset()
    expect(old.tapCount).toBe(4)
    expect(old.intervalsMs).toEqual([1000, 1250, 1500])
    expect(taps.getSnapshot().intervalsMs).toEqual([])
  })
})
