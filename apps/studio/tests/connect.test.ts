import { describe, expect, it, vi } from 'vitest'
import { ConnectError } from '@oculyr/api-client'
import type { ConnectedDevice, PairingCandidate } from '@oculyr/shared-types'
import { ConnectStore } from '../src/connect-store.js'

const device: ConnectedDevice = {
  id: '00000000-0000-4000-8000-000000000001', ownerId: '00000000-0000-4000-8000-000000000002',
  name: 'My display', createdAt: '2026-12-07T00:00:00Z', lastSeenAt: null, revokedAt: null, state: 'pending',
}
const candidate: PairingCandidate = { id: device.id, name: device.name, expiresAt: '2026-12-07T00:10:00Z' }
function fixture() {
  let time = Date.parse('2026-12-07T00:00:00Z')
  const client = {
    lookup: vi.fn(async () => candidate),
    approve: vi.fn(async () => device),
    devices: vi.fn(async () => ({ items: [device] as readonly ConnectedDevice[], nextCursor: null as string | null })),
    rename: vi.fn(async (_id: string, name: string) => ({ ...device, name })),
    revoke: vi.fn(async () => ({ ...device, state: 'revoked' as const, revokedAt: '2026-12-07T00:01:00Z' })),
    close: vi.fn(),
  }
  const unauthorized = vi.fn()
  return { client, unauthorized, store: new ConnectStore(client, unauthorized, () => time), advance: (ms: number) => { time += ms } }
}
function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
describe('account-bound Studio Connect management', () => {
  it('separates lookup from approval, names pending state and applies acknowledged mutations', async () => {
    const { store, client } = fixture()
    const listener = vi.fn(); const unsubscribe = store.subscribe(listener)
    await store.refresh()
    expect(store.getSnapshot().loaded).toBe(true)
    await store.lookup('ABCD-EF23')
    expect(client.approve).not.toHaveBeenCalled()
    expect(store.getSnapshot().candidate).toEqual(candidate)
    await store.approve()
    expect(store.getSnapshot().candidate).toBeNull()
    expect(store.getSnapshot().message).toContain('awaiting device exchange')
    expect(client.approve).toHaveBeenCalledWith(candidate, 'ABCD-EF23', expect.any(AbortSignal))
    await store.rename(device.id, '  Renamed  ')
    expect(store.getSnapshot().devices[0]!.name).toBe('Renamed')
    await store.revoke(device.id)
    expect(store.getSnapshot().devices[0]!.state).toBe('revoked')
    expect(store.getSnapshot().message).toContain('offline copies cannot be erased')
    expect(listener).toHaveBeenCalled(); unsubscribe()
  })
  it('blocks expired approval and invalid names without a mutation', async () => {
    const { store, client, advance } = fixture()
    await store.lookup('ABCDEF23')
    advance(600_000)
    expect(await store.approve()).toBe(false)
    expect(client.approve).not.toHaveBeenCalled()
    expect(store.getSnapshot().error).toContain('expired')
    expect(await store.approve()).toBe(false)
    for (const name of [' ', 'x'.repeat(201)]) expect(await store.rename(device.id, name)).toBe(false)
    expect(client.rename).not.toHaveBeenCalled()
  })
  it('discards a dismissed lookup response and rejects duplicate activation', async () => {
    const { store, client } = fixture()
    const lookup = deferred<PairingCandidate>()
    client.lookup.mockReturnValueOnce(lookup.promise)
    const pending = store.lookup('ABCDEF23')
    expect(await store.lookup('BCDEFG23')).toBe(false)
    expect(client.lookup).toHaveBeenCalledTimes(1)
    store.dismissReview()
    lookup.resolve(candidate); await pending
    expect(store.getSnapshot().candidate).toBeNull()
    const second = fixture()
    const validLookup = deferred<PairingCandidate>()
    second.client.lookup.mockReturnValueOnce(validLookup.promise)
    const valid = second.store.lookup('ABCDEF23')
    expect(await second.store.lookup('ABCDEF23')).toBe(false)
    validLookup.resolve(candidate); await valid
    expect(second.client.lookup).toHaveBeenCalledOnce()
    expect(second.store.getSnapshot().candidate).toEqual(candidate)
  })
  it('serializes reads and mutations so an older list cannot overwrite revocation', async () => {
    const { store, client } = fixture()
    const list = deferred<Awaited<ReturnType<typeof client.devices>>>()
    client.devices.mockReturnValueOnce(list.promise)
    const pending = store.refresh()
    expect(await store.revoke(device.id)).toBe(false)
    list.resolve({ items: [device], nextCursor: null }); await pending
    await store.revoke(device.id)
    expect(store.getSnapshot().devices[0]!.state).toBe('revoked')
    expect(client.revoke).toHaveBeenCalledTimes(1)
  })
  it('paginates, deduplicates, and explicitly refreshes the list', async () => {
    const { store, client } = fixture()
    expect(await store.refresh(true)).toBe(false)
    client.devices.mockResolvedValueOnce({ items: [device], nextCursor: device.id })
    await store.refresh()
    expect(store.getSnapshot().nextCursor).toBe(device.id)
    client.devices.mockResolvedValueOnce({ items: [device, { ...device, id: device.ownerId }], nextCursor: null })
    await store.refresh(true)
    expect(client.devices).toHaveBeenLastCalledWith(device.id, expect.any(AbortSignal))
    expect(store.getSnapshot().devices).toHaveLength(2)
    await store.refresh()
    expect(store.getSnapshot().devices).toHaveLength(1)
  })
  it('honors a shared cooldown for all operations and permits explicit retry after its deadline', async () => {
    const { store, client, advance } = fixture()
    client.devices.mockRejectedValueOnce(new ConnectError('rate', 7000))
    await store.refresh()
    expect(store.getSnapshot().error).toContain('Too many')
    expect(await store.lookup('ABCDEF23')).toBe(false)
    expect(await store.rename(device.id, 'Name')).toBe(false)
    expect(await store.revoke(device.id)).toBe(false)
    advance(6999); expect(await store.refresh()).toBe(false)
    advance(1); expect(await store.refresh()).toBe(true)
    expect(client.devices).toHaveBeenCalledTimes(2)
  })
  it('retains stale metadata after failed reads and never retries uncertain mutations automatically', async () => {
    const { store, client } = fixture()
    await store.refresh()
    client.devices.mockRejectedValueOnce(new Error('private diagnostic'))
    await store.refresh()
    expect(store.getSnapshot().stale).toBe(true)
    expect(store.getSnapshot().devices).toEqual([device])
    expect(store.getSnapshot().error).not.toContain('private diagnostic')
    client.rename.mockRejectedValueOnce(new ConnectError('network'))
    expect(await store.rename(device.id, 'Unknown')).toBe(false)
    expect(client.rename).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().devices[0]!.name).toBe(device.name)
    expect(store.getSnapshot().error).toContain('reconcile')
  })
  it('clears private state and ignores late lookup, list, mutation and error responses on disposal', async () => {
    for (const operation of ['lookup', 'devices', 'rename', 'revoke', 'approve', 'error'] as const) {
      const { store, client, unauthorized } = fixture()
      await store.refresh(); await store.lookup('ABCDEF23')
      const response = deferred<never>()
      let pending: Promise<boolean>
      if (operation === 'error') {
        client.devices.mockReturnValueOnce(response.promise.then(() => { throw new ConnectError('auth') }))
        pending = store.refresh()
      } else {
        client[operation].mockReturnValueOnce(response.promise)
        pending = operation === 'lookup' ? store.lookup('ABCDEF23') : operation === 'devices' ? store.refresh()
          : operation === 'rename' ? store.rename(device.id, 'New') : operation === 'revoke' ? store.revoke(device.id) : store.approve()
      }
      store.dispose()
      response.resolve((operation === 'devices' ? { items: [device], nextCursor: null }
        : operation === 'lookup' ? candidate : device) as never)
      await pending
      expect(store.getSnapshot().devices).toEqual([])
      expect(store.getSnapshot().candidate).toBeNull()
      expect(store.getSnapshot().error).toBeNull()
      expect(client.close).toHaveBeenCalledOnce()
      expect(unauthorized).not.toHaveBeenCalled()
      expect(await store.refresh()).toBe(false)
    }
  })
  it('handles fixed safe server errors and invalidates only active unauthorized sessions', async () => {
    const { store, client, unauthorized } = fixture()
    for (const kind of ['auth', 'forbidden', 'unavailable', 'expired', 'conflict', 'protocol', 'invalid', 'cancelled'] as const) {
      client.devices.mockRejectedValueOnce(new ConnectError(kind))
      expect(await store.refresh()).toBe(false)
      expect(store.getSnapshot().error).toBeTruthy()
    }
    expect(unauthorized).toHaveBeenCalledOnce()
  })
})
