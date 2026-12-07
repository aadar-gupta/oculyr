import { cueRows, RepositoryError, scriptPatch } from '@oculyr/api-client'
import type { UserRepository } from '@oculyr/api-client'
import type { Folder, Script, UserPreferences } from '@oculyr/shared-types'
import { emptyWorkspace, parseWorkspace } from './model.js'
import type { Workspace } from './model.js'
import type { StudioSnapshot, StudioStorePort } from './store.js'

const signature = (script: Script) => JSON.stringify([scriptPatch(script), cueRows(script.cues)])
const message = (error: unknown) => error instanceof RepositoryError ? error.message
  : 'Cloud content could not be validated or saved. Your pending edits remain in memory; export them before leaving.'

export class CloudStore implements StudioStorePort {
  readonly repository: Pick<UserRepository, 'owner' | 'load' | 'saveScript' | 'deleteScript' | 'saveFolder' | 'deleteFolder' | 'profile' | 'preferences'>
  readonly authRequired: () => void
  readonly kind = 'cloud' as const
  readonly owner: string
  readonly #listeners = new Set<() => void>()
  readonly #scripts = new Map<string, Script>()
  readonly #folders = new Map<string, Folder>()
  #snapshot: StudioSnapshot = Object.freeze({ workspace: emptyWorkspace(), status: 'loading', error: null, blocked: true })
  #controller = new AbortController()
  #timer: ReturnType<typeof setTimeout> | undefined
  #inflight: Promise<void> | undefined
  #generation = 0
  #disposed = false
  #loaded = false
  #conflict = false
  constructor(repository: CloudStore['repository'], authRequired: () => void = () => {}) {
    this.repository = repository; this.authRequired = authRequired; this.owner = repository.owner
  }
  savedScript(id: string): Script | null {
    if (this.#disposed || !this.#loaded || this.#conflict || this.#snapshot.blocked) return null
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
  hasUnsavedChanges(): boolean {
    if (!this.#loaded) return false
    const { scripts, folders } = this.#snapshot.workspace
    return scripts.length !== this.#scripts.size || folders.length !== this.#folders.size
      || scripts.some(script => !this.#scripts.has(script.id) || signature(script) !== signature(this.#scripts.get(script.id)!))
      || folders.some(folder => this.#folders.get(folder.id)?.name !== folder.name)
  }
  reload() {
    this.#disposed = false
    this.#controller.abort()
    this.#controller = new AbortController()
    this.#inflight = undefined
    if (this.#timer) clearTimeout(this.#timer)
    const generation = ++this.#generation
    const { signal } = this.#controller
    this.#conflict = false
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
  useTemporaryWorkspace() {
    this.#publish({ error: 'Cloud mode never falls back to local data. Use the explicitly separate local workspace instead.' })
  }
  mutate(change: (workspace: Workspace) => Workspace): boolean {
    if (this.#disposed || this.#snapshot.blocked) return false
    try {
      const workspace = parseWorkspace({ ...change(this.#snapshot.workspace), revision: this.#snapshot.workspace.revision + 1 }, this.owner)
      this.#publish({ workspace, status: this.#conflict ? 'error' : 'dirty', error: this.#conflict ? this.#snapshot.error : null })
      this.#schedule()
      return true
    } catch {
      this.#publish({ status: 'error', error: 'Invalid account workspace change. The previous valid content is retained.' })
      return false
    }
  }
  #schedule() {
    if (this.#timer) clearTimeout(this.#timer)
    if (!this.#disposed && !this.#conflict) this.#timer = setTimeout(() => { this.#timer = undefined; void this.flush() }, 350)
  }
  async flush(): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = undefined
    if (this.#inflight) return this.#inflight
    if (this.#disposed || this.#snapshot.blocked || this.#conflict || !this.hasUnsavedChanges()) return
    const target = this.#snapshot.workspace
    const generation = this.#generation
    const { signal } = this.#controller
    const active = () => generation === this.#generation && !signal.aborted && !this.#disposed
    this.#publish({ status: 'saving', error: null })
    this.#inflight = (async () => {
      for (const folder of target.folders) {
        const before = this.#folders.get(folder.id)
        if (before?.name === folder.name) continue
        const saved = await this.repository.saveFolder(folder, before, signal)
        if (!active()) return
        this.#folders.set(saved.id, saved)
        this.#publish({ workspace: { ...this.#snapshot.workspace, folders: this.#snapshot.workspace.folders.map(current =>
          current.id === folder.id && current.name === folder.name ? saved : current) } })
      }
      for (const script of target.scripts) {
        const before = this.#scripts.get(script.id)
        if (before && signature(before) === signature(script)) continue
        const saved = await this.repository.saveScript(script, before?.version ?? null, signal)
        if (!active()) return
        this.#scripts.set(saved.id, saved)
        this.#publish({ workspace: { ...this.#snapshot.workspace, scripts: this.#snapshot.workspace.scripts.map(current =>
          current.id === script.id && signature(current) === signature(script) ? saved : current) } })
      }
      for (const [id, script] of this.#scripts) {
        if (target.scripts.some(script => script.id === id)) continue
        await this.repository.deleteScript(id, script.version, signal)
        if (!active()) return
        this.#scripts.delete(id)
      }
      for (const [id, folder] of this.#folders) {
        if (target.folders.some(folder => folder.id === id)) continue
        await this.repository.deleteFolder(folder, signal)
        if (!active()) return
        this.#folders.delete(id)
      }
      if (active()) this.#publish({ status: this.hasUnsavedChanges() ? 'dirty' : 'saved', error: null })
    })().catch(error => {
      if (!active()) return
      this.#conflict = error instanceof RepositoryError && error.kind === 'conflict'
      this.#publish({ status: 'error', error: message(error) })
      if (error instanceof RepositoryError && error.kind === 'auth') this.authRequired()
    }).finally(() => {
      if (!active()) return
      this.#inflight = undefined
      if (this.hasUnsavedChanges() && this.#snapshot.status !== 'error') this.#schedule()
    })
    return this.#inflight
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
    if (this.#timer) clearTimeout(this.#timer)
    this.#controller.abort(); ++this.#generation
    this.#scripts.clear(); this.#folders.clear(); this.#loaded = false; this.#inflight = undefined
    this.#publish({ workspace: emptyWorkspace(), profile: undefined, preferences: undefined, status: 'loading', blocked: true })
    this.#disposed = true
  }
}
