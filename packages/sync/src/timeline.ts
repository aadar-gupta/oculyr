import {
  MS_PER_MINUTE, parseBpmPreset, parseCues, parseNumber, parsePositive,
  parseSyncMode, parseSyncPresets, parseTimePreset, ValidationError,
} from '@oculyr/shared-types'
import type { BpmPreset, Cue, SyncMode, SyncPresets, TimePreset } from '@oculyr/shared-types'

export interface TimelineCue {
  readonly cue: Cue
  readonly index: number
  readonly startMs: number
  readonly endMs: number
  readonly durationMs: number
}

export interface AutomaticTimeline {
  readonly mode: 'bpm' | 'time'
  readonly cues: readonly Cue[]
  readonly entries: readonly TimelineCue[]
  readonly totalDurationMs: number
  readonly countdownMs: number
  readonly beatDurationMs: number | null
  readonly startOffsetMs: number
}

export interface ManualTimeline {
  readonly mode: 'manual'
  readonly cues: readonly Cue[]
  readonly countdownMs: number
  readonly startCueIndex: number
}

export type Timeline = AutomaticTimeline | ManualTimeline

function automatic(
  cues: readonly Cue[], mode: 'bpm' | 'time', duration: (cue: Cue) => number,
  countdownMs: number, startOffsetMs: number, beatDurationMs: number | null,
): AutomaticTimeline {
  let position = 0
  const entries = cues.map((cue, index) => {
    const durationMs = parsePositive(duration(cue), `cues[${index}].durationMs`)
    const startMs = position
    position = parseNumber(startMs + durationMs, 'timeline.totalDurationMs')
    if (position <= startMs) {
      throw new ValidationError('timeline', 'cue duration is too small to represent at this position')
    }
    return Object.freeze({ cue, index, startMs, endMs: position, durationMs })
  })
  parseNumber(startOffsetMs, 'startOffsetMs', 0, position)
  return Object.freeze({
    mode, cues, entries: Object.freeze(entries), totalDurationMs: position,
    countdownMs: parseNumber(countdownMs, 'countdownMs'),
    beatDurationMs, startOffsetMs,
  })
}

export function createBpmTimeline(cues: readonly Cue[], preset: BpmPreset): AutomaticTimeline {
  const settings = parseBpmPreset(preset)
  const beatMs = MS_PER_MINUTE / settings.bpm
  return automatic(
    parseCues(cues), 'bpm', cue => beatMs * (cue.beatOverride ?? settings.beatsPerCue),
    beatMs * settings.countdownBeats, settings.startOffsetMs, beatMs,
  )
}

export function createTimeTimeline(cues: readonly Cue[], preset: TimePreset): AutomaticTimeline {
  const settings = parseTimePreset(preset)
  return automatic(
    parseCues(cues), 'time', cue => cue.durationOverrideMs ?? settings.durationMs,
    settings.countdownMs, settings.startOffsetMs, null,
  )
}

export function createTimeline(cues: readonly Cue[], mode: SyncMode, presets: SyncPresets): Timeline {
  const selectedMode = parseSyncMode(mode)
  const settings = parseSyncPresets(presets)
  if (selectedMode === 'bpm') return createBpmTimeline(cues, settings.bpm)
  if (selectedMode === 'time') return createTimeTimeline(cues, settings.time)
  const orderedCues = parseCues(cues)
  parseNumber(settings.manual.startCueIndex, 'startCueIndex', 0, Math.max(0, orderedCues.length - 1))
  return Object.freeze({
    mode: 'manual', cues: orderedCues,
    countdownMs: settings.manual.countdownMs, startCueIndex: settings.manual.startCueIndex,
  })
}

/** Exact end boundaries belong to the next cue; the terminal index is entries.length. */
export function cueIndexAt(timeline: AutomaticTimeline, positionMs: number): number {
  parseNumber(positionMs, 'positionMs', 0, timeline.totalDurationMs)
  let low = 0
  let high = timeline.entries.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    const entry = timeline.entries[mid]
    if (entry && positionMs < entry.endMs) high = mid
    else low = mid + 1
  }
  return low
}
