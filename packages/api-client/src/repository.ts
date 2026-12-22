import { parseIndex, parseRecord } from '@oculyr/shared-types'
import type { Folder, Profile, Script, UserPreferences } from '@oculyr/shared-types'
import { cueRows, displayRow, owned, readFolder, readPreferences, readProfile, readScript, scriptPatch, uuid } from './mapping.js'
import { RepositoryError } from './transport.js'
import type { UserTransport } from './transport.js'

export interface AccountWorkspace {
  readonly scripts: readonly Script[]; readonly folders: readonly Folder[]
  readonly profile: Profile; readonly preferences: UserPreferences
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const conflict = () => new RepositoryError('conflict', 'Cloud content changed during this operation. Export your edits or reload.')

export class UserRepository {
  readonly owner: string
  constructor(readonly transport: UserTransport, owner: string) { this.owner = uuid(owner) }
  async #all(table: string, filters: Record<string, string>, signal: AbortSignal) {
    const rows: unknown[] = []
    for (let offset = 0; offset < 100000; offset += 500) {
      signal.throwIfAborted()
      const page = await this.transport.rows(table, filters, offset, 500, signal)
      rows.push(...page)
      if (page.length < 500) return rows
    }
    throw new RepositoryError('backend', 'Account collection exceeds the supported loading limit.')
  }
  #owned(table: string, signal: AbortSignal) { return this.#all(table, { owner_id: this.owner }, signal) }
  async load(signal: AbortSignal): Promise<AccountWorkspace> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const [scripts, folders, profiles, preferences] = await Promise.all([
        this.#owned('scripts', signal), this.#owned('folders', signal),
        this.#all('profiles', { id: this.owner }, signal), this.#owned('user_preferences', signal),
      ])
      const lines = await this.#owned('script_lines', signal)
      const after = await this.#owned('scripts', signal)
      const versions = (rows: unknown[]) => rows.map(row => {
        const record = owned(row, this.owner)
        return [uuid(record.id), parseIndex(record.version, 'version')]
      })
      if (!same(versions(scripts), versions(after))) continue
      if (profiles.length !== 1 || preferences.length !== 1) throw new RepositoryError('backend', 'Account profile/preferences are unavailable. Check that database migrations have been applied.')
      const parsedScripts = scripts.map(row => {
        const id = uuid(parseRecord(row, 'script').id)
        return readScript(row, lines.filter(line => parseRecord(line, 'cue').script_id === id), this.owner)
      })
      // Validate every fetched row, including any dangling/malicious response rows.
      const ids = new Set(parsedScripts.map(script => script.id))
      for (const line of lines) if (!ids.has(uuid(owned(line, this.owner).script_id))) throw new Error('Unknown cue parent')
      return { scripts: parsedScripts, folders: folders.map(row => readFolder(row, this.owner)),
        profile: readProfile(profiles[0], this.owner), preferences: readPreferences(preferences[0], this.owner) }
    }
    throw conflict()
  }
  async #script(id: string, signal: AbortSignal): Promise<Script | null> {
    const rows = await this.#all('scripts', { id: uuid(id), owner_id: this.owner }, signal)
    if (!rows.length) return null
    const lines = await this.#all('script_lines', { script_id: id, owner_id: this.owner }, signal)
    const after = await this.#all('scripts', { id, owner_id: this.owner }, signal)
    if (!after.length || parseRecord(rows[0], 'script').version !== parseRecord(after[0], 'script').version) throw conflict()
    return readScript(rows[0], lines, this.owner)
  }
  async saveScript(script: Script, version: number | null, signal: AbortSignal): Promise<Script> {
    if (script.ownerId !== this.owner) throw new Error('Unexpected write owner')
    const cues = cueRows(script.cues)
    const patch = scriptPatch(script)
    try {
      const result = await this.transport.rpc('save_script', { p_id: uuid(script.id), p_expected_version: version, p_patch: patch, p_cues: cues }, signal)
      return readScript(Array.isArray(result) && result.length === 1 ? result[0] : result,
        cues.map(row => ({ ...row, owner_id: this.owner, script_id: script.id })), this.owner)
    } catch (error) {
      // Resolve a lost success response without creating a duplicate or overwriting another writer.
      if (!signal.aborted && error instanceof RepositoryError && ['conflict','backend'].includes(error.kind)) {
        const saved = await this.#script(script.id, signal)
        if (saved && same(scriptPatch(saved), patch) && same(cueRows(saved.cues), cues)) return saved
      }
      throw error
    }
  }
  async deleteScript(id: string, version: number, signal: AbortSignal): Promise<void> {
    try { await this.transport.rpc('delete_script', { p_id: uuid(id), p_expected_version: version }, signal) }
    catch (error) {
      if (!signal.aborted && error instanceof RepositoryError && error.kind === 'backend' && !await this.#script(id, signal)) return
      throw error
    }
  }
  async saveFolder(folder: Folder, before: Folder | undefined, signal: AbortSignal): Promise<Folder> {
    if (folder.ownerId !== this.owner) throw new Error('Unexpected folder write owner')
    const parentId = folder.parentId == null ? null : uuid(folder.parentId)
    if (parentId === folder.id || (before && (before.parentId ?? null) !== parentId)) {
      throw new Error('Folder parents cannot be changed')
    }
    const matches = (saved: Folder) => saved.id === folder.id && saved.name === folder.name
      && (saved.parentId ?? null) === parentId
    const filters = before ? { id: folder.id, owner_id: this.owner, updated_at: before.updatedAt } : {}
    try {
      const result = await this.transport.write('folders', before ? 'update' : 'insert', filters,
        before ? { name: folder.name } : { id: uuid(folder.id), owner_id: this.owner, name: folder.name,
          ...(parentId === null ? {} : { parent_id: parentId }) }, signal)
      if (result.length === 1) {
        const saved = readFolder(result[0], this.owner)
        if (!matches(saved)) throw conflict()
        return saved
      }
    } catch (error) {
      if (signal.aborted || !(error instanceof RepositoryError) || error.kind !== 'backend') throw error
    }
    const rows = await this.#all('folders', { id: folder.id, owner_id: this.owner }, signal)
    if (rows.length === 1) {
      const current = readFolder(rows[0], this.owner)
      if (matches(current)) return current
    }
    throw conflict()
  }
  async deleteFolder(folder: Folder, signal: AbortSignal): Promise<void> {
    const result = await this.transport.write('folders', 'delete', { id: uuid(folder.id), owner_id: this.owner, updated_at: folder.updatedAt }, {}, signal)
    if (!result.length && (await this.#all('folders', { id: folder.id, owner_id: this.owner }, signal)).length) throw conflict()
  }
  async moveFolder(folder: Folder, parentId: string | null, signal: AbortSignal): Promise<Folder> {
    if (folder.ownerId !== this.owner) throw new Error('Unexpected folder write owner')
    if (parentId === folder.id) throw new Error('A folder cannot contain itself')
    const result = await this.transport.rpc('move_folder', { p_id: uuid(folder.id),
      p_expected_updated_at: folder.updatedAt, p_parent_id: parentId === null ? null : uuid(parentId) }, signal)
    signal.throwIfAborted()
    const saved = readFolder(Array.isArray(result) && result.length === 1 ? result[0] : result, this.owner)
    if (saved.id !== folder.id || saved.name !== folder.name || (saved.parentId ?? null) !== parentId
      || saved.createdAt !== folder.createdAt) throw conflict()
    return saved
  }
  async profile(name: string, signal: AbortSignal): Promise<Profile> {
    const rows = await this.transport.write('profiles', 'update', { id: this.owner }, { display_name: name }, signal)
    if (rows.length !== 1) throw conflict()
    return readProfile(rows[0], this.owner)
  }
  async preferences(value: UserPreferences, signal: AbortSignal): Promise<UserPreferences> {
    if (value.ownerId !== this.owner) throw new Error('Unexpected preferences owner')
    const rows = await this.transport.write('user_preferences', 'update', { owner_id: this.owner },
      { theme: value.theme, ...displayRow(value.display) }, signal)
    if (rows.length !== 1) throw conflict()
    return readPreferences(rows[0], this.owner)
  }
}
