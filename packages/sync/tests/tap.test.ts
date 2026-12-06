import { describe, expect, it } from 'vitest'
import { BPM_TAP_RESET_MS, TIME_TAP_RESET_MS } from '@oculyr/shared-types'
import { TapMeasurement } from '@oculyr/sync'

describe('tap measurement', () => {
  it('starts empty and requires four accepted taps', () => {
    const taps = new TapMeasurement('bpm')
    expect(taps.getSnapshot()).toMatchObject({
      tapCount: 0, measuredValue: null, averageIntervalMs: null,
      variation: null, stability: 'collecting', canConfirm: false,
    })
    expect(() => taps.confirm()).toThrow()
    for (const timestamp of [0, 500, 1000]) taps.tap(timestamp)
    expect(taps.getSnapshot().canConfirm).toBe(false)
    taps.tap(1500)
    expect(taps.confirm()).toEqual({ mode: 'bpm', bpm: 120 })
    expect(taps.getSnapshot()).toMatchObject({ tapCount: 4, canConfirm: true, stability: 'stable' })
  })

  it('averages intervals rather than averaging BPM estimates', () => {
    const taps = new TapMeasurement('bpm')
    for (const timestamp of [0, 400, 1000, 1500]) taps.tap(timestamp)
    expect(taps.getSnapshot().averageIntervalMs).toBe(500)
    expect(taps.getSnapshot().measuredValue).toBe(120)
    expect(taps.getSnapshot().stability).toBe('variable')
  })

  it('uses only eight recent intervals while reporting total accepted taps', () => {
    const taps = new TapMeasurement('bpm')
    taps.tap(0)
    taps.tap(1000)
    for (let i = 1; i <= 8; i++) taps.tap(1000 + i * 500)
    expect(taps.getSnapshot().intervalsMs).toEqual(Array.from({ length: 8 }, () => 500))
    expect(taps.getSnapshot().tapCount).toBe(10)
    expect(taps.confirm()).toEqual({ mode: 'bpm', bpm: 120 })
  })

  it.each([NaN, Infinity, -1])('rejects impossible timestamp %s without adding a tap', timestamp => {
    const taps = new TapMeasurement('time')
    expect(taps.tap(timestamp)).toMatchObject({ accepted: false, reason: 'invalid-timestamp' })
    expect(taps.getSnapshot().tapCount).toBe(0)
  })

  it('rejects duplicates/backwards clocks without changing the accepted baseline', () => {
    const taps = new TapMeasurement('bpm')
    taps.tap(1000)
    expect(taps.tap(1000).reason).toBe('duplicate')
    expect(taps.tap(1050).reason).toBe('duplicate')
    expect(taps.tap(900).reason).toBe('non-monotonic')
    taps.tap(1500)
    expect(taps.getSnapshot().intervalsMs).toEqual([500])
    expect(taps.getSnapshot().tapCount).toBe(2)
  })

  it.each([
    ['bpm', 60_000, 1], ['bpm', 200, 300],
    ['time', 1000, 1000], ['time', 600_000, 600_000], ['time', 1234.5, 1234.5],
  ] as const)('confirms %s intervals of %s ms at the boundary or decimal value', (mode, interval, expected) => {
    const taps = new TapMeasurement(mode)
    for (let i = 0; i < 4; i++) taps.tap(i * interval)
    expect(taps.getSnapshot().measuredValue).toBeCloseTo(expected)
    expect(taps.getSnapshot().boundary).toBeNull()
    expect(taps.getSnapshot().canConfirm).toBe(true)
    expect(Object.isFrozen(taps.confirm())).toBe(true)
  })

  it.each([
    ['bpm', 100, 'above-maximum'], ['bpm', 64_000, 'below-minimum'],
    ['time', 500, 'below-minimum'], ['time', 610_000, 'above-maximum'],
  ] as const)('reports %s out-of-range measurements instead of clamping', (mode, interval, boundary) => {
    const taps = new TapMeasurement(mode)
    for (let i = 0; i < 4; i++) taps.tap(i * interval)
    expect(taps.getSnapshot().boundary).toBe(boundary)
    expect(taps.getSnapshot().canConfirm).toBe(false)
    expect(() => taps.confirm()).toThrow()
  })

  it.each([['bpm', BPM_TAP_RESET_MS], ['time', TIME_TAP_RESET_MS]] as const)(
    'resets %s measurement after its inactivity threshold', (mode, threshold) => {
      const taps = new TapMeasurement(mode)
      taps.tap(0)
      const result = taps.tap(threshold + 1)
      expect(result.resetByInactivity).toBe(true)
      expect(result.snapshot.tapCount).toBe(1)
      expect(result.snapshot.intervalsMs).toEqual([])
      expect(taps.reset().tapCount).toBe(0)
    },
  )

  it('accepts injected clocks and exposes immutable snapshots', () => {
    let now = 0
    const taps = new TapMeasurement('time', () => now)
    taps.tap()
    now = 1250
    const result = taps.tap()
    expect(result.snapshot.measuredValue).toBe(1250)
    expect(result.snapshot).toBe(taps.getSnapshot())
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.snapshot.intervalsMs)).toBe(true)
    expect(() => new TapMeasurement('manual' as never)).toThrow()
  })
})
