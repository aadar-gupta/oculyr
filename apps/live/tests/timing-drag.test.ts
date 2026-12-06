import { describe, expect, it } from 'vitest'
import { TimingDrag } from '../src/timing-drag.js'

describe('relative timing drag', () => {
  it('preserves custom values through pointer down, jitter and a normal tap', () => {
    const drag = new TimingDrag()
    expect(drag.begin(1, 50, 20, 500, 1234.5, 'time')).toBe(true)
    expect(drag.pointerId).toBe(1)
    expect(drag.move(1, 51, 21)).toEqual({ recognized: false, value: null })
    expect(drag.end(1)).toBe(true)
    expect(drag.pointerId).toBeNull()
    expect(drag.consumeActivation()).toBe(false)
  })

  it('uses starting value plus relative displacement, reverses cleanly, and clamps without wrap', () => {
    const drag = new TimingDrag()
    drag.begin(1, 200, 100, 299, 120, 'bpm')
    expect(drag.move(1, 210, 100).value).toBe(130)
    expect(drag.move(1, 220, 100).value).toBe(140)
    expect(drag.move(1, 190, 100).value).toBe(110)
    expect(drag.move(1, 200, 100).value).toBe(120)
    expect(drag.move(1, 10_000, 100).value).toBe(300)
    expect(drag.move(1, -10_000, 100).value).toBe(1)
    drag.end(1)
    expect(drag.consumeActivation()).toBe(true)
    expect(drag.consumeActivation()).toBe(false)
  })

  it('scales movement from measured width rather than a hardcoded device size', () => {
    for (const width of [299, 598, 1196]) {
      const drag = new TimingDrag()
      drag.begin(1, 0, 0, width, 120, 'bpm')
      expect(drag.move(1, width * 10 / 299, 0).value).toBe(130)
    }
  })

  it('steps custom time values intentionally and preserves decimal values on return to the origin', () => {
    const drag = new TimingDrag()
    drag.begin(1, 100, 100, 680, 1234.5, 'time')
    expect(drag.move(1, 110, 100).value).toBe(2000)
    expect(drag.move(1, 90, 100).value).toBe(1000)
    expect(drag.move(1, 100, 100).value).toBe(1234.5)
  })

  it('moves between whole-minute standard stops and respects time bounds', () => {
    const drag = new TimingDrag()
    drag.begin(1, 100, 100, 680, 59_000, 'time')
    expect(drag.move(1, 110, 100).value).toBe(60_000)
    expect(drag.move(1, 120, 100).value).toBe(120_000)
    expect(drag.move(1, 1000, 100).value).toBe(600_000)
    expect(drag.move(1, -1000, 100).value).toBe(1000)
  })

  it('ignores a vertical or tied-axis gesture for its whole lifetime and suppresses its click', () => {
    for (const [x, y] of [[0, 10], [10, 10]]) {
      const drag = new TimingDrag()
      drag.begin(1, 0, 0, 500, 120, 'bpm')
      expect(drag.move(1, x!, y!)).toEqual({ recognized: true, value: null })
      expect(drag.move(1, 400, y!)).toEqual({ recognized: true, value: null })
      drag.end(1)
      expect(drag.consumeActivation()).toBe(true)
    }
  })

  it('ignores other pointer IDs, missing gestures and non-finite samples', () => {
    const drag = new TimingDrag()
    expect(drag.move(1, 0, 0).value).toBeNull()
    expect(drag.end(1)).toBe(false)
    drag.begin(1, 0, 0, 500, 120, 'bpm')
    expect(drag.begin(2, 0, 0, 500, 120, 'bpm')).toBe(false)
    expect(drag.move(2, 500, 0)).toEqual({ recognized: false, value: null })
    expect(drag.end(2)).toBe(false)
    expect(drag.move(1, NaN, Infinity).value).toBeNull()
    expect(drag.pointerId).toBe(1)
  })

  it('rejects invalid geometry and timing before creating any active gesture', () => {
    const drag = new TimingDrag()
    for (const width of [0, -1, NaN, Infinity]) expect(drag.begin(1, 0, 0, width, 120, 'bpm')).toBe(false)
    expect(drag.begin(NaN, 0, 0, 500, 120, 'bpm')).toBe(false)
    expect(drag.begin(1, Infinity, 0, 500, 120, 'bpm')).toBe(false)
    expect(() => drag.begin(1, 0, 0, 500, 0, 'bpm')).toThrow()
    expect(() => drag.begin(1, 0, 0, 500, 600_001, 'time')).toThrow()
    expect(drag.pointerId).toBeNull()
  })

  it('cancels tracking without further updates and allows a fresh tap or keyboard activation', () => {
    const drag = new TimingDrag()
    drag.begin(1, 0, 0, 500, 120, 'bpm')
    drag.move(1, 50, 0)
    drag.cancel()
    expect(drag.pointerId).toBeNull()
    expect(drag.move(1, 100, 0).value).toBeNull()
    expect(drag.consumeActivation()).toBe(true)
    drag.begin(2, 0, 0, 500, 120, 'bpm')
    drag.end(2)
    expect(drag.consumeActivation()).toBe(false)
    drag.begin(3, 0, 0, 500, 120, 'bpm')
    drag.move(3, 50, 0)
    drag.allowKeyboardActivation()
    expect(drag.pointerId).toBeNull()
    expect(drag.consumeActivation()).toBe(false)
  })
})
