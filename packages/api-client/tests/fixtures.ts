import { vi } from 'vitest'
import { createDefaultDisplay, createDefaultPresets, parseRecord, parseScript } from '@oculyr/shared-types'
import { cueRows, displayRow, scriptPatch } from '../src/mapping.js'
import { RepositoryError } from '../src/transport.js'
import type { UserTransport } from '../src/transport.js'

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
export const owner = id(1)
export const now = '2026-12-06T00:00:00Z'
export function document(count = 2) {
  return parseScript({ id: id(10), ownerId: owner, folderId: null, title: 'Draft', description: '', textType: 'speech',
    favourite: false, defaultMode: 'manual', presets: createDefaultPresets(), display: createDefaultDisplay(),
    cues: Array.from({ length: count }, (_, position) => ({ id: id(100 + position), position, text: position === 1 ? '' : `Line ${position}` })),
    createdAt: now, updatedAt: now, lastPerformedAt: null, version: 1 })
}
export const row = (script = document()) => ({ ...scriptPatch(script), id: script.id, owner_id: script.ownerId,
  created_at: script.createdAt, updated_at: script.updatedAt, version: script.version })
export const lines = (script = document()) => cueRows(script.cues).map(cue => ({ ...cue, owner_id: owner, script_id: script.id }))

export class MemoryTransport implements UserTransport {
  tables: Record<string, Record<string, unknown>[]> = {
    scripts: [row()], script_lines: lines(), folders: [],
    profiles: [{ id: owner, display_name: 'Writer' }],
    user_preferences: [{ owner_id: owner, theme: 'dark', ...displayRow(createDefaultDisplay()) }],
  }
  rows = vi.fn(async (table: string, filters: Readonly<Record<string, string>>, offset: number, limit: number, signal: AbortSignal): Promise<unknown[]> => {
    signal.throwIfAborted()
    return (this.tables[table] ?? []).filter(row => Object.entries(filters).every(([key,value]) => row[key] === value)).slice(offset, offset + limit)
  })
  rpc = vi.fn(async (name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> => {
    signal.throwIfAborted()
    if (name === 'move_folder') {
      const current = this.tables.folders!.find(row => row.id === args.p_id)
      if (!current || current.updated_at !== args.p_expected_updated_at) throw new RepositoryError('conflict', 'Stale folder')
      const saved = { ...current, parent_id: args.p_parent_id, updated_at: '2026-12-22T00:00:00Z' }
      this.tables.folders = this.tables.folders!.map(row => row === current ? saved : row)
      return saved
    }
    const current = this.tables.scripts!.find(row => row.id === args.p_id)
    if (name === 'delete_script') {
      if (!current) throw new RepositoryError('backend', 'Unavailable')
      this.tables.scripts = this.tables.scripts!.filter(row => row.id !== args.p_id)
      this.tables.script_lines = this.tables.script_lines!.filter(row => row.script_id !== args.p_id)
      return null
    }
    if (current && args.p_expected_version === null) throw new RepositoryError('backend', 'Unavailable')
    if (current && current.version !== args.p_expected_version) throw new RepositoryError('conflict', 'Stale')
    const saved = { ...parseRecord(args.p_patch, 'patch'), id: args.p_id, owner_id: owner,
      created_at: now, updated_at: now, version: current ? Number(current.version) + 1 : 1 }
    this.tables.scripts = [...this.tables.scripts!.filter(row => row.id !== args.p_id), saved]
    this.tables.script_lines = (args.p_cues as Record<string, unknown>[]).map(cue => ({ ...cue, owner_id: owner, script_id: args.p_id }))
    return saved
  })
  write = vi.fn(async (table: string, action: 'insert' | 'update' | 'delete', filters: Readonly<Record<string, string>>, data: Record<string, unknown>, signal: AbortSignal): Promise<unknown[]> => {
    signal.throwIfAborted()
    const existing = this.tables[table] ?? []
    if (action === 'insert') {
      const result = { ...data, created_at: now, updated_at: now }
      this.tables[table] = [...existing, result]
      return [result]
    }
    const matches = existing.filter(row => Object.entries(filters).every(([key,value]) => row[key] === value))
    if (action === 'delete') { this.tables[table] = existing.filter(row => !matches.includes(row)); return matches }
    const result = matches.map(row => ({ ...row, ...data }))
    this.tables[table] = existing.map(row => result[matches.indexOf(row)] ?? row)
    return result
  })
}
