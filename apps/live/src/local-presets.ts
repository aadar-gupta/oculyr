import { parseRecord, parseSyncMode, parseSyncPresets } from '@oculyr/shared-types'
import type { SyncMode, SyncPresets } from '@oculyr/shared-types'
import { createTimeline } from '@oculyr/sync'
import { SAMPLE_SCRIPTS } from './samples.js'
import { normalizeLivePresets } from './timing-values.js'

export const LOCAL_PRESETS_KEY = 'oculyr.live.sample-presets.v1'
export interface SavedPreset {
  readonly mode: SyncMode
  readonly presets: SyncPresets
}
export type SavedPresets = Readonly<Record<string, SavedPreset>>
export interface StoragePort {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}
type StorageAccess = () => StoragePort
const browserStorage: StorageAccess = () => window.localStorage

/** Only non-sensitive preferences for known bundled samples belong in this adapter. */
export function loadLocalPresets(access: StorageAccess = browserStorage): {
  records: SavedPresets; issue: string | null
} {
  try {
    const raw = access().getItem(LOCAL_PRESETS_KEY)
    if (raw === null) return { records: {}, issue: null }
    if (raw.length > 100_000) throw new Error('Oversized local data')
    const root = parseRecord(JSON.parse(raw), 'local defaults')
    if (root.version !== 1) throw new Error('Unsupported local version')
    const data = parseRecord(root.scripts, 'scripts')
    const records: Record<string, SavedPreset> = {}
    let issue: string | null = null
    for (const script of SAMPLE_SCRIPTS) {
      if (!Object.hasOwn(data, script.id)) continue
      try {
        const record = parseRecord(data[script.id], 'saved preset')
        const original = parseSyncPresets(record.presets)
        const presets = normalizeLivePresets(original)
        if (presets.bpm.bpm !== original.bpm.bpm) issue = 'Saved BPM values were rounded to whole numbers.'
        const mode = parseSyncMode(record.mode)
        for (const candidate of ['bpm', 'time', 'manual'] as const) {
          createTimeline(script.cues, candidate, presets)
        }
        records[script.id] = Object.freeze({ mode, presets })
      } catch {
        issue = 'Some local defaults were invalid. Original sample settings are available.'
      }
    }
    return { records, issue }
  } catch {
    return { records: {}, issue: 'Local defaults could not be read. Use once remains available.' }
  }
}

export function saveLocalPresets(records: SavedPresets, access: StorageAccess = browserStorage): boolean {
  try {
    const scripts = Object.fromEntries(Object.entries(records).map(([id, record]) => [
      id, { mode: parseSyncMode(record.mode), presets: normalizeLivePresets(record.presets) },
    ]))
    access().setItem(LOCAL_PRESETS_KEY, JSON.stringify({ version: 1, scripts }))
    return true
  } catch {
    return false
  }
}
