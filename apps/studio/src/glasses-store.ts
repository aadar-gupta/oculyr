import { ConnectError, timestamp, uuid } from '@oculyr/api-client'
import type { GlassesAccountClient } from '@oculyr/api-client'
import { normalizeSessionCode } from '@oculyr/shared-types'
import type { GlassesDevice, PairingCandidate } from '@oculyr/shared-types'

type Port = Pick<GlassesAccountClient, 'lookup' | 'approve' | 'request' | 'devices' | 'rename' | 'revoke' | 'close'>
export interface GlassesApproval {
  readonly requestId: string
  readonly device: GlassesDevice | null
}
export interface GlassesSnapshot {
  readonly candidate: PairingCandidate | null
  readonly approval: GlassesApproval | null
  readonly devices: readonly GlassesDevice[]
  readonly nextCursor: string | null
  readonly loaded: boolean
  readonly busy: 'lookup' | 'approve' | 'status' | 'devices' | 'rename' | 'revoke' | null
  readonly error: string | null
  readonly notice: string | null
  readonly cooldownUntil: number
}
const initial = (): GlassesSnapshot => Object.freeze({
  candidate: null, approval: null, devices: [], nextCursor: null, loaded: false,
  busy: null, error: null, notice: null, cooldownUntil: 0,
})
const errors = {
  auth: 'Your account could not be verified. Sign in again.',
  forbidden: 'This operation is not permitted for this account.',
  invalid: 'Enter the nine-character code shown by your intended glasses.',
  unavailable: 'The connection request is unavailable. Check the code or refresh connected glasses.',
  expired: 'The code expired. Start a fresh connection on the glasses.',
  conflict: 'The request changed. Check approval status before trying another connection.',
  rate: 'Too many connection requests. Wait before trying again.',
  network: 'The outcome could not be confirmed. Check approval status or refresh connected glasses; do not repeat approval.',
  protocol: 'The response could not be validated. Check approval status or refresh connected glasses.',
  cancelled: 'The request was interrupted. No approval or revocation was confirmed.',
}
interface Operation {
  readonly generation: number
  readonly view: number
  readonly controller: AbortController
  readonly kind: NonNullable<GlassesSnapshot['busy']>
}
/** Effect-owned, verified-owner bound. No network or browser storage in construction. */
export class GlassesStore {
  readonly #owner: string
  readonly #factory: () => Port
  readonly #unauthorized: () => void
  readonly #clock: () => number
  readonly #listeners = new Set<() => void>()
  readonly #attempted = new Set<string>()
  #state = initial()
  #client: Port | null = null
  #operation: Operation | null = null
  #generation = 0
  #view = 0
  #code: string | null = null
  #visible = true
  constructor(owner: string, factory: () => Port, unauthorized: () => void, clock = () => Date.now()) {
    this.#owner = uuid(owner); this.#factory = factory; this.#unauthorized = unauthorized; this.#clock = clock
  }
  getSnapshot = () => this.#state
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  start() {
    if (this.#client) return
    this.#client = this.#factory(); ++this.#generation
  }
  #publish(patch: Partial<GlassesSnapshot>) {
    if (!this.#client) return
    this.#state = Object.freeze({ ...this.#state, ...patch })
    this.#listeners.forEach(listener => listener())
  }
  #alive(operation: Operation) { return !!this.#client && operation.generation === this.#generation }
  #available() {
    return this.#client !== null && this.#operation === null && this.#visible &&
      Number.isFinite(this.#clock()) && this.#clock() >= this.#state.cooldownUntil
  }
  #owned(value: GlassesDevice) {
    if (value.ownerId !== this.#owner || uuid(value.id) !== value.id ||
      !['pending', 'connected', 'expired', 'revoked'].includes(value.state)) throw new ConnectError('protocol')
    return Object.freeze({ ...value })
  }
  #upsert(value: GlassesDevice) {
    const device = this.#owned(value)
    const devices = [...this.#state.devices.filter(item => item.id !== device.id), device].sort((a, b) => a.id.localeCompare(b.id))
    const approval = this.#state.approval
    this.#publish({ devices: Object.freeze(devices),
      ...(approval?.device?.id === device.id ? { approval: device.state === 'pending'
        ? Object.freeze({ ...approval, device }) : null } : {}) })
    return device
  }
  async #run(kind: Operation['kind'], work: (client: Port, operation: Operation) => Promise<void>) {
    if (!this.#available() || !this.#client) return false
    const operation: Operation = { generation: this.#generation, view: this.#view, kind, controller: new AbortController() }
    const client = this.#client
    this.#operation = operation
    this.#publish({ busy: kind, error: null, notice: null })
    try {
      if (operation.controller.signal.aborted || !this.#alive(operation)) return false
      await work(client, operation)
      return this.#alive(operation)
    } catch (error) {
      if (!this.#alive(operation)) return false
      const issue = error instanceof ConnectError ? error : new ConnectError('network')
      if (issue.kind === 'rate') {
        const delay = Number.isFinite(issue.retryAfterMs) ? Math.min(600_000, Math.max(1000, issue.retryAfterMs)) : 1000
        this.#publish({ cooldownUntil: Math.max(this.#state.cooldownUntil, this.#clock() + delay) })
      }
      if (operation.kind !== 'lookup' || operation.view === this.#view) this.#publish({ error: errors[issue.kind] })
      if (issue.kind === 'auth') this.#unauthorized()
      return false
    } finally {
      if (this.#operation === operation) {
        this.#operation = null; this.#publish({ busy: null })
      }
    }
  }
  lookup(displayedCode: string) {
    if (this.#state.approval) {
      this.#publish({ error: 'Resolve the current approval before connecting another pair.' })
      return Promise.resolve(false)
    }
    let code: string
    try { code = normalizeSessionCode(displayedCode) }
    catch { this.#publish({ error: errors.invalid }); return Promise.resolve(false) }
    if (!this.#available()) return Promise.resolve(false)
    this.#code = null; this.#publish({ candidate: null })
    return this.#run('lookup', async (client, operation) => {
      const candidate = await client.lookup(code, operation.controller.signal)
      if (!this.#alive(operation) || operation.view !== this.#view || operation.controller.signal.aborted || !this.#visible) return
      const checked = Object.freeze({ id: uuid(candidate.id), name: candidate.name, expiresAt: timestamp(candidate.expiresAt) })
      if (Date.parse(checked.expiresAt) <= this.#clock()) throw new ConnectError('expired')
      if (this.#attempted.has(checked.id)) throw new ConnectError('conflict')
      this.#code = code
      this.#publish({ candidate: checked })
    })
  }
  approve() {
    const candidate = this.#state.candidate; const code = this.#code
    if (!this.#available() || !candidate || !code || this.#state.approval) return Promise.resolve(false)
    if (Date.parse(candidate.expiresAt) <= this.#clock()) {
      this.clearReview(); this.#publish({ error: errors.expired }); return Promise.resolve(false)
    }
    if (this.#attempted.has(candidate.id) || this.#attempted.size >= 1000) {
      this.#publish({ error: 'Approval attempt limit reached. Do not repeat an uncertain approval.' }); return Promise.resolve(false)
    }
    this.#attempted.add(candidate.id); this.#code = null
    return this.#run('approve', async (client, operation) => {
      this.#publish({ candidate: null, approval: Object.freeze({ requestId: candidate.id, device: null }) })
      try {
        const value = await client.approve(candidate, code, operation.controller.signal)
        if (!this.#alive(operation)) return
        if (!['pending', 'connected'].includes(value.state)) throw new ConnectError('protocol')
        const device = this.#upsert(value)
        this.#publish({ approval: device.state === 'pending' ? Object.freeze({ requestId: candidate.id, device }) : null,
          notice: device.state === 'connected' ? 'Glasses connected to this account.' : 'Approved. Waiting for the glasses to complete connection.' })
      } catch (error) {
        if (this.#alive(operation) && error instanceof ConnectError &&
          ['invalid', 'auth', 'forbidden', 'unavailable', 'expired', 'conflict', 'rate'].includes(error.kind)) {
          this.#publish({ approval: null })
        }
        throw error
      }
    })
  }
  checkApproval() {
    const approval = this.#state.approval
    if (!approval) return Promise.resolve(false)
    return this.#run('status', async (client, operation) => {
      try {
        const value = await client.request(approval.requestId, operation.controller.signal)
        if (!this.#alive(operation)) return
        const device = this.#owned(value)
        if (approval.device && device.id !== approval.device.id) throw new ConnectError('protocol')
        this.#upsert(device)
        this.#publish({ approval: device.state === 'pending' ? Object.freeze({ ...approval, device }) : null,
          notice: device.state === 'connected' ? 'Glasses connected to this account.'
            : device.state === 'pending' ? 'Approved. Waiting for the glasses to complete connection.'
              : device.state === 'revoked' ? 'Glasses connection revoked.' : 'Connection window expired.' })
      } catch (error) {
        if (!this.#alive(operation)) return
        if (error instanceof ConnectError && error.kind === 'unavailable') {
          // An early 404 cannot exclude an approval still committing after a lost reply.
          this.#publish({ notice: 'Approval is not yet available. This does not prove rejection. Check again or refresh connected glasses; do not repeat approval.' })
          return
        }
        throw error
      }
    })
  }
  refresh(more = false) {
    if (more && (!this.#state.loaded || !this.#state.nextCursor)) return Promise.resolve(false)
    const cursor = more ? this.#state.nextCursor : null
    return this.#run('devices', async (client, operation) => {
      const result = await client.devices(cursor, operation.controller.signal)
      if (!this.#alive(operation)) return
      const rows = result.items.map(value => this.#owned(value))
      if (new Set(rows.map(value => value.id)).size !== rows.length) throw new ConnectError('protocol')
      const devices = more ? [...new Map([...this.#state.devices, ...rows].map(value => [value.id, value])).values()]
        .sort((a, b) => a.id.localeCompare(b.id)) : rows
      this.#publish({ devices: Object.freeze(devices), loaded: true, nextCursor: result.nextCursor })
      const pending = this.#state.approval?.device
      const known = pending ? rows.find(value => value.id === pending.id) : undefined
      if (known) this.#upsert(known)
    })
  }
  rename(id: string, name: string) {
    if (!name.trim() || name.length > 200) {
      this.#publish({ error: 'Enter a glasses name between 1 and 200 characters.' }); return Promise.resolve(false)
    }
    if (!this.#state.devices.some(value => value.id === id && value.state !== 'revoked')) return Promise.resolve(false)
    return this.#run('rename', async (client, operation) => {
      const value = await client.rename(id, name.trim(), operation.controller.signal)
      if (!this.#alive(operation)) return
      if (value.id !== id) throw new ConnectError('protocol')
      this.#upsert(value); this.#publish({ notice: 'Glasses name saved.' })
    })
  }
  revoke(id: string) {
    if (!this.#state.devices.some(value => value.id === id && value.state !== 'revoked')) return Promise.resolve(false)
    return this.#run('revoke', async (client, operation) => {
      const value = await client.revoke(id, operation.controller.signal)
      if (!this.#alive(operation)) return
      if (value.id !== id || value.state !== 'revoked') throw new ConnectError('protocol')
      this.#upsert(value); this.#publish({ notice: 'Glasses connection revoked. Already downloaded offline text cannot be recalled.' })
    })
  }
  clearReview() {
    ++this.#view; this.#code = null
    if (this.#operation?.kind === 'lookup') this.#operation.controller.abort()
    this.#publish({ candidate: null })
  }
  dismiss() { this.clearReview(); this.#publish({ error: null, notice: null }) }
  setVisible(visible: boolean) {
    this.#visible = visible
    if (!visible) this.clearReview()
  }
  expire() {
    if (this.#state.candidate && Date.parse(this.#state.candidate.expiresAt) <= this.#clock()) {
      this.clearReview(); this.#publish({ error: errors.expired })
    }
  }
  dispose() {
    ++this.#generation; ++this.#view; this.#code = null
    this.#operation?.controller.abort(); this.#operation = null
    this.#client?.close(); this.#client = null
    this.#attempted.clear(); this.#state = initial()
    this.#listeners.forEach(listener => listener())
  }
}
