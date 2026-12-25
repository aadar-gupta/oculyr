import { describe, expect, it } from 'vitest'
import {
  cuesFromText, deleteFolder, deleteText, editText, emptyWorkspace,
  folderLabel, folderTrail, libraryPath, linesFromText, modeForText, modesForText, moveCue, pasteIntoCue, reorder,
} from '../src/model.js'
import { createText, FIXTURE_OWNER, parseWorkspace, sampleWorkspace } from './workspace-fixtures.js'
import { moveDestination } from '../src/move-destination.js'
import { folderMoveAllowed } from '../src/library-moves.js'

describe('Studio workspace model', () => {
  const folder = (id: string, parentId: string | null = null) => ({
    id, parentId, ownerId: FIXTURE_OWNER, name: id, createdAt: '2026-12-22T00:00:00Z', updatedAt: '2026-12-22T00:00:00Z',
  })
  it('permits sibling and ancestor folder moves but rejects self, descendants and unchanged parents', () => {
    const folders = [folder('parent'), folder('moving', 'parent'), folder('child', 'moving'), folder('sibling', 'parent')]
    expect(folderMoveAllowed(folders, FIXTURE_OWNER, 'moving', 'sibling')).toBe(true)
    expect(folderMoveAllowed(folders, FIXTURE_OWNER, 'moving', null)).toBe(true)
    for (const target of ['parent', 'moving', 'child']) {
      expect(folderMoveAllowed(folders, FIXTURE_OWNER, 'moving', target)).toBe(false)
    }
    expect(folderMoveAllowed(folders, FIXTURE_OWNER, 'parent', null)).toBe(false)
  })
  it('rejects missing and foreign folder move identities and unavailable ancestry', () => {
    const folders = [folder('owned'), { ...folder('foreign'), ownerId: 'other' }, folder('dangling', 'missing'),
      folder('cycle-a', 'cycle-b'), folder('cycle-b', 'cycle-a')]
    for (const target of ['foreign', 'missing', 'dangling', 'cycle-a']) {
      expect(folderMoveAllowed(folders, FIXTURE_OWNER, 'owned', target)).toBe(false)
    }
    for (const source of ['foreign', 'missing', 'dangling', 'cycle-a']) {
      expect(folderMoveAllowed(folders, FIXTURE_OWNER, source, 'owned')).toBe(false)
    }
  })
  it('browses only owned immediate destination children, including legacy roots, in stable order', () => {
    const legacy: Omit<ReturnType<typeof folder>, 'parentId'> & { parentId?: string | null } = { ...folder('legacy') }
    delete legacy.parentId
    const folders = [folder('b'), { ...folder('z'), name: 'Same' }, folder('nested', 'b'),
      { ...folder('foreign'), ownerId: 'other' }, legacy, { ...folder('a'), name: 'Same' }]
    const result = moveDestination(folders, FIXTURE_OWNER, null)
    expect(result.available).toBe(true)
    expect(result.path).toBe('Text library')
    expect(result.trail).toEqual([])
    expect(result.children.map(item => item.id)).toEqual(['b', 'legacy', 'a', 'z'])
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.children)).toBe(true)
    expect(folders[0]!.id).toBe('b')
  })
  it('distinguishes same-name destinations by complete ancestry', () => {
    const folders = [folder('a'), folder('b'), { ...folder('notes-a', 'a'), name: 'Notes' },
      { ...folder('notes-b', 'b'), name: 'Notes' }]
    expect(moveDestination(folders, FIXTURE_OWNER, 'notes-a').path).toBe('Text library / a / Notes')
    expect(moveDestination(folders, FIXTURE_OWNER, 'notes-b').path).toBe('Text library / b / Notes')
    expect(moveDestination(folders, FIXTURE_OWNER, 'a').children.map(item => item.id)).toEqual(['notes-a'])
  })
  it('rejects a moving folder and every descendant while retaining other destinations', () => {
    const folders = [folder('parent'), folder('moving', 'parent'), folder('child', 'moving'),
      folder('leaf', 'child'), folder('other')]
    for (const id of ['moving', 'child', 'leaf']) {
      expect(moveDestination(folders, FIXTURE_OWNER, id, 'moving')).toEqual({
        available: false, path: 'Destination unavailable', trail: [], children: [],
      })
    }
    expect(moveDestination(folders, FIXTURE_OWNER, 'parent', 'moving').available).toBe(true)
    expect(moveDestination(folders, FIXTURE_OWNER, null, 'moving').available).toBe(true)
    expect(moveDestination(folders, FIXTURE_OWNER, 'other', 'moving').available).toBe(true)
  })
  it('fails closed for missing, foreign and cyclic destination ancestry', () => {
    const folders = [folder('dangling', 'missing'), folder('cycle-a', 'cycle-b'), folder('cycle-b', 'cycle-a'),
      { ...folder('foreign'), ownerId: 'other' }, folder('foreign-child', 'foreign')]
    for (const id of ['missing', 'dangling', 'foreign', 'foreign-child', 'cycle-a']) {
      const result = moveDestination(folders, FIXTURE_OWNER, id)
      expect(result.available).toBe(false)
      expect(result.children).toEqual([])
      expect(result.trail).toEqual([])
    }
  })
  it('permits the same folder name in separate locations but rejects duplicate sibling names', () => {
    const folders = [folder('a'), folder('b'), { ...folder('c', 'a'), name: 'Notes' },
      { ...folder('d', 'b'), name: 'Notes' }]
    expect(parseWorkspace({ ...emptyWorkspace(), folders }).folders).toHaveLength(4)
    expect(() => parseWorkspace({ ...emptyWorkspace(), folders: [...folders,
      { ...folder('e', 'a'), name: ' notes ' }] })).toThrow('this location')
    expect(() => parseWorkspace({ ...emptyWorkspace(), folders: [folder('a'), { ...folder('b'), name: 'A' }] })).toThrow()
  })
  it('round-trips nested folders, legacy roots and their texts without flattening', () => {
    const root = folder('root')
    const legacy: Partial<typeof root> = { ...root }; delete legacy.parentId
    const state = parseWorkspace({ ...emptyWorkspace(), folders: [folder('child', 'root'), legacy],
      scripts: [{ ...createText('Nested'), folderId: 'child' }] })
    expect(state.folders[1]!.parentId).toBeNull()
    expect(state.scripts[0]!.folderId).toBe('child')
    expect(parseWorkspace(JSON.parse(JSON.stringify(state)))).toEqual(state)
    expect(folderLabel(state.folders, 'child')).toBe('root / child')
    expect(folderTrail(state.folders, 'child').map(item => item.id)).toEqual(['root', 'child'])
    expect(folderTrail(state.folders, null)).toEqual([])
    expect(libraryPath('child')).toBe('/library/folders/child')
    expect(libraryPath(null)).toBe('/library')
    expect(libraryPath()).toBe('/library')
  })
  it('rejects dangling parents, self-parenting, cycles and foreign folder owners', () => {
    for (const folders of [
      [folder('child', 'missing')], [folder('self', 'self')],
      [folder('a', 'b'), folder('b', 'a')], [{ ...folder('foreign'), ownerId: 'other' }],
    ]) expect(() => parseWorkspace({ ...emptyWorkspace(), folders })).toThrow()
    expect(() => folderTrail([folder('a', 'b'), folder('b', 'a')], 'a')).toThrow('Cyclic')
    expect(() => folderTrail([], 'missing')).toThrow('Unknown')
  })
  it('walks deeply nested folders without recursion or an arbitrary depth limit', () => {
    const folders = Array.from({ length: 2000 }, (_, index) => folder(`folder-${index}`, index ? `folder-${index - 1}` : null))
    const state = parseWorkspace({ ...emptyWorkspace(), folders: folders.toReversed() })
    expect(folderTrail(state.folders, 'folder-1999')).toHaveLength(2000)
  })
  it('refuses parent deletion and preserves descendants when deleting only a leaf', () => {
    const state = parseWorkspace({ ...emptyWorkspace(), folders: [folder('parent'), folder('child', 'parent')],
      scripts: [{ ...createText('Leaf text'), folderId: 'child' }] })
    expect(() => deleteFolder(state, 'parent')).toThrow('Remove subfolders')
    const next = parseWorkspace(deleteFolder(state, 'child'))
    expect(next.folders).toEqual([state.folders[0]])
    expect(next.scripts[0]!.folderId).toBeNull()
    expect(next.scripts[0]!.cues).toEqual(state.scripts[0]!.cues)
  })
  it('persists types and preserves cues and independent timing when changing a text', () => {
    const initial = createText('Draft', 'draft')
    expect(initial.textType).toBe('speech')
    const state = { ...emptyWorkspace(), scripts: [initial] }
    const changed = editText(state, 'draft', () => ({ textType: 'song' }))
    const restored = parseWorkspace(JSON.parse(JSON.stringify(changed)))
    expect(restored.scripts[0]!.textType).toBe('song')
    expect(restored.scripts[0]!.cues).toEqual(initial.cues)
    expect(restored.scripts[0]!.presets).toEqual(initial.presets)
    expect(editText(restored, 'draft', () => ({ textType: 'speech' })).scripts[0]!.textType).toBe('speech')
  })
  it('defaults legacy documents to speech but rejects invalid supplied types', () => {
    const state = sampleWorkspace()
    const legacy = JSON.parse(JSON.stringify(state))
    delete legacy.scripts[0].textType
    expect(parseWorkspace(legacy).scripts[0]!.textType).toBe('speech')
    for (const textType of [null, '', 'poem', 'timed-text', 1, {}, []]) {
      expect(() => parseWorkspace({ ...state, scripts: [{ ...state.scripts[0], textType }] })).toThrow('script.textType')
    }
  })
  it('keeps parsed cue data immutable and never invents performed timestamps', () => {
    const state = sampleWorkspace()
    expect(state.scripts).toHaveLength(3)
    expect(state.scripts.every(script => script.lastPerformedAt === null)).toBe(true)
    expect(Object.isFrozen(state.scripts[0]!.cues)).toBe(true)
  })
  it('splits all newline forms and preserves blank and trailing cues', () => {
    let count = 0
    const cues = linesFromText('first\r\n\r\nthird\n', () => `cue-${count++}`)
    expect(cues.map(cue => cue.text)).toEqual(['first', '', 'third', ''])
    expect(cues.map(cue => cue.position)).toEqual([0, 1, 2, 3])
  })
  it('reconciles newline edits without resetting unaffected identities or timing overrides', () => {
    const cues = [
      { id: 'a', position: 0, text: 'First', beatOverride: 0.75, durationOverrideMs: 1234.5 },
      { id: 'b', position: 1, text: 'Last', beatOverride: 1.5, durationOverrideMs: 2000 },
    ]
    const inserted = cuesFromText(cues, 'First\nInserted\nLast', () => 'inserted')
    expect(inserted[0]).toEqual(cues[0])
    expect(inserted[1]).toEqual({ id: 'inserted', position: 1, text: 'Inserted', beatOverride: null, durationOverrideMs: null })
    expect(inserted[2]).toEqual({ ...cues[1], position: 2 })
    expect(cuesFromText(inserted, 'First\nLast')).toEqual(cues)
    expect(cuesFromText(cues, 'First edited\nLast')).toEqual([{ ...cues[0], text: 'First edited' }, cues[1]])
    expect(cuesFromText(cues, 'First\nLast')).toEqual(cues)
    const split = cuesFromText(cues, 'Fi\nrst\nLast', () => 'split')
    expect(split[0]).toEqual({ ...cues[0], text: 'Fi' })
    expect(split[1]!.beatOverride).toBeNull()
    expect(split[2]).toEqual({ ...cues[1], position: 2 })
  })
  it('preserves blank and trailing pauses for every newline style and clears empty text', () => {
    let count = 0
    const result = cuesFromText([], 'one\r\n\rthird\n', () => `cue-${count++}`)
    expect(result.map(cue => cue.text)).toEqual(['one', '', 'third', ''])
    expect(result.map(cue => cue.position)).toEqual([0, 1, 2, 3])
    expect(new Set(result.map(cue => cue.id)).size).toBe(4)
    expect(cuesFromText(result, '')).toEqual([])
    expect(cuesFromText([], '')).toEqual([])
    expect(cuesFromText([], '\n\n').map(cue => cue.text)).toEqual(['', '', ''])
  })
  it('matches repeated unchanged outer lines deterministically without duplicate identities', () => {
    const cues = linesFromText('same\nsame\nend')
    const result = cuesFromText(cues, 'same\nnew\nsame\nend')
    expect(result[0]!.id).toBe(cues[0]!.id)
    expect(result[2]!.id).toBe(cues[1]!.id)
    expect(result[3]!.id).toBe(cues[2]!.id)
    expect(new Set(result.map(cue => cue.id)).size).toBe(4)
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
  it('deletes only the selected text without modifying other texts or folders', () => {
    const base = sampleWorkspace()
    const first = base.scripts[0]!
    const deleted = parseWorkspace(deleteText(base, first.id))
    expect(deleted.scripts).toEqual(base.scripts.filter(script => script.id !== first.id))
    expect(deleted.folders).toEqual(base.folders)
  })
  it('discards retired legacy collections without changing writing or document metadata', () => {
    const base = sampleWorkspace()
    for (const setlists of [[], [{ id: 'old-list', items: [] }], null, 'obsolete']) {
      const cleaned = parseWorkspace({ ...base, setlists })
      expect(cleaned).toEqual(base)
      expect(cleaned).not.toHaveProperty('setlists')
      expect(JSON.stringify(cleaned)).not.toContain('setlists')
    }
  })
  it('deleting a folder keeps its texts and moves them to Unfiled', () => {
    const base = sampleWorkspace()
    const state = parseWorkspace({
      ...base, folders: [{ id: 'folder', ownerId: FIXTURE_OWNER, name: 'Lyrics',
        createdAt: base.scripts[0]!.createdAt, updatedAt: base.scripts[0]!.updatedAt }],
      scripts: base.scripts.map(script => ({ ...script, folderId: 'folder' })),
    })
    const next = parseWorkspace(deleteFolder(state, 'folder'))
    expect(next.scripts).toHaveLength(3)
    expect(next.scripts.every(script => script.folderId === null)).toBe(true)
  })
  it('rejects broken relationships, duplicate identities and invalid account ownership', () => {
    const state = sampleWorkspace()
    expect(() => parseWorkspace({ ...state, scripts: [state.scripts[0], state.scripts[0]] })).toThrow()
    expect(() => parseWorkspace({ ...state, scripts: [{ ...state.scripts[0], folderId: 'unknown' }] })).toThrow()
    expect(() => parseWorkspace({ ...state, scripts: [{ ...state.scripts[0], ownerId: 'other' }] })).toThrow()
    expect(() => parseWorkspace({ ...state, schema: 2 })).toThrow()
    expect(() => parseWorkspace({ ...state, folders: null })).toThrow()
    expect(createText('Draft', 'draft').ownerId).toBe(FIXTURE_OWNER)
    expect(emptyWorkspace().scripts).toEqual([])
  })

  it('offers only type-appropriate modes and new speech defaults to manual', () => {
    expect(modesForText({ textType: 'song' })).toEqual(['bpm', 'manual'])
    expect(modesForText({ textType: 'speech' })).toEqual(['manual', 'time'])
    expect(Object.isFrozen(modesForText({ textType: 'song' }))).toBe(true)
    expect(createText().defaultMode).toBe('manual')
    expect(modeForText({ textType: 'song', defaultMode: 'time' })).toBe('bpm')
    expect(modeForText({ textType: 'speech', defaultMode: 'bpm' })).toBe('manual')
    expect(modeForText({ textType: 'song', defaultMode: 'manual' })).toBe('manual')
    expect(modeForText({ textType: 'speech', defaultMode: 'time' })).toBe('time')
  })
  it('normalizes legacy disallowed modes without touching cues, presets or document metadata', () => {
    const state = sampleWorkspace()
    for (const [textType, defaultMode, expected] of [
      ['song', 'time', 'bpm'], ['speech', 'bpm', 'manual'],
    ] as const) {
      const original = { ...state.scripts[0]!, textType, defaultMode }
      const result = parseWorkspace({ ...state, scripts: [original] }).scripts[0]!
      expect(result).toEqual({ ...original, defaultMode: expected })
      expect(result.version).toBe(original.version)
      expect(result.updatedAt).toBe(original.updatedAt)
    }
  })
  it('preserves all cue overrides and independent presets across type changes and reload', () => {
    const state = sampleWorkspace()
    const source = state.scripts[0]!
    const configured = editText(state, source.id, script => ({
      presets: { ...script.presets, bpm: { ...script.presets.bpm, bpm: 93, beatsPerCue: 0.5 },
        time: { ...script.presets.time, durationMs: 1234.5 } },
      cues: script.cues.map(cue => ({ ...cue, beatOverride: 0.75, durationOverrideMs: 1500.5 })),
    }))
    const original = configured.scripts[0]!
    const speech = editText(configured, source.id, () => ({ textType: 'speech' }))
    expect(speech.scripts[0]!.defaultMode).toBe('manual')
    const timed = editText(speech, source.id, () => ({ defaultMode: 'time' }))
    const song = editText(timed, source.id, () => ({ textType: 'song' }))
    expect(song.scripts[0]!.defaultMode).toBe('bpm')
    const restored = parseWorkspace(JSON.parse(JSON.stringify(song)))
    expect(restored.scripts[0]!.presets).toEqual(original.presets)
    expect(restored.scripts[0]!.cues).toEqual(original.cues)
    expect(restored.scripts[0]!.textType).toBe('song')
    expect(restored.scripts[0]!.defaultMode).toBe('bpm')
    expect(restored.scripts[0]!.presets).toEqual(original.presets)
  })
})
