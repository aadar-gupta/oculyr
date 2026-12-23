import { ConnectError, GlassesClient } from '@oculyr/api-client'
import type { GlassesConnection, GlassesPairing } from '@oculyr/api-client'
import type { GlassesFolder, GlassesDevice, GlassesTextSummary, PairingTicket, Script } from '@oculyr/shared-types'

export interface ConnectionStorage {
  read(): unknown
  write(value: unknown): void
  remove(): void
}
export function connectionStorageKey(projectUrl: string) {
  return 'oculyr.live.glasses.v1:' + new URL(projectUrl).origin
}
export function connectionStorage(projectUrl: string, storage: () => Storage): ConnectionStorage {
  const key = connectionStorageKey(projectUrl)
  return {
    read() {
      const value = storage().getItem(key)
      if (value === null) return null
      if (value.length > 1024) throw new Error('Invalid remembered connection')
      return JSON.parse(value) as unknown
    },
    write(value) { storage().setItem(key, JSON.stringify(value)) },
    remove() { storage().removeItem(key) },
  }
}
export interface LibrarySnapshot {
  readonly phase: 'disconnected' | 'restoring' | 'pairing' | 'exchanging' | 'connected' | 'error'
  readonly device: GlassesDevice | null
  readonly ticket: PairingTicket | null
  readonly folders: readonly GlassesFolder[]
  readonly texts: readonly GlassesTextSummary[]
  readonly folderId: string | null
  readonly foldersCursor: string | null
  readonly textsCursor: string | null
  readonly currentFolder: GlassesFolder | null
  readonly parentFolder: GlassesFolder | null
  readonly locationState: 'idle' | 'ready' | 'unavailable'
  readonly script: Script | null
  readonly busy: boolean
  readonly issue: string | null
  readonly storageIssue: string | null
  readonly cooldownUntil: number
}
const empty = (): LibrarySnapshot => Object.freeze({
  phase: 'disconnected', device: null, ticket: null, folders: [], texts: [], folderId: null,
  foldersCursor: null, textsCursor: null, currentFolder: null, parentFolder: null, locationState: 'idle',
  script: null, busy: false, issue: null, storageIssue: null, cooldownUntil: 0,
})
type LibraryLocation = Pick<LibrarySnapshot, 'folderId' | 'currentFolder' | 'parentFolder' | 'locationState'
  | 'folders' | 'texts' | 'foldersCursor' | 'textsCursor'>
