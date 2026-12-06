/** Only the SDK's namespaced account session/verifier is persisted; never workspace content. */
export class SessionStorage {
  readonly prefix: string
  readonly storage: () => Storage
  readonly #memory = new Map<string, string>()
  readonly #memoryOnly = new Set<string>()
  readonly #listeners = new Set<() => void>()
  #issue = false
  constructor(prefix: string, storage: () => Storage = () => window.localStorage) {
    this.prefix = prefix; this.storage = storage
  }
  getSnapshot = () => this.#issue
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #failed() { this.#issue = true; for (const listener of this.#listeners) listener() }
  getItem(key: string): string | null {
    if (!key.startsWith(this.prefix)) return null
    if (this.#memoryOnly.has(key)) return this.#memory.get(key) ?? null
    try {
      const value = this.storage().getItem(key)
      if (value !== null) this.#memory.set(key, value)
      else this.#memory.delete(key)
      return value
    } catch { this.#failed(); return this.#memory.get(key) ?? null }
  }
  setItem(key: string, value: string) {
    if (!key.startsWith(this.prefix)) return
    this.#memory.set(key, value)
    try { this.storage().setItem(key, value); this.#memoryOnly.delete(key) }
    catch { this.#memoryOnly.add(key); this.#failed() }
  }
  removeItem(key: string) {
    if (!key.startsWith(this.prefix)) return
    this.#memory.delete(key)
    this.#memoryOnly.delete(key)
    try { this.storage().removeItem(key) } catch { this.#failed() }
  }
  clear() {
    this.#memory.clear()
    this.#memoryOnly.clear()
    try {
      const storage = this.storage()
      for (const key of Object.keys(storage)) if (key.startsWith(this.prefix)) storage.removeItem(key)
    } catch { this.#failed() }
  }
}
