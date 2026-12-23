import { cueRows, RepositoryError, scriptPatch } from '@oculyr/api-client'
import type { UserRepository } from '@oculyr/api-client'
import type { Folder, Script, UserPreferences } from '@oculyr/shared-types'
import { emptyWorkspace, parseWorkspace } from './model.js'
import type { Workspace } from './model.js'
import type { StudioSnapshot, StudioStorePort } from './store-types.js'

const signature = (script: Script) => JSON.stringify([scriptPatch(script), cueRows(script.cues)])
const folderSignature = (folder: Folder) => JSON.stringify([folder.name, folder.parentId ?? null])
const message = (error: unknown) => error instanceof RepositoryError ? error.message
  : 'Cloud content could not be validated or saved. Your pending edits remain in memory; export them before leaving.'

export class CloudStore implements StudioStorePort {
  readonly repository: Pick<UserRepository, 'owner' | 'load' | 'saveScript' | 'deleteScript' | 'saveFolder' | 'moveFolder' | 'deleteFolder' | 'profile' | 'preferences'>
  readonly authRequired: () => void
  readonly kind = 'cloud' as const
  readonly owner: string
  readonly #listeners = new Set<() => void>()
  readonly #scripts = new Map<string, Script>()
  readonly #folders = new Map<string, Folder>()
  #snapshot: StudioSnapshot = Object.freeze({ workspace: emptyWorkspace(), status: 'loading', error: null, blocked: true })
  #controller = new AbortController()
  readonly #operations = new Map<string, Promise<void>>()
  readonly #errors = new Map<string, string>()
  readonly #conflicts = new Set<string>()
  #tail: Promise<void> = Promise.resolve()
  #generation = 0
  #disposed = false
  #loaded = false
  constructor(repository: CloudStore['repository'], authRequired: () => void = () => {}) {
    this.repository = repository; this.authRequired = authRequired; this.owner = repository.owner
  }
  savedScript(id: string): Script | null {
    if (this.#disposed || !this.#loaded || this.#conflicts.has(`text:${id}`) || this.#operations.has(`text:${id}`) || this.#snapshot.blocked) return null
    const saved = this.#scripts.get(id)
    const current = this.#snapshot.workspace.scripts.find(script => script.id === id)
    return saved && current && signature(saved) === signature(current) ? saved : null
  }
  getSnapshot = () => this.#snapshot
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #publish(patch: Partial<StudioSnapshot>) {
    if (this.#disposed) return
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch })
    for (const listener of this.#listeners) listener()
  }
  textStatus(id: string) {
    if (this.#operations.has(`text:${id}`)) return 'saving' as const
    if (this.#errors.has(`text:${id}`)) return 'error' as const
    return this.hasUnsavedChanges(id) ? 'dirty' as const : 'saved' as const
  }
  folderStatus(id: string) {
    if (!this.#loaded || this.#disposed) return 'loading' as const
    if (this.#operations.has(`folder:${id}`)) return 'saving' as const
    if (this.#conflicts.has(`folder:${id}`)) return 'conflict' as const
    const current = this.#snapshot.workspace.folders.find(folder => folder.id === id)
    const saved = this.#folders.get(id)
    const matches = current && saved && folderSignature(current) === folderSignature(saved)
    if (this.#errors.has(`folder:${id}`)) return matches ? 'attention' as const : 'error' as const
    return matches ? 'saved' as const : 'dirty' as const
  }
  hasUnsavedChanges(id?: string): boolean {
    if (!this.#loaded) return false
    const { scripts, folders } = this.#snapshot.workspace
    if (id !== undefined) {
      const current = scripts.find(script => script.id === id)
      const saved = this.#scripts.get(id)
      return this.#operations.has(`text:${id}`) || (!!current !== !!saved)
        || (!!current && !!saved && signature(current) !== signature(saved))
    }
    if (this.#operations.size) return true
    return scripts.length !== this.#scripts.size || folders.length !== this.#folders.size
      || scripts.some(script => !this.#scripts.has(script.id) || signature(script) !== signature(this.#scripts.get(script.id)!))
      || folders.some(folder => !this.#folders.has(folder.id) || folderSignature(this.#folders.get(folder.id)!) !== folderSignature(folder))
  }
  reload() {
    this.#disposed = false
    this.#controller.abort()
    this.#controller = new AbortController()
    this.#operations.clear(); this.#errors.clear(); this.#conflicts.clear()
    this.#tail = Promise.resolve()
    const generation = ++this.#generation
    const { signal } = this.#controller
    this.#publish({ status: 'loading', blocked: true, error: null })
    void this.repository.load(signal).then(data => {
      if (generation !== this.#generation || signal.aborted) return
      const workspace = parseWorkspace({ ...data, schema: 1, revision: 0 }, this.owner)
      this.#scripts.clear(); this.#folders.clear()
      for (const script of workspace.scripts) this.#scripts.set(script.id, script)
      for (const folder of workspace.folders) this.#folders.set(folder.id, folder)
      this.#loaded = true
      this.#publish({ workspace, profile: data.profile, preferences: data.preferences, status: 'saved', blocked: false, error: null })
    }).catch(error => {
      if (generation !== this.#generation || signal.aborted) return
      this.#publish({ status: 'error', blocked: !this.#loaded, error: message(error) })
      if (error instanceof RepositoryError && error.kind === 'auth') this.authRequired()
    })
  }
  moveFolder(id: string, parentId: string | null): Promise<void> {
    return this.#run(`folder:${id}`, async (active, signal) => {
      const before = this.#folders.get(id)
      if (!before) throw new RepositoryError('backend', 'Save this folder before moving it.')
      // Validate against the current account tree, without optimistically moving
      // anything or adopting an unrelated server folder/name.
      parseWorkspace({ ...this.#snapshot.workspace, folders: this.#snapshot.workspace.folders.map(folder =>
        folder.id === id ? { ...folder, parentId } : folder) }, this.owner)
      const saved = await this.repository.moveFolder(before, parentId, signal)
      if (!active()) return
      this.#folders.set(id, saved)
      this.#publish({ workspace: { ...this.#snapshot.workspace,
        folders: this.#snapshot.workspace.folders.map(current => current.id === id
          ? { ...saved, name: current.name } : current) } })
    })
  }
  mutate(change: (workspace: Workspace) => Workspace): boolean {
    if (this.#disposed || this.#snapshot.blocked) return false
    try {
      const workspace = parseWorkspace({ ...change(this.#snapshot.workspace), revision: this.#snapshot.workspace.revision + 1 }, this.owner)
      if (workspace.folders.some(folder => {
        const previous = this.#snapshot.workspace.folders.find(item => item.id === folder.id)
        return previous && (previous.parentId ?? null) !== (folder.parentId ?? null)
      })) throw new Error('Folder parents cannot be changed')
      this.#publish({ workspace, status: this.#operations.size ? 'saving' : this.#errors.size ? 'error' : 'dirty' })
      return true
    } catch {
      this.#publish({ status: 'error', error: 'Invalid account workspace change. The previous valid content is retained.' })
      return false
    }
  }
  #run(key: string, work: (active: () => boolean, signal: AbortSignal) => Promise<void>): Promise<void> {
    const pending = this.#operations.get(key)
    if (pending) return pending
    if (this.#disposed || this.#snapshot.blocked || this.#conflicts.has(key)) return Promise.resolve()
    const generation = this.#generation
    const { signal } = this.#controller
    const active = () => generation === this.#generation && !signal.aborted && !this.#disposed
    const operation = this.#tail.then(async () => {
      if (!active()) return
      this.#errors.delete(key)
      await work(active, signal)
    }).catch(error => {
      if (!active()) return
      if (error instanceof RepositoryError && error.kind === 'conflict') this.#conflicts.add(key)
      this.#errors.set(key, message(error))
      if (error instanceof RepositoryError && error.kind === 'auth') this.authRequired()
    }).finally(() => {
      if (!active()) return
      this.#operations.delete(key)
      this.#publish({
        status: this.#operations.size ? 'saving' : this.#errors.size ? 'error' : this.hasUnsavedChanges() ? 'dirty' : 'saved',
        error: this.#errors.values().next().value ?? null,
      })
    })
    this.#operations.set(key, operation)
    this.#tail = operation
    this.#publish({ status: 'saving' })
    return operation
  }
  saveText(id: string): Promise<void> {
    const target = this.#snapshot.workspace.scripts.find(script => script.id === id)
    const before = this.#scripts.get(id)
    if (!target || (before && signature(before) === signature(target))) return Promise.resolve()
    return this.#run(`text:${id}`, async (active, signal) => {
      // Version and draft are captured by this particular Save text activation.
      const saved = await this.repository.saveScript(target, before?.version ?? null, signal)
      if (!active()) return
      this.#scripts.set(saved.id, saved)
      this.#publish({ workspace: { ...this.#snapshot.workspace, scripts: this.#snapshot.workspace.scripts.map(current =>
        current.id === id && signature(current) === signature(target) ? saved : current) } })
    })
  }
  saveFolder(id: string): Promise<void> {
    const target = this.#snapshot.workspace.folders.find(folder => folder.id === id)
    const before = this.#folders.get(id)
    if (!target || (before && folderSignature(target) === folderSignature(before))) return Promise.resolve()
    return this.#run(`folder:${id}`, async (active, signal) => {
      const saved = await this.repository.saveFolder(target, before, signal)
      if (!active()) return
      this.#folders.set(id, saved)
      this.#publish({ workspace: { ...this.#snapshot.workspace, folders: this.#snapshot.workspace.folders.map(current =>
        current.id === id && folderSignature(current) === folderSignature(target) ? saved : current) } })
    })
  }
  removeText(id: string): Promise<void> {
    const before = this.#scripts.get(id)
    return this.#run(`text:${id}`, async (active, signal) => {
      if (before) await this.repository.deleteScript(id, before.version, signal)
      if (!active()) return
      this.#scripts.delete(id)
      this.#publish({ workspace: { ...this.#snapshot.workspace, scripts: this.#snapshot.workspace.scripts.filter(script => script.id !== id) } })
    })
  }
  removeFolder(id: string): Promise<void> {
    const before = this.#folders.get(id)
    return this.#run(`folder:${id}`, async (active, signal) => {
      if (this.#snapshot.workspace.folders.some(folder => folder.parentId === id)) {
        throw new RepositoryError('backend', 'Remove subfolders before deleting this folder. No texts have been deleted.')
      }
      const affected = [...this.#scripts.values()].filter(script => script.folderId === id)
      if (before) await this.repository.deleteFolder(before, signal)
      // The database unfiles saved scripts and owns their new versions.
      const remote = before && affected.length ? await this.repository.load(signal) : null
      if (!active()) return
      const acknowledged = new Map<string, Script>()
      for (const previous of affected) {
        const saved = remote?.scripts.find(script => script.id === previous.id)
        if (!saved || signature(saved) !== signature({ ...previous, folderId: null })) {
          // A relationship update must not silently adopt another writer's text version.
          this.#conflicts.add(`text:${previous.id}`)
          this.#errors.set(`text:${previous.id}`, 'This text changed elsewhere. Export your edits or reload before saving.')
        } else {
          this.#scripts.set(saved.id, saved)
          acknowledged.set(saved.id, saved)
        }
      }
      this.#folders.delete(id)
      this.#publish({ workspace: {
        ...this.#snapshot.workspace,
        folders: this.#snapshot.workspace.folders.filter(folder => folder.id !== id),
        scripts: this.#snapshot.workspace.scripts.map(current => {
          if (current.folderId !== id) return current
          const saved = acknowledged.get(current.id)
          const previous = affected.find(script => script.id === current.id)
          if (saved && previous && signature(current) === signature(previous)) return saved
          return { ...current, folderId: null, version: saved?.version ?? current.version }
        }),
      } })
    })
  }
  async updateProfile(name: string) {
    const generation = this.#generation
    const profile = await this.repository.profile(name, this.#controller.signal)
    if (generation === this.#generation) this.#publish({ profile })
  }
  async updatePreferences(value: UserPreferences) {
    const generation = this.#generation
    const preferences = await this.repository.preferences(value, this.#controller.signal)
    if (generation === this.#generation) this.#publish({ preferences })
  }
  dispose() {
    this.#controller.abort(); ++this.#generation
    this.#scripts.clear(); this.#folders.clear(); this.#loaded = false
    this.#operations.clear(); this.#errors.clear(); this.#conflicts.clear(); this.#tail = Promise.resolve()
    this.#publish({ workspace: emptyWorkspace(), profile: undefined, preferences: undefined, status: 'loading', blocked: true })
    this.#disposed = true
  }
}
