import { MAX_BPM, MAX_DURATION_MS, MIN_BPM, MIN_DURATION_MS } from './constants.js'
import { parseBpm, parseDurationMs } from './validation.js'

export const STANDARD_BPM_VALUES: readonly number[] = Object.freeze(
  Array.from({ length: MAX_BPM - MIN_BPM + 1 }, (_, index) => index + MIN_BPM),
)

export const STANDARD_DURATION_VALUES_MS: readonly number[] = Object.freeze([
  ...Array.from({ length: 59 }, (_, index) => (index + 1) * 1_000),
  ...Array.from({ length: Math.floor(MAX_DURATION_MS / 60_000) }, (_, index) => (index + 1) * 60_000),
].filter(value => value >= MIN_DURATION_MS && value <= MAX_DURATION_MS))

export type DialDirection = 'previous' | 'next'

function adjacent(value: number, direction: DialDirection, values: readonly number[]): number {
  if (direction !== 'previous' && direction !== 'next') throw new RangeError('Invalid dial direction')
  const result = direction === 'next'
    ? values.find(candidate => candidate > value)
    : values.findLast(candidate => candidate < value)
  return result ?? value
}

/** Custom values are preserved until explicit navigation to a neighbouring standard value. */
export function stepBpm(value: number, direction: DialDirection): number {
  return adjacent(parseBpm(value), direction, STANDARD_BPM_VALUES)
}

export function stepDurationMs(value: number, direction: DialDirection): number {
  return adjacent(parseDurationMs(value), direction, STANDARD_DURATION_VALUES_MS)
}
