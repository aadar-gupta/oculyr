import type { Cue, SyncMode, SyncPresets, TextType } from './types.js'
import { countCueCharacters } from './readability.js'
import { parseCues, parseRecord, parseString, parseSyncMode, parseSyncPresets, ValidationError } from './validation.js'
import { MAX_CUE_CHARACTERS } from './constants.js'

export const GUEST_CAPABILITY_PREFIX = 'oculyr_guest_v1_'
export const GUEST_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
export const GUEST_REQUEST_BYTES = 4_194_304
export interface GuestText {
  readonly title: string
  readonly description: string
  readonly textType: TextType
  readonly defaultMode: SyncMode
  readonly presets: SyncPresets
  readonly cues: readonly Cue[]
}
function object(value: unknown, keys: readonly string[], field: string) {
  const row = parseRecord(value, field)
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) {
    throw new ValidationError(field, 'unexpected or missing fields')
  }
  return row
}
function writing(value: unknown, field: string, limit: number, empty = false) {
  const text = parseString(value, field, empty)
  if (countCueCharacters(text) > limit || text.includes(String.fromCharCode(0)) || /[\uD800-\uDFFF]/u.test(text)) {
    throw new ValidationError(field, 'unsupported text or length')
  }
  return text
}
/** Narrow DTO only: never accepts account ownership, a saved record or display preferences. */
export function parseGuestText(value: unknown): GuestText {
  const row = object(value, ['title', 'description', 'textType', 'defaultMode', 'presets', 'cues'], 'guest')
  const defaultMode = parseSyncMode(row.defaultMode)
  if ((row.textType !== 'song' && row.textType !== 'speech') ||
    (defaultMode !== 'manual' && defaultMode !== (row.textType === 'song' ? 'bpm' : 'time'))) {
    throw new ValidationError('guest.mode', 'unavailable content type or mode')
  }
  const presets = object(row.presets, ['bpm', 'time', 'manual'], 'guest.presets')
  object(presets.bpm, ['bpm', 'beatsPerCue', 'countdownBeats', 'startOffsetMs'], 'guest.bpm')
  object(presets.time, ['durationMs', 'countdownMs', 'startOffsetMs'], 'guest.time')
  object(presets.manual, ['countdownMs', 'startCueIndex'], 'guest.manual')
  const parsedPresets = parseSyncPresets(presets)
  if (!Number.isInteger(parsedPresets.bpm.bpm)) throw new ValidationError('guest.bpm', 'whole BPM required')
  if (!Array.isArray(row.cues) || row.cues.length < 1 || row.cues.length > 5000) {
    throw new ValidationError('guest.cues', 'expected 1–5000 cues')
  }
  row.cues.forEach((value, index) => {
    const cue = object(value, ['id', 'position', 'text', 'beatOverride', 'durationOverrideMs'], 'guest.cue')
    if (typeof cue.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cue.id) ||
      cue.position !== index) throw new ValidationError('guest.cue', 'invalid identity or ordering')
    writing(cue.text, 'guest.cue.text', MAX_CUE_CHARACTERS, true)
  })
  if (new Set(row.cues.map(value => String((value as Record<string, unknown>).id).toLowerCase())).size !== row.cues.length) {
    throw new ValidationError('guest.cues', 'duplicate cue identity')
  }
  const cues = parseCues(row.cues)
  return Object.freeze({
    title: writing(row.title, 'guest.title', 200),
    description: writing(row.description, 'guest.description', 4000, true),
    textType: row.textType, defaultMode, presets: parsedPresets, cues,
  })
}
