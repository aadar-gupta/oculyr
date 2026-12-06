import { describe, expect, it, vi } from 'vitest'
import { createDefaultPresets } from '@oculyr/shared-types'
import { PlaybackEngine, monotonicClock } from '@oculyr/sync'
import { fixture, sampleCues } from './fixtures.js'

describe('playback timing', () => {
  it('derives position from the absolute clock and catches up after delayed rendering', () => {
    const { engine, advance } = fixture()
    expect(engine.start().status).toBe('playing')
    expect(advance(4500)).toMatchObject({ cueIndex: 2, positionMs: 4500, cueProgress: 0.25 })
    expect(advance(3500)).toMatchObject({ status: 'ended', positionMs: 8000, progress: 1 })
    expect(engine.start().status).toBe('ended')
    expect(engine.select().status).toBe('ended')
    expect(engine.next().status).toBe('ended')
  })

  it('does not accumulate frame drift', () => {
    const { engine, setClock } = fixture()
    engine.start()
    for (let i = 1; i <= 1000; i++) {
      const now = i * 7.123
      setClock(now)
      expect(engine.tick().positionMs).toBe(now)
    }
  })

  it('keeps exact cue boundaries and neighbouring cue identities', () => {
    const { engine, advance } = fixture()
    engine.start()
    const snapshot = advance(2000)
    expect(snapshot).toMatchObject({ cueIndex: 1, cueProgress: 0 })
    expect(snapshot.currentCue?.text).toBe('')
    expect(snapshot.previousCue?.id).toBe('cue-0')
    expect(snapshot.nextCue?.id).toBe('cue-2')
  })

  it('excludes paused elapsed time and makes pause/resume idempotent', () => {
    const { engine, advance } = fixture()
    engine.resume()
    expect(engine.getSnapshot().status).toBe('idle')
    engine.start()
    advance(500)
    engine.pause()
    expect(advance(10_000).positionMs).toBe(500)
    engine.pause()
    engine.resume()
    engine.resume()
    expect(advance(500).positionMs).toBe(1000)
    expect(engine.select().status).toBe('paused')
    expect(engine.select().status).toBe('playing')
  })

  it('supports time overrides and decimal duration positions', () => {
    let now = 0
    const engine = new PlaybackEngine({
      mode: 'time', clock: () => now,
      cues: [{ id: 'a', position: 0, text: '', durationOverrideMs: 1234.5 }, ...sampleCues().slice(1)],
    })
    engine.start()
    now = 1234.5
    expect(engine.tick()).toMatchObject({ cueIndex: 1, positionMs: 1234.5, cueProgress: 0 })
  })

  it('rejects invalid or backwards clocks without corrupting the cached snapshot', () => {
    const { engine, setClock } = fixture()
    engine.start()
    setClock(100)
    const snapshot = engine.tick()
    setClock(99)
    expect(() => engine.tick()).toThrow('monotonic')
    expect(engine.getSnapshot()).toBe(snapshot)
    setClock(NaN)
    expect(() => engine.tick()).toThrow()
    expect(Number.isFinite(monotonicClock())).toBe(true)
    expect(new PlaybackEngine({ cues: sampleCues() }).start().status).toBe('playing')
  })
})

