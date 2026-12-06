import { describe, expect, it } from 'vitest'
import { createDefaultDisplay } from '@oculyr/shared-types'
import { cueRows, displayRow, owned, readDisplay, readFolder, readPreferences, readProfile, readScript, readSetlist, scriptPatch, timestamp, uuid } from '../src/mapping.js'
import { document, id, lines, now, owner, row } from './fixtures.js'

describe('database/domain mapping', () => {
  it('round trips every independent preset/display field and blank cues without leaking system fields into patches', () => {
    const base = document()
    const script = { ...base, presets: { ...base.presets, bpm: { ...base.presets.bpm, bpm: 93, beatsPerCue: 0.5 },
      time: { ...base.presets.time, durationMs: 1234.5 } } }
    expect(readScript(row(script), lines(script), owner)).toEqual(script)
    expect(readDisplay(displayRow(createDefaultDisplay()))).toEqual(createDefaultDisplay())
    expect(scriptPatch(script)).not.toHaveProperty('owner_id')
    expect(scriptPatch(script)).not.toHaveProperty('version')
    expect(cueRows([{ id: id(9), text: '', position: 7 }])[0]).toMatchObject({ position: 0, beat_override: null, duration_override_ms: null })
  })
  it.each([null, '', 'sample', '00000000-0000-4000-8000-00000000000z'])('rejects invalid database identities %s', value => {
    expect(() => uuid(value)).toThrow()
  })
  it('rejects wrong owners, cue parents, gaps, fractional BPM and disallowed modes', () => {
    expect(() => owned({ owner_id: id(2) }, owner)).toThrow()
    expect(() => readScript({ ...row(), owner_id: id(2) }, lines(), owner)).toThrow()
    expect(() => readScript({ ...row(), text_type: undefined }, lines(), owner)).toThrow()
    expect(() => readScript(row(), [{ ...lines()[0], script_id: id(11) }], owner)).toThrow()
    expect(() => readScript(row(), [{ ...lines()[0], position: 2 }], owner)).toThrow()
    expect(() => readScript({ ...row(), bpm: 90.5 }, lines(), owner)).toThrow()
    expect(() => readScript({ ...row(), default_mode: 'bpm' }, lines(), owner)).toThrow()
    expect(() => readScript({ ...row(), text_type: 'song', default_mode: 'time' }, lines(), owner)).toThrow()
    expect(readScript({ ...row(), folder_id: id(20), text_type: 'song', default_mode: 'bpm' }, lines(), owner).folderId).toBe(id(20))
  })
  it.each(['yesterday','2026-02-30T00:00:00Z','2026-12-06T24:00:00Z','2026-13-01T00:00:00Z'])('rejects malformed timestamp %s', value => {
    expect(() => timestamp(value)).toThrow()
  })
  it('accepts valid leap dates/timezones and maps folders/profiles/preferences', () => {
    expect(timestamp('2024-02-29T00:00:00+05:30')).toBe('2024-02-29T00:00:00+05:30')
    expect(readFolder({ id: id(20), owner_id: owner, name: 'Folder', created_at: now, updated_at: now }, owner).name).toBe('Folder')
    expect(readProfile({ id: owner, display_name: '' }, owner).displayName).toBe('')
    expect(() => readProfile({ id: id(2), display_name: 'Wrong' }, owner)).toThrow()
    expect(readPreferences({ owner_id: owner, theme: 'system', ...displayRow(createDefaultDisplay()) }, owner).theme).toBe('system')
    expect(() => readPreferences({ owner_id: owner, theme: 'bad' }, owner)).toThrow()
  })
  it('maps and validates hidden setlists and item relationships', () => {
    const list = { id: id(30), owner_id: owner, name: 'Legacy list', created_at: now, updated_at: now }
    const item = { id: id(31), owner_id: owner, setlist_id: id(30), script_id: id(10), position: 0 }
    expect(readSetlist(list, [item], owner).items[0]!.scriptId).toBe(id(10))
    expect(() => readSetlist(list, [{ ...item, setlist_id: id(99) }], owner)).toThrow()
    expect(() => readSetlist(list, [{ ...item, position: 1 }], owner)).toThrow()
    expect(() => readSetlist(list, [item, { ...item, position: 1 }], owner)).toThrow()
  })
})
