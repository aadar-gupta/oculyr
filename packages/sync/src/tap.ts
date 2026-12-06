import {
  BPM_TAP_RESET_MS, DUPLICATE_TAP_THRESHOLD_MS, MAX_BPM, MAX_DURATION_MS,
  MIN_BPM, MIN_CONFIRM_TAPS, MIN_DURATION_MS, MS_PER_MINUTE,
  STABLE_TAP_VARIATION, TAP_INTERVAL_WINDOW, TIME_TAP_RESET_MS,
  parseBpm, parseDurationMs,
} from '@oculyr/shared-types'
import { monotonicClock } from './clock.js'
import type { Clock } from './clock.js'

export type TapMode = 'bpm' | 'time'
export type TapBoundary = 'below-minimum' | 'above-maximum' | null
export type TapRejection = 'invalid-timestamp' | 'non-monotonic' | 'duplicate'

export interface TapSnapshot {
  readonly mode: TapMode
  readonly tapCount: number
  readonly intervalsMs: readonly number[]
  readonly averageIntervalMs: number | null
  /** BPM for bpm mode; milliseconds for time mode. Never silently clamped. */
  readonly measuredValue: number | null
  readonly variation: number | null
  readonly stability: 'collecting' | 'stable' | 'variable'
  readonly boundary: TapBoundary
  readonly canConfirm: boolean
}

export interface TapResult {
  readonly accepted: boolean
  readonly reason: TapRejection | null
  readonly resetByInactivity: boolean
  readonly snapshot: TapSnapshot
}

export type ConfirmedTiming =
  | { readonly mode: 'bpm'; readonly bpm: number }
  | { readonly mode: 'time'; readonly durationMs: number }

export class TapMeasurement {
  readonly #mode: TapMode
  readonly #clock: Clock
  #lastTimestamp: number | null = null
  #tapCount = 0
  #intervals: number[] = []
  #snapshot: TapSnapshot

  constructor(mode: TapMode, clock: Clock = monotonicClock) {
    if (mode !== 'bpm' && mode !== 'time') throw new RangeError('Invalid tap mode')
    this.#mode = mode
    this.#clock = clock
    this.#snapshot = this.#makeSnapshot()
  }

  getSnapshot(): TapSnapshot {
    return this.#snapshot
  }

  reset(): TapSnapshot {
    this.#lastTimestamp = null
    this.#tapCount = 0
    this.#intervals = []
    this.#snapshot = this.#makeSnapshot()
    return this.#snapshot
  }

  /** Inactivity resets on the next tap; rejected activations do not move the baseline. */
  tap(timestampMs = this.#clock()): TapResult {
    if (!Number.isFinite(timestampMs) || timestampMs < 0) return this.#result(false, 'invalid-timestamp')
    if (this.#lastTimestamp !== null && timestampMs < this.#lastTimestamp) {
      return this.#result(false, 'non-monotonic')
    }
    let resetByInactivity = false
    if (this.#lastTimestamp !== null) {
      const interval = timestampMs - this.#lastTimestamp
      if (interval < DUPLICATE_TAP_THRESHOLD_MS) return this.#result(false, 'duplicate')
      const resetMs = this.#mode === 'bpm' ? BPM_TAP_RESET_MS : TIME_TAP_RESET_MS
      if (interval > resetMs) {
        this.reset()
        resetByInactivity = true
      } else {
        this.#intervals.push(interval)
        if (this.#intervals.length > TAP_INTERVAL_WINDOW) this.#intervals.shift()
      }
    }
    this.#lastTimestamp = timestampMs
    this.#tapCount++
    this.#snapshot = this.#makeSnapshot()
    return this.#result(true, null, resetByInactivity)
  }

  confirm(): ConfirmedTiming {
    const { canConfirm, measuredValue } = this.#snapshot
    if (!canConfirm || measuredValue === null) {
      throw new RangeError('At least four accepted taps and an in-range measurement are required')
    }
    return this.#mode === 'bpm'
      ? Object.freeze({ mode: 'bpm', bpm: parseBpm(measuredValue) })
      : Object.freeze({ mode: 'time', durationMs: parseDurationMs(measuredValue) })
  }

  #result(accepted: boolean, reason: TapRejection | null, resetByInactivity = false): TapResult {
    return Object.freeze({ accepted, reason, resetByInactivity, snapshot: this.#snapshot })
  }

  #makeSnapshot(): TapSnapshot {
    const intervalsMs = Object.freeze([...this.#intervals])
    const averageIntervalMs = intervalsMs.length === 0 ? null
      : intervalsMs.reduce((sum, interval) => sum + interval, 0) / intervalsMs.length
    const measuredValue = averageIntervalMs === null ? null
      : this.#mode === 'bpm' ? MS_PER_MINUTE / averageIntervalMs : averageIntervalMs
    const variation = averageIntervalMs === null ? null
      : Math.sqrt(intervalsMs.reduce((sum, value) => sum + (value - averageIntervalMs) ** 2, 0)
        / intervalsMs.length) / averageIntervalMs
    const minimum = this.#mode === 'bpm' ? MIN_BPM : MIN_DURATION_MS
    const maximum = this.#mode === 'bpm' ? MAX_BPM : MAX_DURATION_MS
    const boundary: TapBoundary = measuredValue === null ? null
      : measuredValue < minimum ? 'below-minimum' : measuredValue > maximum ? 'above-maximum' : null
    const enoughTaps = this.#tapCount >= MIN_CONFIRM_TAPS
    return Object.freeze({
      mode: this.#mode, tapCount: this.#tapCount, intervalsMs,
      averageIntervalMs, measuredValue, variation, boundary,
      stability: !enoughTaps ? 'collecting'
        : variation !== null && variation <= STABLE_TAP_VARIATION ? 'stable' : 'variable',
      canConfirm: enoughTaps && measuredValue !== null && boundary === null,
    })
  }
}
