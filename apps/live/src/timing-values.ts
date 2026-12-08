import {
  MAX_BPM, MAX_DURATION_MS, MIN_BPM, parseBpm, parseDurationMs, parseSyncPresets,
  stepDurationMs, ValidationError,
} from '@oculyr/shared-types'
import type { TapMode } from '@oculyr/sync'

export function timingProblem(error: unknown): { field: 'exact' | 'beats' | 'offset' | 'countdown' | 'unknown'; message: string } {
  const field = error instanceof ValidationError ? error.field : ''
  switch (field) {
    case 'BPM': case 'bpm':
      return { field: 'exact', message: `BPM must be between ${MIN_BPM} and ${MAX_BPM}.` }
    case 'Seconds': case 'durationMs':
      return { field: 'exact', message: `Use 1–${MAX_DURATION_MS / 1000} seconds per cue.` }
    case 'Beats per cue': case 'beatsPerCue':
      return { field: 'beats', message: 'Beats per cue must be positive.' }
    case 'Start offset': case 'startOffsetMs':
      return { field: 'offset', message: 'Start offset must be inside this text.' }
    case 'Count in': case 'countdown': case 'countdownMs': case 'countdownBeats':
      return { field: 'countdown', message: 'Use a valid nonnegative count-in.' }
    default:
      return { field: 'unknown', message: 'Check the timing values.' }
  }
}

export function decimalInput(text: string, field: string): number {
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim())) {
    throw new ValidationError(field, 'enter a nonnegative decimal number')
  }
  const value = Number(text)
  if (!Number.isFinite(value)) throw new ValidationError(field, 'must be finite')
  return value
}

export function normalizeLivePresets(value: unknown) {
  const presets = parseSyncPresets(value)
  return parseSyncPresets({
    ...presets, bpm: { ...presets.bpm, bpm: Math.round(presets.bpm.bpm) },
  })
}

export type TimingStep = -10 | -1 | 1 | 10

export function adjustTiming(value: number, mode: TapMode, delta: TimingStep): number {
  if (mode === 'bpm') {
    return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(parseBpm(value)) + delta))
  }
  let next = parseDurationMs(value)
  for (let i = 0; i < Math.abs(delta); i++) {
    next = stepDurationMs(next, delta > 0 ? 'next' : 'previous')
  }
  return next
}

export function timingInput(text: string, mode: TapMode): number {
  const value = decimalInput(text, mode === 'bpm' ? 'BPM' : 'Seconds')
  return mode === 'bpm' ? Math.round(parseBpm(value)) : parseDurationMs(value * 1000)
}

export function timingText(value: number, mode: TapMode): string {
  if (mode === 'time' && value >= 60_000 && value % 60_000 === 0) {
    const minutes = value / 60_000
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  }
  return `${new Intl.NumberFormat('en', { maximumFractionDigits: 3 }).format(mode === 'bpm' ? Math.round(value) : value / 1000)} ${mode === 'bpm' ? 'BPM' : 'seconds'}`
}

/** Custom decimals sit between standard stops; merely opening the dial never snaps them. */
export function dialPosition(value: number, choices: readonly number[]): number {
  const upper = choices.findIndex(choice => choice >= value)
  if (upper <= 0) return upper < 0 ? choices.length - 1 : 0
  const previous = choices[upper - 1]!
  return upper - 1 + (value - previous) / (choices[upper]! - previous)
}
