import {
  createDefaultDisplay, createDefaultPresets, parseIndex, parseRecord, parseScript, parseString,
} from '@oculyr/shared-types'
import type { Cue, Folder, Script, SyncMode } from '@oculyr/shared-types'

export type { TextType } from '@oculyr/shared-types'
export const TEXT_TYPE_LABELS = { song: 'Song', speech: 'Speech' } as const
export type StudioScript = Script
const SONG_MODES: readonly SyncMode[] = Object.freeze(['bpm', 'manual'])
const SPEECH_MODES: readonly SyncMode[] = Object.freeze(['manual', 'time'])

export function modesForText(script: Pick<Script, 'textType'>): readonly SyncMode[] {
  return script.textType === 'song' ? SONG_MODES : SPEECH_MODES
}

export function libraryPath(folderId?: string | null): string {
  return folderId ? `/library/folders/${encodeURIComponent(folderId)}` : '/library'
}

export function folderTrail(folders: readonly Folder[], id: string | null): readonly Folder[] {
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  const trail: Folder[] = []
  const seen = new Set<string>()
  while (id !== null) {
    if (seen.has(id)) throw new Error('Cyclic folder relationship')
    seen.add(id)
    const folder = byId.get(id)
    if (!folder) throw new Error('Unknown parent folder')
    trail.push(folder)
    id = folder.parentId ?? null
  }
  return trail.reverse()
}

export function folderLabel(folders: readonly Folder[], id: string): string {
  return folderTrail(folders, id).map(folder => folder.name).join(' / ')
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

export function parseWorkspace(value: unknown, owner: string): Workspace {
  const data = parseRecord(value, 'workspace')
  if (data.schema !== 1) throw new Error('Unsupported workspace version')
  if (!Array.isArray(data.scripts) || !Array.isArray(data.folders)) {
    throw new Error('Workspace collections must be arrays')
  }
  const folders = Array.from(data.folders, value => {
    const item = parseRecord(value, 'folder')
    if (item.ownerId !== owner) throw new Error('Unexpected folder owner')
    return Object.freeze({
      id: parseString(item.id, 'folder.id'), ownerId: owner,
      parentId: item.parentId === undefined || item.parentId === null ? null : parseString(item.parentId, 'folder.parentId'),
      name: parseString(item.name, 'folder.name').trim(),
      createdAt: timestamp(item.createdAt), updatedAt: timestamp(item.updatedAt),
    })
  })
  unique(folders, 'folder')
  if (new Set(folders.map(folder => JSON.stringify([folder.parentId, folder.name.toLocaleLowerCase()]))).size !== folders.length) {
    throw new Error('A folder with that name already exists in this location')
  }
  const folderIds = new Set(folders.map(folder => folder.id))
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  const checked = new Set<string>()
  for (const folder of folders) {
    const path = new Set<string>()
    let current: string | null = folder.id
    while (current !== null && !checked.has(current)) {
      if (path.has(current)) throw new Error('Cyclic folder relationship')
      path.add(current)
      const parent = byId.get(current)
      if (!parent) throw new Error('Unknown parent folder')
      current = parent.parentId
    }
    for (const id of path) checked.add(id)
  }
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
  return Object.freeze({
    schema: 1, revision: parseIndex(data.revision, 'workspace.revision'),
    scripts: Object.freeze(scripts), folders: Object.freeze(folders),
  })
}

export function emptyWorkspace(): Workspace {
  return Object.freeze({ schema: 1, revision: 0, scripts: Object.freeze([]), folders: Object.freeze([]) })
}

export function linesFromText(text: string, id: () => string = newId): readonly Cue[] {
  return text.split(/\r\n?|\n/).map((text, position) => ({
    id: id(), position, text, beatOverride: null, durationOverrideMs: null,
  }))
}

export function createText(title = 'Untitled text', id = newId(), now = nowIso(), owner: string): StudioScript {
  return parseStudioScript({
    textType: 'speech',
    id, ownerId: owner, folderId: null, title, description: '',
    defaultMode: 'manual', presets: createDefaultPresets(), display: createDefaultDisplay(),
    favourite: false, cues: linesFromText(''), createdAt: now, updatedAt: now,
    lastPerformedAt: null, version: 0,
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

export function deleteText(state: Workspace, id: string): Workspace {
  return {
    ...state, scripts: state.scripts.filter(script => script.id !== id),
  }
}

export function deleteFolder(state: Workspace, id: string): Workspace {
  if (state.folders.some(folder => folder.parentId === id)) throw new Error('Remove subfolders before deleting this folder')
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
