import { emptyWorkspace, LOCAL_OWNER, parseWorkspace, sampleWorkspace, WORKSPACE_KEY } from './model.js'
import type { Workspace } from './model.js'
import type { Profile, Script, UserPreferences } from '@oculyr/shared-types'

export type SaveStatus = 'ready' | 'dirty' | 'saving' | 'saved' | 'error' | 'temporary' | 'loading'
export interface StudioSnapshot {
  readonly workspace: Workspace
  readonly status: SaveStatus
  readonly error: string | null
  readonly blocked: boolean
  readonly profile?: Profile | undefined
  readonly preferences?: UserPreferences | undefined
}
export interface StudioStorePort {
  readonly owner: string
  readonly kind: 'local' | 'cloud'
  getSnapshot(): StudioSnapshot
  subscribe(listener: () => void): () => void
  hasUnsavedChanges(): boolean
  savedScript?(id: string): Script | null
  mutate(change: (workspace: Workspace) => Workspace): boolean
  flush(): Promise<void>
  reload(): void
  useTemporaryWorkspace(): void
  dispose(): void
  updateProfile?(name: string): Promise<void>
  updatePreferences?(value: UserPreferences): Promise<void>
}
export interface StoragePort {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}
interface Options {
  storage?: () => StoragePort
  lock?: (work: () => void) => Promise<void>
  seed?: () => Workspace
}

const browserLock = async (work: () => void): Promise<void> => {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    await navigator.locks.request('oculyr.studio.workspace.save', work)
  } else work()
}

/** A cached external store keeps local commands and async save state out of React render callbacks. */
export class StudioStore {
  readonly owner = LOCAL_OWNER
  readonly kind = 'local' as const
  readonly #storage: () => StoragePort
  readonly #lock: (work: () => void) => Promise<void>
  readonly #seed: () => Workspace
  readonly #listeners = new Set<() => void>()
  #snapshot: StudioSnapshot = { workspace: emptyWorkspace(), status: 'ready', error: null, blocked: false }
  #persistedRaw: string | null = null
  #savedRevision = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  #inflight: Promise<void> | undefined
  #conflict = false
  #temporary = false
  #cleanupPending = false

  constructor(options: Options = {}) {
    this.#storage = options.storage ?? (() => window.localStorage)
    this.#lock = options.lock ?? browserLock
    this.#seed = options.seed ?? sampleWorkspace
    this.reload()
  }

  getSnapshot = (): StudioSnapshot => this.#snapshot
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  hasUnsavedChanges(): boolean {
    return this.#cleanupPending || this.#snapshot.workspace.revision !== this.#savedRevision
  }

  #publish(patch: Partial<StudioSnapshot>) {
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch })
    for (const listener of [...this.#listeners]) listener()
  }

  reload() {
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#conflict = false
    this.#temporary = false
    this.#cleanupPending = false
    try {
      const raw = this.#storage().getItem(WORKSPACE_KEY)
      if (raw !== null && raw.length > 10_000_000) throw new Error('Workspace too large')
      const stored: unknown = raw === null ? null : JSON.parse(raw)
      const workspace = raw === null ? this.#seed() : parseWorkspace(stored)
      const cleanup = stored !== null && typeof stored === 'object' && Object.hasOwn(stored, 'setlists')
      this.#cleanupPending = cleanup
      this.#persistedRaw = raw
      this.#savedRevision = workspace.revision
      this.#publish({
        workspace,
        status: cleanup ? 'dirty' : raw === null ? 'ready' : 'saved', error: null, blocked: false,
      })
      if (cleanup) this.#schedule()
    } catch {
      this.#publish({
        workspace: emptyWorkspace(), status: 'error', blocked: true,
        error: 'The saved workspace could not be read. It has not been overwritten. Reload or explicitly use a temporary workspace.',
      })
    }
  }

  useTemporaryWorkspace() {
    this.#temporary = true
    this.#cleanupPending = false
    this.#savedRevision = 0
    this.#publish({ workspace: emptyWorkspace(), status: 'temporary', blocked: false,
      error: 'Temporary workspace: changes are not saved. Export a backup before leaving.' })
  }

  mutate(change: (workspace: Workspace) => Workspace): boolean {
    if (this.#snapshot.blocked) return false
    try {
      const current = this.#snapshot.workspace
      const workspace = parseWorkspace({ ...change(current), revision: current.revision + 1 })
      this.#publish({
        workspace,
        status: this.#temporary ? 'temporary' : this.#conflict ? 'error' : 'dirty',
        error: this.#temporary || this.#conflict ? this.#snapshot.error : null,
      })
      this.#schedule()
      return true
    } catch (error) {
      this.#publish({ status: 'error', error: error instanceof Error ? error.message : 'Invalid workspace change.' })
      return false
    }
  }

  #schedule() {
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    if (this.#temporary || this.#conflict || this.#snapshot.blocked) return
    this.#timer = setTimeout(() => { this.#timer = undefined; void this.flush() }, 350)
  }

  async flush(): Promise<void> {
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    if (this.#inflight) return this.#inflight
    if (this.#temporary || this.#conflict || this.#snapshot.blocked || !this.hasUnsavedChanges()) return
    this.#publish({ status: 'saving', error: null })
    this.#inflight = this.#lock(() => {
      if (this.#snapshot.blocked || this.#temporary || this.#conflict) return
      const port = this.#storage()
      if (port.getItem(WORKSPACE_KEY) !== this.#persistedRaw) {
        this.#conflict = true
        throw new Error('Another tab changed this workspace. Export your edits or reload; no older data was written.')
      }
      // Read the latest revision inside the lock, not the revision that scheduled this save.
      const workspace = this.#snapshot.workspace
      const raw = JSON.stringify(workspace)
      port.setItem(WORKSPACE_KEY, raw)
      this.#cleanupPending = false
      this.#persistedRaw = raw
      this.#savedRevision = workspace.revision
      this.#publish({ status: 'saved', error: null })
    }).catch(error => {
      this.#publish({ status: 'error',
        error: error instanceof Error ? error.message : 'Local save failed. Your edits remain in memory.' })
    }).finally(() => {
      this.#inflight = undefined
      if (this.hasUnsavedChanges() && this.#snapshot.status !== 'error') this.#schedule()
    })
    return this.#inflight
  }

  receiveStorageChange() {
    if (this.#temporary) return
    if (this.hasUnsavedChanges() || this.#inflight) {
      this.#conflict = true
      this.#publish({ status: 'error',
        error: 'Another tab changed this workspace. Export your edits or reload; automatic saving is paused.' })
    } else this.reload()
  }

  dispose() {
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#listeners.clear()
  }
}
