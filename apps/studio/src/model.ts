import {
  createDefaultDisplay, createDefaultPresets, parseIndex, parseRecord, parseScript, parseString,
} from '@oculyr/shared-types'
import type { Cue, Folder, Script, Setlist, SyncMode } from '@oculyr/shared-types'

export const LOCAL_OWNER = 'studio-local'
export const WORKSPACE_KEY = 'oculyr.studio.workspace.v1'
export type { TextType } from '@oculyr/shared-types'
export const TEXT_TYPE_LABELS = { song: 'Song', speech: 'Speech' } as const
export type StudioScript = Script
const SONG_MODES: readonly SyncMode[] = Object.freeze(['bpm', 'manual'])
const SPEECH_MODES: readonly SyncMode[] = Object.freeze(['manual', 'time'])

export function modesForText(script: Pick<Script, 'textType'>): readonly SyncMode[] {
  return script.textType === 'song' ? SONG_MODES : SPEECH_MODES
}

/** Keep unchanged outer lines and reuse edited lines' metadata instead of resetting every cue. */
export function cuesFromText(cues: readonly Cue[], text: string, id: () => string = newId): readonly Cue[] {
  if (text === '') return []
  const lines = text.split(/\r\n?|\n/)
  let start = 0
  while (start < cues.length && start < lines.length && cues[start]!.text === lines[start]) start++
  let oldEnd = cues.length
  let newEnd = lines.length
  while (oldEnd > start && newEnd > start && cues[oldEnd - 1]!.text === lines[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  return lines.map((text, position) => {
    const previous = position < start ? cues[position]
      : position >= newEnd ? cues[oldEnd + position - newEnd]
      : position - start < oldEnd - start ? cues[position] : undefined
    return previous ? { ...previous, position, text }
      : { id: id(), position, text, beatOverride: null, durationOverrideMs: null }
  })
}

export function modeForText(script: Pick<Script, 'textType' | 'defaultMode'>): SyncMode {
  const modes = modesForText(script)
  return modes.includes(script.defaultMode) ? script.defaultMode : modes[0]!
}

function parseStudioScript(value: unknown): StudioScript {
  const script = parseScript(value)
  return Object.freeze({ ...script, defaultMode: modeForText(script) })
}

export interface Workspace {
  readonly schema: 1
  readonly revision: number
  readonly scripts: readonly StudioScript[]
  readonly folders: readonly Folder[]
  readonly setlists: readonly Setlist[]
}

export const newId = (): string => crypto.randomUUID()
export const nowIso = () => new Date().toISOString()

function timestamp(value: unknown): string {
  const text = parseString(value, 'timestamp')
  if (!Number.isFinite(Date.parse(text))) throw new Error('Invalid timestamp')
  return text
}

function unique<T extends { readonly id: string }>(values: readonly T[], field: string) {
  if (new Set(values.map(value => value.id)).size !== values.length) throw new Error(`Duplicate ${field} IDs`)
}

export function parseWorkspace(value: unknown, owner: string = LOCAL_OWNER): Workspace {
  const data = parseRecord(value, 'workspace')
  if (data.schema !== 1) throw new Error('Unsupported workspace version')
  if (!Array.isArray(data.scripts) || !Array.isArray(data.folders) || !Array.isArray(data.setlists)) {
    throw new Error('Workspace collections must be arrays')
  }
  const folders = Array.from(data.folders, value => {
    const item = parseRecord(value, 'folder')
    if (item.ownerId !== owner) throw new Error('Unexpected folder owner')
    return Object.freeze({
      id: parseString(item.id, 'folder.id'), ownerId: owner,
      name: parseString(item.name, 'folder.name').trim(),
      createdAt: timestamp(item.createdAt), updatedAt: timestamp(item.updatedAt),
    })
  })
  unique(folders, 'folder')
  if (new Set(folders.map(folder => folder.name.toLocaleLowerCase())).size !== folders.length) {
    throw new Error('A folder with that name already exists')
  }
  const folderIds = new Set(folders.map(folder => folder.id))
  const scripts = Array.from(data.scripts, value => {
    const script = parseStudioScript(value)
    if (script.ownerId !== owner) throw new Error('Unexpected text owner')
    if (script.folderId !== null && !folderIds.has(script.folderId)) throw new Error('Unknown text folder')
    return parseStudioScript({
      ...script, presets: { ...script.presets,
        bpm: { ...script.presets.bpm, bpm: Math.round(script.presets.bpm.bpm) } },
    })
  })
  unique(scripts, 'text')
  const scriptIds = new Set(scripts.map(script => script.id))
  const setlists = Array.from(data.setlists, value => {
    const item = parseRecord(value, 'setlist')
    if (item.ownerId !== owner || !Array.isArray(item.items)) throw new Error('Invalid setlist')
    const items = Array.from(item.items, (value, position) => {
      const row = parseRecord(value, 'setlist item')
      const scriptId = parseString(row.scriptId, 'setlist.scriptId')
      if (!scriptIds.has(scriptId)) throw new Error('Setlist references an unknown text')
      if (parseIndex(row.position, 'setlist.position') !== position) throw new Error('Invalid setlist ordering')
      return Object.freeze({ id: parseString(row.id, 'setlist.itemId'), scriptId, position })
    })
    unique(items, 'setlist item')
    return Object.freeze({
      id: parseString(item.id, 'setlist.id'), ownerId: owner,
      name: parseString(item.name, 'setlist.name').trim(), items: Object.freeze(items),
      createdAt: timestamp(item.createdAt), updatedAt: timestamp(item.updatedAt),
    })
  })
  unique(setlists, 'setlist')
  return Object.freeze({
    schema: 1, revision: parseIndex(data.revision, 'workspace.revision'),
    scripts: Object.freeze(scripts), folders: Object.freeze(folders), setlists: Object.freeze(setlists),
  })
}

export function emptyWorkspace(): Workspace {
  return parseWorkspace({ schema: 1, revision: 0, scripts: [], folders: [], setlists: [] })
}

export function linesFromText(text: string, id: () => string = newId): readonly Cue[] {
  return text.split(/\r\n?|\n/).map((text, position) => ({
    id: id(), position, text, beatOverride: null, durationOverrideMs: null,
  }))
}

export function createText(title = 'Untitled text', id = newId(), now = nowIso(), owner: string = LOCAL_OWNER): StudioScript {
  return parseStudioScript({
    textType: 'speech',
    id, ownerId: owner, folderId: null, title, description: '',
    defaultMode: 'manual', presets: createDefaultPresets(), display: createDefaultDisplay(),
    favourite: false, cues: linesFromText(''), createdAt: now, updatedAt: now,
    lastPerformedAt: null, version: 0,
  })
}

export function sampleWorkspace(): Workspace {
  const now = '2026-12-06T00:00:00Z'
  const samples = [
    ['sample-first-light', 'First Light', 'Find your rhythm.\n\nKeep your words in sight.\nLet the moment carry you.\nStay in sync.'],
    ['sample-opening-notes', 'Opening Notes', 'Every performance starts with a moment of courage.\nTake a breath. Make space for your voice.\nYour next word is already in sight.'],
    ['sample-long-verse', 'Long Verse', 'Take your time with every line, and let the words find their own rhythm.\nThe stage is yours.\nFinish with confidence.'],
  ]
  return parseWorkspace({
    schema: 1, revision: 0, folders: [], setlists: [],
    scripts: samples.map(([id, title, text], index) => ({
      ...createText(title!, id!, now), description: 'Original local sample · not synced',
      textType: index === 0 ? 'song' : 'speech', defaultMode: index === 0 ? 'bpm' : 'manual',
      favourite: index === 0, cues: linesFromText(text!),
    })),
  })
}

type ScriptPatch = Partial<Pick<StudioScript,
  'title' | 'textType' | 'description' | 'folderId' | 'favourite' | 'cues' | 'defaultMode' | 'presets' | 'display' | 'lastPerformedAt'
>>

export function editText(
  state: Workspace, id: string, change: (script: StudioScript) => ScriptPatch, now = nowIso(),
): Workspace {
  const before = state.scripts.find(script => script.id === id)
  if (!before) throw new Error('Text not found')
  const next = parseStudioScript({
    ...before, ...change(before), updatedAt: now, version: before.version + 1,
  })
  return { ...state, scripts: state.scripts.map(script => script.id === id ? next : script) }
}

export function duplicateText(state: Workspace, id: string, nextId = newId(), now = nowIso()): Workspace {
  const source = state.scripts.find(script => script.id === id)
  if (!source) throw new Error('Text not found')
  const copy = parseStudioScript({
    ...source, id: nextId, title: `${source.title} (copy)`, favourite: false,
    createdAt: now, updatedAt: now, lastPerformedAt: null, version: 0,
    cues: source.cues.map(cue => ({ ...cue, id: newId() })),
  })
  return { ...state, scripts: [...state.scripts, copy] }
}

export function deleteText(state: Workspace, id: string): Workspace {
  return {
    ...state, scripts: state.scripts.filter(script => script.id !== id),
    setlists: state.setlists.map(setlist => ({
      ...setlist, updatedAt: nowIso(),
      items: setlist.items.filter(item => item.scriptId !== id).map((item, position) => ({ ...item, position })),
    })),
  }
}

export function deleteFolder(state: Workspace, id: string): Workspace {
  return {
    ...state, folders: state.folders.filter(folder => folder.id !== id),
    scripts: state.scripts.map(script => script.folderId === id
      ? { ...script, folderId: null, updatedAt: nowIso(), version: script.version + 1 } : script),
  }
}

export function reorder<T extends { readonly id: string }>(items: readonly T[], id: string, target: number): T[] {
  const source = items.findIndex(item => item.id === id)
  if (source < 0 || !Number.isSafeInteger(target) || target < 0 || target >= items.length) {
    throw new Error('Invalid reorder operation')
  }
  const result = [...items]
  const [item] = result.splice(source, 1)
  result.splice(target, 0, item!)
  return result
}

export function moveCue(state: Workspace, scriptId: string, cueId: string, target: number): Workspace {
  return editText(state, scriptId, script => ({
    cues: reorder(script.cues, cueId, target).map((cue, position) => ({ ...cue, position })),
  }))
}

export function pasteIntoCue(
  cues: readonly Cue[], id: string, text: string, start: number, end: number, idFactory = newId,
): readonly Cue[] {
  const found = cues.find(cue => cue.id === id)
  if (!found) throw new Error('Cue not found')
  const combined = found.text.slice(0, start) + text + found.text.slice(end)
  return cues.flatMap(cue => cue.id !== id ? [cue] : combined.split(/\r\n?|\n/).map((text, index) =>
    index === 0 ? { ...cue, text } : { id: idFactory(), position: 0, text, beatOverride: null, durationOverrideMs: null },
  )).map((cue, position) => ({ ...cue, position }))
}