/** All private library content lives only in this controller's current tab. */
export class LibraryStore {
  readonly #client: GlassesClient
  readonly #storage: ConnectionStorage
  readonly #prepare: () => Promise<void>
  readonly #listeners = new Set<() => void>()
  readonly #locations = new Map<string | null, LibraryLocation>()
  #snapshot = empty()
  #connection: GlassesConnection | null = null
  #pairing: GlassesPairing | null = null
  #operation: AbortController | null = null
  #polling: AbortController | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #generation = 0
  #started = false
  #visible = true
  #pairingActive = true
  #storageBlocked = false
  constructor(client: GlassesClient, storage: ConnectionStorage, prepare: () => Promise<void>) {
    this.#client = client; this.#storage = storage; this.#prepare = prepare
  }
  getSnapshot = () => this.#snapshot
  location(folderId: string | null): LibraryLocation | undefined { return this.#locations.get(folderId) }
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #publish(patch: Partial<LibrarySnapshot>) {
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch })
    this.#listeners.forEach(listener => listener())
  }
  dismissStorageNotice() { this.#publish({ storageIssue: null }) }
  #remove() {
    try { this.#storage.remove() }
    catch {
      this.#storageBlocked = true
      this.#publish({ storageIssue: 'This browser could not forget its connection. Clear this site’s data before closing.' })
    }
  }
  #stop() {
    ++this.#generation
    this.#locations.clear()
    this.#operation?.abort(); this.#operation = null
    this.#polling?.abort(); this.#polling = null
    clearTimeout(this.#timer); this.#timer = undefined
    this.#pairing?.close(); this.#pairing = null
  }
  #failure(error: unknown) {
    if (error instanceof ConnectError && ['auth', 'forbidden', 'protocol'].includes(error.kind)) {
      this.#locations.clear()
      this.#connection?.close(); this.#connection = null; this.#remove()
      this.#publish({ ...empty(), storageIssue: this.#snapshot.storageIssue,
        issue: 'The glasses connection is no longer available. Connect again.' })
    } else {
      const cooldown = error instanceof ConnectError && error.kind === 'rate' ? Date.now() + error.retryAfterMs : 0
      this.#publish({ busy: false, cooldownUntil: cooldown,
        issue: cooldown ? 'Too many requests. Wait before trying again.'
          : 'Unable to load your account. Check your connection and retry.' })
    }
  }
  start() {
    if (this.#started) return
    this.#started = true
    void this.restore()
  }
  async restore() {
    if (!this.#started || this.#snapshot.busy || this.#pairing || this.#storageBlocked) return
    let value: unknown
    try { value = this.#storage.read() }
    catch {
      this.#remove()
      this.#publish({ storageIssue: 'The remembered connection could not be read. Connect again; remembering may be unavailable.' })
      return
    }
    if (value === null) return
    let connection: GlassesConnection
    try { connection = this.#client.restore(value) }
    catch { this.#remove(); this.#publish({ issue: 'The remembered connection was invalid. Connect again.' }); return }
    this.#connection?.close(); this.#connection = connection
    this.#publish({ phase: 'restoring', busy: true, issue: null })
    const operation = new AbortController(); this.#operation = operation
    const generation = this.#generation
    try {
      const device = await connection.me(operation.signal)
      if (generation !== this.#generation || operation.signal.aborted) return
      this.#publish({ phase: 'connected', device, busy: false })
      await this.browse(null)
    } catch (error) {
      if (generation !== this.#generation) return
      this.#publish({ phase: 'error', busy: false }); this.#failure(error)
    }
  }
  async connect() {
    if (!this.#started || !this.#visible || this.#snapshot.busy || this.#connection || this.#pairing
      || Date.now() < this.#snapshot.cooldownUntil) return
    const generation = this.#generation
    const operation = new AbortController(); this.#operation = operation
    this.#publish({ phase: 'pairing', busy: true, issue: null })
    try {
      const pending = await this.#client.start('Oculyr Live', operation.signal)
      if (generation !== this.#generation || !this.#visible) { void pending.cancel().catch(() => {}); return }
      this.#pairing = pending
      this.#publish({ ticket: pending.ticket, busy: false })
      this.#schedule()
    } catch (error) {
      if (generation !== this.#generation) return
      this.#publish({ phase: 'disconnected', busy: false }); this.#failure(error)
    }
  }
  #schedule(delay = 2000) {
    clearTimeout(this.#timer); this.#timer = undefined
    if (!this.#started || !this.#visible || !this.#pairingActive || !this.#pairing) return
    this.#timer = setTimeout(() => { this.#timer = undefined; void this.#poll() }, delay)
  }
  async #poll() {
    if (this.#polling || !this.#pairing || !this.#visible || !this.#pairingActive) return
    const pending = this.#pairing; const generation = this.#generation
    const operation = new AbortController(); this.#polling = operation
    try {
      const status = await pending.poll(operation.signal)
      if (generation !== this.#generation || operation.signal.aborted) return
      if (status === 'pending') { this.#schedule(); return }
      this.#publish({ phase: 'exchanging', busy: true, ticket: null })
      const connection = await pending.exchange(operation.signal)
      if (generation !== this.#generation || operation.signal.aborted) { connection.close(); return }
      this.#connection = connection; pending.close(); this.#pairing = null
      const device = await connection.me(operation.signal)
      if (generation !== this.#generation) return
      let storageIssue = this.#snapshot.storageIssue
      try { connection.remember(value => this.#storage.write(value)); storageIssue = null }
      catch { storageIssue = 'Connected for this open app only. This browser could not remember the connection.' }
      this.#publish({ phase: 'connected', device, storageIssue, busy: false })
      await this.browse(null)
    } catch (error) {
      if (generation !== this.#generation) return
      if (operation.signal.aborted && this.#snapshot.phase === 'pairing') return
      if (error instanceof ConnectError && error.kind === 'rate' && this.#snapshot.phase === 'pairing') {
        this.#schedule(Math.max(2000, error.retryAfterMs)); return
      }
      pending.close(); this.#pairing = null
      this.#publish({ phase: this.#connection ? 'error' : 'disconnected', ticket: null, busy: false,
        issue: 'Connection was interrupted or expired. Start a fresh connection; it was not retried.' })
      if (this.#connection) this.#failure(error)
    } finally { if (this.#polling === operation) this.#polling = null }
  }
  setVisible(visible: boolean) {
    this.#visible = visible
    if (!visible) {
      clearTimeout(this.#timer)
      this.#polling?.abort()
      if (this.#snapshot.phase === 'exchanging' || (this.#snapshot.phase === 'pairing' && !this.#pairing)) {
        void this.cancelPairing()
      }
    } else this.#schedule()
  }
  setPairingActive(active: boolean) {
    this.#pairingActive = active
    if (!active) { clearTimeout(this.#timer); this.#polling?.abort() }
    else this.#schedule()
  }
  async cancelPairing() {
    const pending = this.#pairing
    this.#pairing = null
    this.#stop()
    this.#publish({ phase: 'disconnected', ticket: null, busy: false })
    await pending?.cancel().catch(() => {})
  }
  visit(folderId: string | null) {
    if (this.#snapshot.phase !== 'connected') return
    if (folderId === this.#snapshot.folderId && (this.#snapshot.busy || this.#snapshot.locationState !== 'idle')) return
    const cached = this.#locations.get(folderId)
    if (cached) {
      this.#operation?.abort(); this.#operation = null
      this.#publish({ ...cached, busy: false, issue: null, script: null })
    } else void this.browse(folderId)
  }
  async browse(folderId: string | null, more: 'folders' | 'texts' | null = null) {
    if (!this.#connection || this.#snapshot.phase !== 'connected'
      || Date.now() < this.#snapshot.cooldownUntil) return
    const previous = this.#snapshot
    const same = folderId === previous.folderId
    if (more && (!same || previous.busy || !(more === 'folders' ? previous.foldersCursor : previous.textsCursor))) return
    const generation = this.#generation; const connection = this.#connection
    this.#operation?.abort()
    const operation = new AbortController(); this.#operation = operation
    const known = previous.folders.find(folder => folder.id === folderId)
    const cached = this.#locations.get(folderId)
    this.#publish({ busy: true, issue: null, script: null,
      ...(same ? {} : cached ?? { folderId, currentFolder: known ?? null,
        parentFolder: known?.parentId === previous.currentFolder?.id ? previous.currentFolder : null,
        locationState: 'idle', folders: [], texts: [], foldersCursor: null, textsCursor: null }) })
    try {
      const page = await connection.library({ folderId,
        foldersCursor: more === 'folders' ? previous.foldersCursor : null,
        textsCursor: more === 'texts' ? previous.textsCursor : null }, operation.signal)
      if (generation !== this.#generation || operation.signal.aborted || this.#operation !== operation) return
      if (more && previous.currentFolder?.parentId !== page.folder?.parentId) throw new ConnectError('conflict')
      const seen = new Set<string>(folderId ? [folderId] : [])
      let ancestor = page.parent
      while (ancestor) {
        if (seen.has(ancestor.id)) throw new ConnectError('protocol')
        seen.add(ancestor.id)
        const next = ancestor.parentId === null ? undefined : this.#locations.get(ancestor.parentId)?.currentFolder
        ancestor = next ?? null
      }
      const mergedFolders = more === 'folders' ? [...previous.folders, ...page.folders.items]
        : more === 'texts' ? previous.folders : page.folders.items
      const mergedTexts = more === 'texts' ? [...previous.texts, ...page.texts.items]
        : more === 'folders' ? previous.texts : page.texts.items
      if (new Set(mergedFolders.map(row => row.id)).size !== mergedFolders.length ||
        new Set(mergedTexts.map(row => row.id)).size !== mergedTexts.length) throw new ConnectError('protocol')
      const location: LibraryLocation = Object.freeze({ folderId, currentFolder: page.folder, parentFolder: page.parent,
        locationState: 'ready', folders: Object.freeze(mergedFolders), texts: Object.freeze(mergedTexts),
        foldersCursor: more === 'texts' ? previous.foldersCursor : page.folders.nextCursor,
        textsCursor: more === 'folders' ? previous.textsCursor : page.texts.nextCursor })
      this.#locations.delete(folderId); this.#locations.set(folderId, location)
      if (this.#locations.size > 64) this.#locations.delete(this.#locations.keys().next().value!)
      this.#publish({ ...location, busy: false })
    } catch (error) {
      if (generation !== this.#generation || operation.signal.aborted || this.#operation !== operation) return
      if (error instanceof ConnectError && ['unavailable', 'conflict', 'invalid'].includes(error.kind)) {
        this.#locations.delete(folderId)
        this.#publish({ folders: [], texts: [], foldersCursor: null, textsCursor: null,
          busy: false, locationState: 'unavailable',
          issue: error.kind === 'conflict' ? 'This folder changed. Refresh to load its current contents.'
            : 'This folder is no longer available. Choose its parent or the library root.' })
      } else this.#failure(error)
    } finally { if (this.#operation === operation) this.#operation = null }
  }
  async open(id: string) {
    if (!this.#connection || this.#snapshot.phase !== 'connected' || this.#snapshot.busy
      || Date.now() < this.#snapshot.cooldownUntil) return false
    const generation = this.#generation; const operation = new AbortController(); this.#operation = operation
    this.#publish({ busy: true, issue: null, script: null })
    try {
      const script = await this.#connection.text(id, operation.signal)
      await this.#prepare()
      if (generation !== this.#generation || operation.signal.aborted || !this.#visible) {
        if (generation === this.#generation && this.#operation === operation) this.#publish({ busy: false })
        return false
      }
      this.#publish({ script, busy: false })
      return true
    } catch (error) {
      if (generation === this.#generation && !operation.signal.aborted && this.#operation === operation) this.#failure(error)
      return false
    }
  }
  clearScript() {
    if (this.#snapshot.script || this.#snapshot.busy) {
      this.#operation?.abort()
      this.#operation = null
      this.#publish({ script: null, busy: false })
    }
  }
  async disconnect() {
    const connection = this.#connection; this.#connection = null
    this.#stop(); this.#remove()
    const storageIssue = this.#snapshot.storageIssue
    this.#publish({ ...empty(), storageIssue })
    try { await connection?.disconnect() }
    catch { this.#publish({ issue: 'Forgotten here. Server revocation could not be confirmed; revoke these glasses from Studio when available.' }) }
  }
  storageChanged() {
    this.#stop(); this.#connection?.close(); this.#connection = null
    this.#publish(empty())
    void this.restore()
  }
  dispose() {
    this.#started = false; this.#stop(); this.#connection?.close(); this.#connection = null
    this.#publish(empty())
  }
}
