export interface AuthSession { access_token: string; user: { id: string } }
export interface AuthPort {
  getSession(): Promise<{ data: { session: AuthSession | null }; error: unknown }>
  getUser(token: string): Promise<{ data: { user: { id: string; email?: string; email_confirmed_at?: string } | null }; error: unknown }>
  onAuthStateChange(callback: (event: string, session: AuthSession | null) => void): { data: { subscription: { unsubscribe(): void } } }
}

export interface AuthSnapshot {
  readonly user: { readonly id: string; readonly email: string } | null
  readonly checking: boolean
  readonly recovery: boolean
  readonly epoch: number
  readonly message: string | null
}

export class AuthController {
  readonly client: AuthPort
  readonly #listeners = new Set<() => void>()
  #snapshot: AuthSnapshot = Object.freeze({ user: null, checking: true, recovery: false, epoch: 0, message: null })
  #session: AuthSession | null = null
  #verifiedToken: string | null = null
  #sequence = 0
  #unsubscribe: (() => void) | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  constructor(client: AuthPort) { this.client = client }
  getSnapshot = () => this.#snapshot
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #publish(patch: Partial<AuthSnapshot>) {
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch })
    for (const listener of this.#listeners) listener()
  }
  invalidate(message: string | null = null) {
    ++this.#sequence; this.#session = null; this.#verifiedToken = null
    this.#publish({ user: null, checking: false, recovery: false, message, epoch: this.#snapshot.epoch + 1 })
  }
  #event(session: AuthSession | null, recovery: boolean) {
    const sequence = ++this.#sequence
    if (session && (!session.user || typeof session.access_token !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session.user.id))) {
      this.invalidate('The saved session is invalid. Sign in again.')
      return
    }
    const changed = session?.user.id !== this.#snapshot.user?.id
    const previouslyVerified = this.#snapshot.user?.id === session?.user.id && this.#snapshot.user !== null
    this.#session = session
    if (!session) { this.invalidate(); return }
    if (changed) {
      this.#verifiedToken = null
      this.#publish({ user: null, checking: true, recovery, message: null, epoch: this.#snapshot.epoch + 1 })
    }
    else if (recovery) this.#publish({ recovery: true })
    if (this.#timer) clearTimeout(this.#timer)
    // Never await an SDK method from inside onAuthStateChange's locked callback.
    this.#timer = setTimeout(() => {
      void this.client.getUser(session.access_token).then(({ data, error }) => {
        if (sequence !== this.#sequence) return
        const status = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : undefined
        if (error && previouslyVerified && (status === 0 || (status !== undefined && status >= 500))) {
          this.#publish({ checking: false, message: 'Session recheck is unavailable. Cloud changes remain pending until the connection recovers.' })
        } else if (error || !data.user || data.user.id !== session.user.id || !data.user.email_confirmed_at) {
          this.invalidate('Your session could not be verified. Sign in again.')
        } else {
          this.#verifiedToken = session.access_token
          this.#publish({ user: { id: data.user.id, email: data.user.email ?? '' }, checking: false, message: null })
        }
      }).catch(() => {
        if (sequence !== this.#sequence) return
        if (previouslyVerified) this.#publish({ checking: false, message: 'Session recheck is unavailable. Check your connection.' })
        else this.invalidate('Session verification failed. Check your connection and sign in again.')
      })
    }, 0)
  }
  start() {
    if (!this.#snapshot.user) this.#publish({ checking: true })
    const { data } = this.client.onAuthStateChange((event, session) => this.#event(session, event === 'PASSWORD_RECOVERY'))
    this.#unsubscribe = () => data.subscription.unsubscribe()
    const initialSequence = this.#sequence
    void this.client.getSession().then(({ data, error }) => {
      if (initialSequence !== this.#sequence) return
      if (error) this.invalidate('The saved session could not be loaded. Sign in again.')
      else this.#event(data.session, false)
    }).catch(() => { if (initialSequence === this.#sequence) this.invalidate('Session storage is unavailable. Sign in again.') })
  }
  recovery() { this.#publish({ recovery: true }) }
  finishRecovery() { this.#publish({ recovery: false }) }
  tokenFor(owner: string, epoch: number): Promise<string> {
    if (!this.#snapshot.user || this.#snapshot.user.id !== owner || this.#snapshot.epoch !== epoch
      || this.#session?.user.id !== owner || !this.#verifiedToken) return Promise.reject(new DOMException('Account changed', 'AbortError'))
    return Promise.resolve(this.#verifiedToken)
  }
  stop() {
    this.#unsubscribe?.()
    if (this.#timer) clearTimeout(this.#timer)
    this.invalidate()
  }
}