describe('countdown and start positions', () => {
  it('runs beat countdown before the offset and pauses/resumes its remaining time', () => {
    const defaults = createDefaultPresets()
    const { engine, advance } = fixture('bpm', {
      ...defaults, bpm: { ...defaults.bpm, countdownBeats: 4, startOffsetMs: 2000 },
    })
    expect(engine.start()).toMatchObject({ status: 'countdown', countdownBeatsRemaining: 4, positionMs: 2000 })
    expect(advance(500).countdownBeatsRemaining).toBe(3)
    engine.pause()
    expect(advance(30_000).countdownRemainingMs).toBe(1500)
    engine.resume()
    expect(advance(2000)).toMatchObject({ status: 'playing', positionMs: 2500, countdownRemainingMs: 0 })
    expect(engine.restart()).toMatchObject({ status: 'countdown', positionMs: 2000 })
    expect(engine.stop()).toMatchObject({ status: 'idle', positionMs: 2000 })
  })

  it('does not display an extra countdown beat due to floating-point rounding at any integer BPM', () => {
    const defaults = createDefaultPresets()
    for (let bpm = 1; bpm <= 300; bpm++) {
      const { engine } = fixture('bpm', {
        ...defaults, bpm: { ...defaults.bpm, bpm, countdownBeats: 7 },
      })
      expect(engine.start().countdownBeatsRemaining, `${bpm} BPM`).toBe(7)
    }
  })

  it('supports timed countdown and select-to-pause before manual advancement', () => {
    const defaults = createDefaultPresets()
    const { engine, advance } = fixture('manual', {
      ...defaults, manual: { startCueIndex: 2, countdownMs: 1500 },
    })
    expect(engine.start()).toMatchObject({ status: 'countdown', cueIndex: 2, positionMs: null })
    expect(engine.select().status).toBe('paused')
    advance(1000)
    engine.select()
    expect(advance(1500).status).toBe('playing')
    expect(engine.select().cueIndex).toBe(3)
    expect(engine.select()).toMatchObject({ status: 'ended', progress: 1 })
  })

  it('starts ended for empty scripts or a start offset exactly at the end', () => {
    for (const mode of ['bpm', 'time', 'manual'] as const) {
      const engine = new PlaybackEngine({ cues: [], mode, clock: () => 0 })
      expect(engine.getSnapshot()).toMatchObject({ cueIndex: -1, currentCue: null, cueProgress: null })
      expect(engine.start()).toMatchObject({ status: 'ended', progress: 1 })
      expect(engine.previous().status).toBe('ended')
      expect(() => engine.seekCue(0)).toThrow()
      engine.switchMode(mode === 'bpm' ? 'manual' : 'bpm')
      engine.stop()
      expect(engine.next().status).toBe('ended')
    }
    const defaults = createDefaultPresets()
    const { engine } = fixture('time', {
      ...defaults, time: { ...defaults.time, startOffsetMs: 16_000 },
    })
    expect(engine.start().status).toBe('ended')
  })
})

describe('navigation and mode changes', () => {
  it('advances manual mode only on explicit commands', () => {
    const { engine, advance } = fixture('manual')
    engine.start()
    expect(advance(1_000_000)).toMatchObject({ cueIndex: 0, cueProgress: null, positionMs: null })
    expect(engine.select().cueIndex).toBe(1)
    expect(engine.previous().cueIndex).toBe(0)
    expect(engine.previous().cueIndex).toBe(0)
    expect(engine.seekCue(3).cueIndex).toBe(3)
    expect(engine.next().status).toBe('ended')
    expect(engine.previous()).toMatchObject({ cueIndex: 3, status: 'paused' })
    expect(engine.resume().status).toBe('playing')
    expect(() => engine.seekPosition(500)).toThrow()
  })

  it('seeks cues and time, cancels countdown, and keeps paused seeks paused', () => {
    const defaults = createDefaultPresets()
    const { engine, advance } = fixture('time', {
      ...defaults, time: { ...defaults.time, countdownMs: 4000 },
    })
    engine.start()
    expect(engine.seekCue(2)).toMatchObject({ cueIndex: 2, status: 'playing', countdownRemainingMs: 0 })
    expect(advance(500).positionMs).toBe(8500)
    engine.pause()
    expect(engine.seekPosition(5000)).toMatchObject({ status: 'paused', cueIndex: 1, positionMs: 5000 })
    expect(engine.seekPosition(16_000).status).toBe('ended')
    expect(engine.seekPosition(2500)).toMatchObject({ status: 'paused', cueIndex: 0 })
    expect(engine.seekCue(0).positionMs).toBe(0)
    expect(() => engine.seekCue(-1)).toThrow()
    expect(() => engine.seekCue(0.5)).toThrow()
    expect(() => engine.seekCue(4)).toThrow()
    expect(() => engine.seekPosition(16_001)).toThrow()
  })

  it('preserves cue and running/paused/ended state while resetting progress on mode change', () => {
    const { engine, advance } = fixture()
    engine.start()
    advance(4500)
    expect(engine.switchMode('manual')).toMatchObject({ cueIndex: 2, status: 'playing' })
    expect(advance(99_000).cueIndex).toBe(2)
    expect(engine.switchMode('time')).toMatchObject({ cueIndex: 2, positionMs: 8000, cueProgress: 0 })
    engine.pause()
    expect(engine.switchMode('bpm')).toMatchObject({ status: 'paused', cueIndex: 2 })
    engine.seekCue(3)
    engine.next()
    expect(engine.switchMode('manual').status).toBe('ended')
    expect(engine.switchMode('bpm').status).toBe('ended')
    expect(engine.switchMode('bpm').status).toBe('ended')
  })

  it('keeps all mode settings and validates inactive presets before accepting them', () => {
    const defaults = createDefaultPresets()
    const { engine } = fixture()
    const bpm = { ...defaults.bpm, bpm: 90, countdownBeats: 2 }
    engine.setPreset('bpm', bpm)
    engine.setPreset('time', { ...defaults.time, durationMs: 1250 })
    expect(engine.getSnapshot().presets.bpm).toEqual(bpm)
    expect(engine.start().countdownBeatsRemaining).toBe(2)
    expect(() => engine.setPreset('manual', { countdownMs: 0, startCueIndex: 99 })).toThrow()
    expect(engine.getSnapshot().presets.manual).toEqual(defaults.manual)
    engine.switchMode('time')
    expect(engine.getSnapshot().presets.bpm).toEqual(bpm)
    engine.setPreset('time', { ...defaults.time, durationMs: 1500 })
    expect(engine.getSnapshot().cueProgress).toBe(0)
  })

  it('applies target mode starts while idle but keeps the current cue in a running session', () => {
    const { engine } = fixture()
    engine.setPreset('manual', { countdownMs: 1000, startCueIndex: 2 })
    expect(engine.switchMode('manual')).toMatchObject({ status: 'idle', cueIndex: 2, countdownRemainingMs: 1000 })
    engine.start()
    expect(engine.switchMode('time')).toMatchObject({ status: 'playing', cueIndex: 2, countdownRemainingMs: 0 })
  })
})

