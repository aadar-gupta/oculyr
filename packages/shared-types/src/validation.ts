import {
  DEFAULT_BEATS_PER_CUE, DEFAULT_BPM, DEFAULT_DURATION_MS,
  MAX_BPM, MAX_DURATION_MS, MAX_TIMELINE_MS, MIN_BPM, MIN_DURATION_MS,
} from './constants.js'
import type {
  BpmPreset, Cue, DisplayPreferences, ManualPreset, Script, SyncMode,
  SyncPresets, TimePreset,
} from './types.js'

export class ValidationError extends Error {
  constructor(readonly field: string, message: string) {
    super(`${field}: ${message}`)
    this.name = 'ValidationError'
  }
}

export function parseNumber(
  value: unknown, field: string, min = 0, max = MAX_TIMELINE_MS,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ValidationError(field, `expected a finite number in [${min}, ${max}]`)
  }
  return value
}

export function parseIndex(value: unknown, field: string): number {
  const result = parseNumber(value, field)
  if (!Number.isSafeInteger(result)) throw new ValidationError(field, 'expected a safe integer')
  return result
}

export function parsePositive(value: unknown, field: string): number {
  const result = parseNumber(value, field)
  if (result === 0) throw new ValidationError(field, 'must be positive')
  return result
}

export function parseBpm(value: unknown): number {
  return parseNumber(value, 'bpm', MIN_BPM, MAX_BPM)
}

export function parseDurationMs(value: unknown, field = 'durationMs'): number {
  return parseNumber(value, field, MIN_DURATION_MS, MAX_DURATION_MS)
}

export function parseRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError(field, 'expected an object')
  }
  return value as Record<string, unknown>
}

export function parseString(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.trim().length === 0)) {
    throw new ValidationError(field, 'expected a string' + (allowEmpty ? '' : ' that is not blank'))
  }
  return value
}

function parseBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new ValidationError(field, 'expected a boolean')
  return value
}

function choice<const T extends readonly string[]>(value: unknown, field: string, values: T): T[number] {
  if (typeof value !== 'string' || !values.includes(value)) {
    throw new ValidationError(field, `expected one of ${values.join(', ')}`)
  }
  return value as T[number]
}

export function parseSyncMode(value: unknown): SyncMode {
  return choice(value, 'mode', ['bpm', 'time', 'manual'])
}

export function parseBpmPreset(value: unknown): BpmPreset {
  const data = parseRecord(value, 'bpmPreset')
  return Object.freeze({
    bpm: parseBpm(data.bpm),
    beatsPerCue: parsePositive(data.beatsPerCue, 'beatsPerCue'),
    countdownBeats: parseNumber(data.countdownBeats, 'countdownBeats'),
    startOffsetMs: parseNumber(data.startOffsetMs, 'startOffsetMs'),
  })
}

export function parseTimePreset(value: unknown): TimePreset {
  const data = parseRecord(value, 'timePreset')
  return Object.freeze({
    durationMs: parseDurationMs(data.durationMs),
    countdownMs: parseNumber(data.countdownMs, 'countdownMs'),
    startOffsetMs: parseNumber(data.startOffsetMs, 'startOffsetMs'),
  })
}

export function parseManualPreset(value: unknown): ManualPreset {
  const data = parseRecord(value, 'manualPreset')
  return Object.freeze({
    countdownMs: parseNumber(data.countdownMs, 'countdownMs'),
    startCueIndex: parseIndex(data.startCueIndex, 'startCueIndex'),
  })
}

export function parseSyncPresets(value: unknown): SyncPresets {
  const data = parseRecord(value, 'presets')
  return Object.freeze({
    bpm: parseBpmPreset(data.bpm),
    time: parseTimePreset(data.time),
    manual: parseManualPreset(data.manual),
  })
}

export function createDefaultPresets(): SyncPresets {
  return parseSyncPresets({
    bpm: { bpm: DEFAULT_BPM, beatsPerCue: DEFAULT_BEATS_PER_CUE, countdownBeats: 0, startOffsetMs: 0 },
    time: { durationMs: DEFAULT_DURATION_MS, countdownMs: 0, startOffsetMs: 0 },
    manual: { countdownMs: 0, startCueIndex: 0 },
  })
}

