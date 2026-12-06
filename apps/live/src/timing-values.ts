import { parseBpm, parseDurationMs, ValidationError } from '@oculyr/shared-types'
import type { TapMode } from '@oculyr/sync'

export function decimalInput(text: string, field: string): number {
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim())) {
    throw new ValidationError(field, 'enter a nonnegative decimal number')
  }
  const value = Number(text)
  if (!Number.isFinite(value)) throw new ValidationError(field, 'must be finite')
  return value
}

export function timingInput(text: string, mode: TapMode): number {
  const value = decimalInput(text, mode === 'bpm' ? 'BPM' : 'Seconds')
  return mode === 'bpm' ? parseBpm(value) : parseDurationMs(value * 1000)
}

export function timingText(value: number, mode: TapMode): string {
  if (mode === 'time' && value >= 60_000 && value % 60_000 === 0) {
    const minutes = value / 60_000
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  }
  return `${new Intl.NumberFormat('en', { maximumFractionDigits: 3 }).format(mode === 'bpm' ? value : value / 1000)} ${mode === 'bpm' ? 'BPM' : 'seconds'}`
}

/** Custom decimals sit between standard stops; merely opening the dial never snaps them. */
export function dialPosition(value: number, choices: readonly number[]): number {
  const upper = choices.findIndex(choice => choice >= value)
  if (upper <= 0) return upper < 0 ? choices.length - 1 : 0
  const previous = choices[upper - 1]!
  return upper - 1 + (value - previous) / (choices[upper]! - previous)
}
