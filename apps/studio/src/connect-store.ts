import { ConnectError } from '@oculyr/api-client'
import type { AccountConnectClient } from '@oculyr/api-client'
import type { ConnectedDevice, PairingCandidate } from '@oculyr/shared-types'

export type AccountConnectPort = Pick<AccountConnectClient, 'lookup' | 'approve' | 'devices' | 'rename' | 'revoke' | 'close'>
export interface ConnectSnapshot {
  readonly devices: readonly ConnectedDevice[]
  readonly candidate: PairingCandidate | null
  readonly loaded: boolean
  readonly stale: boolean
  readonly busy: boolean
  readonly error: string | null
  readonly message: string | null
  readonly nextCursor: string | null
  readonly cooldownUntil: number
}
const initial = (): ConnectSnapshot => Object.freeze({
  devices: [], candidate: null, loaded: false, stale: false, busy: false,
  error: null, message: null, nextCursor: null, cooldownUntil: 0,
})
const issues = {
  invalid: 'Enter a valid eight-character code or a nonblank device name of at most 200 characters.',
  unavailable: 'This code or device is unavailable. It may have expired or already been approved. Check the device and start a new pairing if needed.',
  forbidden: 'This operation is not permitted for this account.',
  conflict: 'This request has already completed or changed. Refresh devices before trying again.',
  expired: 'Pairing expired. Start a new pairing on the device.',
  protocol: 'Connect returned an invalid response. Refresh before making further changes.',
  network: 'Connect is unavailable. No success was confirmed. Refresh devices to reconcile any submitted change; do not assume it failed.',
  auth: 'Your account session could not be verified. Sign in again.',
  cancelled: 'The request was interrupted. Refresh devices to check whether a submitted change completed.',
  rate: 'Too many Connect requests. Wait for the cooldown before trying again.',
} as const

export class ConnectStore {
  #snapshot = initial()
  readonly #listeners = new Set<() => void>()
  readonly #lifetime = new AbortController()
  #disposed = false
  #review = 0
  #code = ''
  readonly client: AccountConnectPort
  readonly unauthorized: () => void
  readonly clock: () => number
  constructor(client: AccountConnectPort, unauthorized: () => void, clock = () => Date.now()) {
    this.client = client; this.unauthorized = unauthorized; this.clock = clock
  }
  getSnapshot = () => this.#snapshot
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #publish(patch: Partial<ConnectSnapshot>) {
    if (this.#disposed) return
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch })
    for (const listener of this.#listeners) listener()
  }
  async #run(action: () => Promise<Partial<ConnectSnapshot>>, read = false) {
    if (this.#disposed || this.#snapshot.busy || this.clock() < this.#snapshot.cooldownUntil) return false
    this.#publish({ busy: true, error: null, message: null })
    try {
      const patch = await action()
      if (this.#disposed) return false
      this.#publish({ ...patch, busy: false })
      return true
    } catch (error) {
      if (this.#disposed) return false
      const issue = error instanceof ConnectError ? error : new ConnectError('network')
      this.#publish({ busy: false, error: issues[issue.kind],
        ...(read ? { stale: this.#snapshot.loaded } : {}),
        ...(issue.kind === 'rate' ? { cooldownUntil: this.clock() + Math.max(1000, issue.retryAfterMs) } : {}) })
      if (issue.kind === 'auth') this.unauthorized()
      return false
    }
  }
  dismissReview() { ++this.#review; this.#code = ''; if (!this.#disposed) this.#publish({ candidate: null }) }
  lookup(code: string) {
    if (this.#disposed || this.#snapshot.busy || this.clock() < this.#snapshot.cooldownUntil) return Promise.resolve(false)
    this.dismissReview()
    const review = this.#review
    return this.#run(async () => {
      const candidate = await this.client.lookup(code, this.#lifetime.signal)
      if (this.#disposed || review !== this.#review) return {}
      this.#code = code
      return { candidate }
    })
  }
  approve() {
    const candidate = this.#snapshot.candidate
    if (!candidate || this.clock() >= Date.parse(candidate.expiresAt)) {
      this.dismissReview()
      this.#publish({ error: issues.expired })
      return Promise.resolve(false)
    }
    const code = this.#code
    return this.#run(async () => {
      const device = await this.client.approve(candidate, code, this.#lifetime.signal)
      this.dismissReview()
      return { devices: this.#upsert(device), message: 'Approved — awaiting device exchange. Refresh to check its status.' }
    })
  }
  refresh(more = false) {
    const cursor = more ? this.#snapshot.nextCursor : null
    if (more && cursor === null) return Promise.resolve(false)
    return this.#run(async () => {
      const page = await this.client.devices(cursor, this.#lifetime.signal)
      const items = new Map((more ? this.#snapshot.devices : []).map(device => [device.id, device]))
      for (const device of page.items) items.set(device.id, device)
      return { devices: [...items.values()].sort((a, b) => a.id.localeCompare(b.id)),
        loaded: true, stale: false, nextCursor: page.nextCursor }
    }, true)
  }
  #upsert(device: ConnectedDevice) {
    return [...this.#snapshot.devices.filter(item => item.id !== device.id), device].sort((a, b) => a.id.localeCompare(b.id))
  }
  rename(id: string, value: string) {
    const name = value.trim()
    if (!name || name.length > 200) {
      this.#publish({ error: issues.invalid })
      return Promise.resolve(false)
    }
    return this.#run(async () => ({ devices: this.#upsert(await this.client.rename(id, name, this.#lifetime.signal)), message: 'Device renamed.' }))
  }
  revoke(id: string) {
    return this.#run(async () => ({ devices: this.#upsert(await this.client.revoke(id, this.#lifetime.signal)), message: 'Device revoked. Future authorized requests are blocked; offline copies cannot be erased.' }))
  }
  dispose() {
    this.#disposed = true
    this.#lifetime.abort()
    this.client.close()
    this.#code = ''
    this.#snapshot = initial()
    for (const listener of this.#listeners) listener()
    this.#listeners.clear()
  }
}