describe('observable snapshots and state invariants', () => {
  it('notifies only when something changes and unsubscribe removes the listener', () => {
    const { engine } = fixture()
    const listener = vi.fn()
    const unsubscribe = engine.subscribe(listener)
    const initial = engine.getSnapshot()
    expect(engine.tick()).toBe(initial)
    expect(listener).not.toHaveBeenCalled()
    engine.start()
    expect(listener).toHaveBeenCalledTimes(1)
    engine.start()
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    engine.pause()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(Object.isFrozen(engine.getSnapshot())).toBe(true)
    expect(Object.isFrozen(engine.getSnapshot().currentCue)).toBe(true)
    expect(Object.isFrozen(engine.getSnapshot().presets.time)).toBe(true)
  })

  it('maintains valid snapshots through 6,000 deterministic command transitions', () => {
    for (const mode of ['bpm', 'time', 'manual'] as const) {
      const { engine, setClock } = fixture(mode)
      let now = 0
      let random = 123456
      const commands = [
        () => engine.start(), () => engine.pause(), () => engine.resume(),
        () => engine.select(), () => engine.next(), () => engine.previous(),
        () => engine.seekCue(2), () => engine.switchMode('manual'),
        () => engine.switchMode('bpm'), () => engine.switchMode('time'),
        () => engine.restart(), () => engine.stop(),
      ]
      for (let i = 0; i < 2000; i++) {
        random = (random * 1664525 + 1013904223) >>> 0
        now += random % 1000
        setClock(now)
        commands[random % commands.length]!()
        const state = engine.getSnapshot()
        expect(state.progress).toBeGreaterThanOrEqual(0)
        expect(state.progress).toBeLessThanOrEqual(1)
        expect(state.cueIndex).toBeGreaterThanOrEqual(0)
        expect(state.cueIndex).toBeLessThan(4)
        if (state.mode === 'manual') expect(state.positionMs).toBeNull()
        else {
          expect(state.positionMs).toBeGreaterThanOrEqual(0)
          expect(state.positionMs).toBeLessThanOrEqual(state.durationMs!)
        }
      }
    }
  })
})
