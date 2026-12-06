import { parseDisplayPreferences, parseIndex, parseRecord, parseScript, parseString } from '@oculyr/shared-types'
import type { Cue, DisplayPreferences, Folder, Profile, Script, Setlist, UserPreferences } from '@oculyr/shared-types'

export function uuid(value: unknown): string {
  const result = parseString(value, 'id')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result)) throw new Error('Invalid database identity')
  return result
}
export function owned(value: unknown, owner: string): Record<string, unknown> {
  const row = parseRecord(value, 'row')
  if (uuid(row.owner_id) !== uuid(owner)) throw new Error('Unexpected record owner')
  return row
}
export function timestamp(value: unknown): string {
  const result = parseString(value, 'timestamp')
  const date = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(result)
  if (!date || !Number.isFinite(Date.parse(result))) throw new Error('Invalid database timestamp')
  const year = Number(date[1]); const month = Number(date[2]); const day = Number(date[3])
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  if (day < 1 || day > ([31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0)) throw new Error('Invalid database date')
  return result
}
export function displayRow(display: DisplayPreferences) {
  return {
    layout: display.layout, text_size: display.textSize, alignment: display.alignment, text_colour: display.textColour,
    show_progress: display.showProgress, show_cue_counter: display.showCueCounter, show_timing: display.showTiming,
  }
}
export function readDisplay(row: Record<string, unknown>): DisplayPreferences {
  return parseDisplayPreferences({
    layout: row.layout, textSize: row.text_size, alignment: row.alignment, textColour: row.text_colour,
    showProgress: row.show_progress, showCueCounter: row.show_cue_counter, showTiming: row.show_timing,
  })
}
export function scriptPatch(script: Script): Record<string, unknown> {
  return {
    title: script.title, description: script.description, text_type: script.textType, default_mode: script.defaultMode,
    folder_id: script.folderId, favourite: script.favourite, last_performed_at: script.lastPerformedAt,
    bpm: script.presets.bpm.bpm, beats_per_cue: script.presets.bpm.beatsPerCue,
    bpm_countdown_beats: script.presets.bpm.countdownBeats, bpm_start_offset_ms: script.presets.bpm.startOffsetMs,
    time_duration_ms: script.presets.time.durationMs, time_countdown_ms: script.presets.time.countdownMs,
    time_start_offset_ms: script.presets.time.startOffsetMs, manual_countdown_ms: script.presets.manual.countdownMs,
    manual_start_cue_index: script.presets.manual.startCueIndex, ...displayRow(script.display),
  }
}
export function cueRows(cues: readonly Cue[]) {
  return cues.map((cue, position) => ({
    id: uuid(cue.id), position, text: cue.text, beat_override: cue.beatOverride ?? null, duration_override_ms: cue.durationOverrideMs ?? null,
  }))
}
export function readScript(value: unknown, lines: readonly unknown[], owner: string): Script {
  const row = owned(value, owner)
  if (row.text_type !== 'song' && row.text_type !== 'speech') throw new Error('Missing or invalid content classification')
  const id = uuid(row.id)
  const cues = lines.map(value => {
    const cue = owned(value, owner)
    if (uuid(cue.script_id) !== id) throw new Error('Unexpected cue parent')
    return { id: uuid(cue.id), position: parseIndex(cue.position, 'cue.position'),
      text: cue.text, beatOverride: cue.beat_override, durationOverrideMs: cue.duration_override_ms }
  }).sort((a, b) => a.position - b.position)
  if (cues.some((cue, index) => cue.position !== index)) throw new Error('Incomplete cue ordering')
  const script = parseScript({
    id, ownerId: owner, folderId: row.folder_id === null ? null : uuid(row.folder_id), title: row.title,
    description: row.description, textType: row.text_type, defaultMode: row.default_mode, favourite: row.favourite,
    presets: {
      bpm: { bpm: row.bpm, beatsPerCue: row.beats_per_cue, countdownBeats: row.bpm_countdown_beats, startOffsetMs: row.bpm_start_offset_ms },
      time: { durationMs: row.time_duration_ms, countdownMs: row.time_countdown_ms, startOffsetMs: row.time_start_offset_ms },
      manual: { countdownMs: row.manual_countdown_ms, startCueIndex: row.manual_start_cue_index },
    },
    display: readDisplay(row), cues, createdAt: row.created_at, updatedAt: row.updated_at,
    lastPerformedAt: row.last_performed_at, version: row.version,
  })
  if (!Number.isInteger(script.presets.bpm.bpm)
    || (script.textType === 'song' ? script.defaultMode === 'time' : script.defaultMode === 'bpm')) throw new Error('Invalid saved playback mode')
  return script
}
export function readFolder(value: unknown, owner: string): Folder {
  const row = owned(value, owner)
  return Object.freeze({ id: uuid(row.id), ownerId: owner, name: parseString(row.name, 'folder.name'),
    createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at) })
}
export function readSetlist(value: unknown, items: readonly unknown[], owner: string): Setlist {
  const row = owned(value, owner); const id = uuid(row.id)
  const rows = items.map(value => {
    const item = owned(value, owner)
    if (uuid(item.setlist_id) !== id) throw new Error('Unexpected setlist parent')
    return Object.freeze({ id: uuid(item.id), scriptId: uuid(item.script_id), position: parseIndex(item.position, 'item.position') })
  }).sort((a, b) => a.position - b.position)
  if (rows.some((item, index) => item.position !== index) || new Set(rows.map(item => item.id)).size !== rows.length) throw new Error('Invalid setlist ordering')
  return Object.freeze({ id, ownerId: owner, name: parseString(row.name, 'setlist.name'), items: Object.freeze(rows),
    createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at) })
}
export function readProfile(value: unknown, owner: string): Profile {
  const row = parseRecord(value, 'profile')
  if (uuid(row.id) !== owner) throw new Error('Unexpected profile owner')
  return Object.freeze({ id: owner, displayName: parseString(row.display_name, 'displayName', true) })
}
export function readPreferences(value: unknown, owner: string): UserPreferences {
  const row = owned(value, owner)
  if (!['dark','light','system'].includes(String(row.theme))) throw new Error('Invalid account theme')
  return Object.freeze({ ownerId: owner, theme: row.theme as UserPreferences['theme'], display: readDisplay(row) })
}