export function parseCue(value: unknown): Cue {
  const data = parseRecord(value, 'cue')
  return Object.freeze({
    id: parseString(data.id, 'cue.id'),
    position: parseIndex(data.position, 'cue.position'),
    text: parseString(data.text, 'cue.text', true),
    beatOverride: data.beatOverride == null ? null : parsePositive(data.beatOverride, 'cue.beatOverride'),
    durationOverrideMs: data.durationOverrideMs == null
      ? null : parseDurationMs(data.durationOverrideMs, 'cue.durationOverrideMs'),
  })
}

/** Position, not incoming array order, defines the script's cue ordering. */
export function parseCues(value: unknown): readonly Cue[] {
  if (!Array.isArray(value)) throw new ValidationError('cues', 'expected an array')
  const cues = Array.from(value, parseCue).sort((a, b) => a.position - b.position)
  const ids = new Set<string>()
  const positions = new Set<number>()
  for (const cue of cues) {
    if (ids.has(cue.id) || positions.has(cue.position)) {
      throw new ValidationError('cues', 'IDs and positions must be unique')
    }
    ids.add(cue.id)
    positions.add(cue.position)
  }
  return Object.freeze(cues)
}

export function parseDisplayPreferences(value: unknown): DisplayPreferences {
  const data = parseRecord(value, 'display')
  return Object.freeze({
    layout: choice(data.layout, 'layout', ['current', 'current-next', 'previous-current-next']),
    textSize: choice(data.textSize, 'textSize', ['small', 'medium', 'large']),
    alignment: choice(data.alignment, 'alignment', ['left', 'center', 'right']),
    textColour: choice(data.textColour, 'textColour', ['pure-light', 'neural-mint']),
    showProgress: parseBoolean(data.showProgress, 'showProgress'),
    showCueCounter: parseBoolean(data.showCueCounter, 'showCueCounter'),
    showTiming: parseBoolean(data.showTiming, 'showTiming'),
  })
}

export function createDefaultDisplay(): DisplayPreferences {
  return parseDisplayPreferences({
    layout: 'current-next', textSize: 'large', alignment: 'center',
    textColour: 'pure-light', showProgress: true, showCueCounter: true, showTiming: false,
  })
}

function timestamp(value: unknown, field: string): string {
  const result = parseString(value, field)
  const match = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(result)
  if (!match) throw new ValidationError(field, 'expected an ISO timestamp with timezone')
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0
  // Date.parse alone normalizes invalid dates such as February 30 to March.
  if (day < 1 || day > daysInMonth || !Number.isFinite(Date.parse(result))) {
    throw new ValidationError(field, 'expected a valid calendar date')
  }
  return result
}

export function parseScript(value: unknown): Script {
  const data = parseRecord(value, 'script')
  return Object.freeze({
    id: parseString(data.id, 'script.id'),
    ownerId: parseString(data.ownerId, 'script.ownerId'),
    folderId: data.folderId == null ? null : parseString(data.folderId, 'script.folderId'),
    title: parseString(data.title, 'script.title'),
    textType: data.textType === undefined ? 'speech' : choice(data.textType, 'script.textType', ['song', 'speech']),
    description: parseString(data.description, 'script.description', true),
    defaultMode: parseSyncMode(data.defaultMode),
    presets: parseSyncPresets(data.presets),
    display: parseDisplayPreferences(data.display),
    favourite: parseBoolean(data.favourite, 'script.favourite'),
    cues: parseCues(data.cues),
    createdAt: timestamp(data.createdAt, 'script.createdAt'),
    updatedAt: timestamp(data.updatedAt, 'script.updatedAt'),
    lastPerformedAt: data.lastPerformedAt == null ? null : timestamp(data.lastPerformedAt, 'script.lastPerformedAt'),
    version: parseIndex(data.version, 'script.version'),
  })
}
