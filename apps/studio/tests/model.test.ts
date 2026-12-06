import { describe, expect, it } from 'vitest'
import {
  createText, deleteFolder, deleteText, duplicateText, editText, emptyWorkspace,
  linesFromText, LOCAL_OWNER, moveCue, parseWorkspace, pasteIntoCue, reorder, sampleWorkspace,
} from '../src/model.js'

describe('Studio workspace model', () => {
  it('persists types and preserves cues and independent timing when changing or duplicating a text', () => {
    const initial = createText('Draft', 'draft')
    expect(initial.textType).toBe('speech')
    const state = { ...emptyWorkspace(), scripts: [initial] }
    const changed = editText(state, 'draft', () => ({ textType: 'song' }))
    const restored = parseWorkspace(JSON.parse(JSON.stringify(changed)))
    expect(restored.scripts[0]!.textType).toBe('song')
    expect(restored.scripts[0]!.cues).toEqual(initial.cues)
    expect(restored.scripts[0]!.presets).toEqual(initial.presets)
    expect(duplicateText(restored, 'draft', 'copy').scripts[1]!.textType).toBe('song')
    expect(editText(restored, 'draft', () => ({ textType: 'speech' })).scripts[0]!.textType).toBe('speech')
  })
  it('defaults legacy documents to speech/text but rejects invalid supplied types', () => {
    const state = sampleWorkspace()
    const legacy = JSON.parse(JSON.stringify(state))
    delete legacy.scripts[0].textType
    expect(parseWorkspace(legacy).scripts[0]!.textType).toBe('speech')
    for (const textType of [null, '', 'poem', 1, {}, []]) {
      expect(() => parseWorkspace({ ...state, scripts: [{ ...state.scripts[0], textType }] })).toThrow('Invalid text type')
    }
  })
  it('labels original samples and never invents performed timestamps', () => {
    const state = sampleWorkspace()
    expect(state.scripts).toHaveLength(3)
    expect(state.scripts.every(script => script.description.includes('local sample'))).toBe(true)
    expect(state.scripts.every(script => script.lastPerformedAt === null)).toBe(true)
    expect(Object.isFrozen(state.scripts[0]!.cues)).toBe(true)
  })
  it('splits all newline forms and preserves blank and trailing cues', () => {
    let count = 0
    const cues = linesFromText('first\r\n\r\nthird\n', () => `cue-${count++}`)
    expect(cues.map(cue => cue.text)).toEqual(['first', '', 'third', ''])
    expect(cues.map(cue => cue.position)).toEqual([0, 1, 2, 3])
  })
  it('multiline paste keeps the original first identity/override and untouched cues', () => {
    const cues = [{ id: 'a', position: 0, text: 'hello world', beatOverride: 0.5 },
      { id: 'b', position: 1, text: 'last' }]
    let count = 0
    const result = pasteIntoCue(cues, 'a', 'one\n\nthree', 6, 11, () => `new-${count++}`)
    expect(result.map(cue => cue.text)).toEqual(['hello one', '', 'three', 'last'])
    expect(result[0]!.id).toBe('a')
    expect(result[0]!.beatOverride).toBe(0.5)
    expect(result[1]!.beatOverride).toBeNull()
    expect(result[3]!.id).toBe('b')
    expect(() => pasteIntoCue(cues, 'missing', '', 0, 0)).toThrow()
  })
  it('reorders by stable ID and compacts positions without changing overrides', () => {
    const state = sampleWorkspace()
    const script = state.scripts[0]!
    const id = script.cues[0]!.id
    const changed = moveCue(state, script.id, id, 2)
    expect(changed.scripts[0]!.cues[2]!.id).toBe(id)
    expect(changed.scripts[0]!.cues.map(cue => cue.position)).toEqual([0, 1, 2, 3, 4])
    expect(() => reorder(script.cues, 'missing', 0)).toThrow()
    expect(() => reorder(script.cues, id, -1)).toThrow()
  })
  it('keeps independent presets, rounds BPM but not fractional beats or decimal durations', () => {
    const state = sampleWorkspace()
    const id = state.scripts[0]!.id
    const next = parseWorkspace(editText(state, id, script => ({
      presets: { ...script.presets, bpm: { ...script.presets.bpm, bpm: 90.5, beatsPerCue: 0.5 },
        time: { ...script.presets.time, durationMs: 1234.5 } },
      defaultMode: 'time',
    })))
    expect(next.scripts[0]!.presets.bpm.bpm).toBe(91)
    expect(next.scripts[0]!.presets.bpm.beatsPerCue).toBe(0.5)
    expect(next.scripts[0]!.presets.time.durationMs).toBe(1234.5)
    expect(next.scripts[0]!.version).toBe(1)
  })
  it('duplicates texts with new cue identities and deletes setlist references safely', () => {
    const base = sampleWorkspace()
    const first = base.scripts[0]!
    const copy = duplicateText(base, first.id, 'copy')
    expect(copy.scripts.at(-1)!.title).toBe('First Light (copy)')
    expect(copy.scripts.at(-1)!.cues[0]!.id).not.toBe(first.cues[0]!.id)
    const state = parseWorkspace({ ...copy, setlists: [{
      id: 'list', ownerId: LOCAL_OWNER, name: 'Show', createdAt: first.createdAt, updatedAt: first.updatedAt,
      items: [{ id: 'one', position: 0, scriptId: first.id }, { id: 'two', position: 1, scriptId: 'copy' }],
    }] })
    const deleted = parseWorkspace(deleteText(state, first.id))
    expect(deleted.setlists[0]!.items).toEqual([{ id: 'two', position: 0, scriptId: 'copy' }])
  })
  it('deleting a folder keeps its texts and moves them to Unfiled', () => {
    const base = sampleWorkspace()
    const state = parseWorkspace({
      ...base, folders: [{ id: 'folder', ownerId: LOCAL_OWNER, name: 'Lyrics',
        createdAt: base.scripts[0]!.createdAt, updatedAt: base.scripts[0]!.updatedAt }],
      scripts: base.scripts.map(script => ({ ...script, folderId: 'folder' })),
    })
    const next = parseWorkspace(deleteFolder(state, 'folder'))
    expect(next.scripts).toHaveLength(3)
    expect(next.scripts.every(script => script.folderId === null)).toBe(true)
  })
  it('rejects broken relationships, duplicate identities and invalid local ownership', () => {
    const state = sampleWorkspace()
    expect(() => parseWorkspace({ ...state, scripts: [state.scripts[0], state.scripts[0]] })).toThrow()
    expect(() => parseWorkspace({ ...state, scripts: [{ ...state.scripts[0], folderId: 'unknown' }] })).toThrow()
    expect(() => parseWorkspace({ ...state, scripts: [{ ...state.scripts[0], ownerId: 'other' }] })).toThrow()
    expect(() => parseWorkspace({ ...state, schema: 2 })).toThrow()
    expect(() => parseWorkspace({ ...state, folders: null })).toThrow()
    expect(createText('Draft', 'draft').ownerId).toBe(LOCAL_OWNER)
    expect(emptyWorkspace().scripts).toEqual([])
  })
})
