import { describe, expect, it, vi } from 'vitest'
import { ConnectError } from '@oculyr/api-client'
import type { GlassesDevice, PairingCandidate } from '@oculyr/shared-types'
import { GlassesStore } from '../src/glasses-store.js'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const owner = id(1)
function fixture() {
  let clock = Date.now()
  const candidate: PairingCandidate = { id: id(10), name: 'Glasses fixture', expiresAt: new Date(clock + 600_000).toISOString() }
  const device: GlassesDevice = { id: id(20), ownerId: owner, name: 'Glasses fixture', state: 'pending',
    createdAt: new Date(clock).toISOString(), lastSeenAt: null, revokedAt: null }
  const port = {
    lookup: vi.fn(async () => candidate),
    approve: vi.fn(async () => device),
    request: vi.fn(async () => ({ ...device, state: 'connected' as const })),
    devices: vi.fn(async () => ({ items: [device] as readonly GlassesDevice[], nextCursor: null as string | null })),
    rename: vi.fn(async (selected: string, name: string) => ({ ...device, id: selected, name })),
    revoke: vi.fn(async (selected: string) => ({ ...device, id: selected, state: 'revoked' as const, revokedAt: new Date(clock).toISOString() })),
    close: vi.fn(),
  }
  const factory = vi.fn(() => port); const unauthorized = vi.fn()
  const store = new GlassesStore(owner, factory, unauthorized, () => clock)
  return { store, port, factory, unauthorized, device, candidate, advance: (ms: number) => { clock += ms } }
}
function pending<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve: (value: T) => resolve(value), reject: (error: Error) => reject(error) }
}
describe('Studio account glasses controller', () => {
  it('performs no work automatically and requires review before explicit approval', async () => {
    const f = fixture()
    expect(f.factory).not.toHaveBeenCalled()
    await expect(f.store.lookup('ABC234XYZ')).resolves.toBe(false)
    f.store.start(); f.store.start()
    expect(f.factory).toHaveBeenCalledTimes(1)
    expect(f.port.lookup).not.toHaveBeenCalled()
    expect(await f.store.approve()).toBe(false)
    await f.store.lookup('abc 234 xyz')
    expect(f.store.getSnapshot().candidate).toEqual(f.candidate)
    expect(f.port.approve).not.toHaveBeenCalled()
    expect(JSON.stringify(f.store.getSnapshot())).not.toContain('ABC234XYZ')
    await f.store.approve()
    expect(f.store.getSnapshot().approval?.device?.state).toBe('pending')
    expect(f.store.getSnapshot().notice).toContain('Waiting')
    await f.store.checkApproval()
    expect(f.store.getSnapshot().approval).toBeNull()
    expect(f.store.getSnapshot().devices[0]?.state).toBe('connected')
    f.store.dispose()
  })
  it('preserves invalid code input and never dispatches invalid or hidden approval work', async () => {
    const f = fixture(); f.store.start()
    for (const code of ['', 'ABCDEFGH', 'ABC234XY0', 'ＡBC234XYZ', 'https://example.invalid/']) {
      expect(await f.store.lookup(code)).toBe(false)
    }
    expect(f.port.lookup).not.toHaveBeenCalled()
    await f.store.lookup('ABC234XYZ'); f.store.setVisible(false)
    expect(f.store.getSnapshot().candidate).toBeNull()
    expect(await f.store.approve()).toBe(false)
    expect(await f.store.lookup('ABC234XYZ')).toBe(false)
    f.store.setVisible(true)
    await f.store.lookup('ABC234XYZ')
    f.store.dismiss()
    expect(await f.store.approve()).toBe(false)
    f.store.dispose()
  })
  it('reserves a mutation before notifying subscribers and rejects duplicate activation', async () => {
    const f = fixture(); f.store.start(); await f.store.lookup('ABC234XYZ')
    const held = pending<GlassesDevice>(); f.port.approve.mockReturnValue(held.promise)
    const unsubscribe = f.store.subscribe(() => { if (f.store.getSnapshot().busy === 'approve') void f.store.approve() })
    const approving = f.store.approve()
    expect(await f.store.approve()).toBe(false)
    expect(f.port.approve).toHaveBeenCalledTimes(1)
    held.resolve(f.device); await approving; unsubscribe()
    expect(await f.store.lookup('ABC234XYZ')).toBe(false)
    expect(f.port.lookup).toHaveBeenCalledTimes(1)
    f.store.dispose()
  })
  it('ignores delayed lookup results after closing, hiding or disposal', async () => {
    for (const leave of ['close', 'hidden', 'dispose'] as const) {
      const f = fixture(); f.store.start()
      const held = pending<PairingCandidate>(); f.port.lookup.mockReturnValue(held.promise)
      const lookup = f.store.lookup('ABC234XYZ')
      if (leave === 'close') f.store.dismiss()
      else if (leave === 'hidden') f.store.setVisible(false)
      else { f.store.dispose(); f.store.start() }
      held.resolve(f.candidate); await lookup
      expect(f.store.getSnapshot().candidate).toBeNull()
      expect(f.port.approve).not.toHaveBeenCalled()
      f.store.dispose()
    }
  })
  it('retains dispatched approval reconciliation after closing presentation', async () => {
    const f = fixture(); f.store.start(); await f.store.lookup('ABC234XYZ')
    const held = pending<GlassesDevice>(); f.port.approve.mockReturnValue(held.promise)
    const approval = f.store.approve(); f.store.dismiss()
    held.resolve(f.device); await approval
    expect(f.store.getSnapshot().approval?.device?.id).toBe(f.device.id)
    await f.store.checkApproval()
    expect(f.store.getSnapshot().approval).toBeNull()
    expect(f.port.approve).toHaveBeenCalledTimes(1)
    f.store.dispose()
  })
  it('keeps an uncertain approval after an early unavailable read and never reapproves', async () => {
    const f = fixture(); f.store.start(); await f.store.lookup('ABC234XYZ')
    f.port.approve.mockRejectedValue(new ConnectError('network'))
    await f.store.approve()
    expect(f.store.getSnapshot().approval).toEqual({ requestId: f.candidate.id, device: null })
    expect(f.store.getSnapshot().error).toContain('could not be confirmed')
    f.port.request.mockRejectedValueOnce(new ConnectError('unavailable'))
    await f.store.checkApproval()
    expect(f.store.getSnapshot().approval).not.toBeNull()
    expect(f.store.getSnapshot().notice).toContain('does not prove rejection')
    expect(await f.store.lookup('ABC234XYZ')).toBe(false)
    expect(await f.store.approve()).toBe(false)
    await f.store.checkApproval()
    expect(f.store.getSnapshot().approval).toBeNull()
    await f.store.lookup('ABC234XYZ')
    expect(f.store.getSnapshot().candidate).toBeNull()
    expect(f.port.approve).toHaveBeenCalledTimes(1)
    f.store.dispose()
  })
  it('removes provisional approvals only on definite server rejection and retains attempt guards', async () => {
    for (const kind of ['invalid', 'auth', 'forbidden', 'unavailable', 'expired', 'conflict', 'rate'] as const) {
      const f = fixture(); f.store.start(); await f.store.lookup('ABC234XYZ')
      f.port.approve.mockRejectedValue(new ConnectError(kind))
      await f.store.approve()
      expect(f.store.getSnapshot().approval).toBeNull()
      if (kind === 'auth') expect(f.unauthorized).toHaveBeenCalledOnce()
      f.advance(600_001)
      await f.store.lookup('ABC234XYZ')
      expect(f.store.getSnapshot().candidate).toBeNull()
      expect(f.port.approve).toHaveBeenCalledOnce()
      f.store.dispose()
    }
  })
  it('rejects expired reviews and never infers approved-connection state from code expiry alone', async () => {
    const f = fixture(); f.store.start(); await f.store.lookup('ABC234XYZ'); f.advance(600_001)
    expect(await f.store.approve()).toBe(false)
    expect(f.port.approve).not.toHaveBeenCalled()
    const g = fixture(); g.store.start(); await g.store.lookup('ABC234XYZ'); g.store.expire()
    await g.store.approve(); g.advance(600_001); g.store.expire()
    expect(g.store.getSnapshot().approval).not.toBeNull()
    g.port.request.mockResolvedValue({ ...g.device, state: 'expired' } as never)
    await g.store.checkApproval()
    expect(g.store.getSnapshot().approval).toBeNull()
    f.store.dispose(); g.store.dispose()
  })
  it('clears account state on disposal and ignores stale auth errors or approvals after restart', async () => {
    for (const settle of ['resolve', 'reject'] as const) {
      const f = fixture(); f.store.start(); await f.store.lookup('ABC234XYZ')
      const held = pending<GlassesDevice>(); f.port.approve.mockReturnValue(held.promise)
      const approval = f.store.approve(); f.store.dispose(); f.store.start()
      if (settle === 'resolve') held.resolve(f.device)
      else held.reject(new ConnectError('auth'))
      await approval
      expect(f.store.getSnapshot().approval).toBeNull()
      expect(f.store.getSnapshot().devices).toEqual([])
      expect(f.unauthorized).not.toHaveBeenCalled()
      f.store.dispose()
    }
  })
  it('bounds cooldowns across navigation and does not automatically retry', async () => {
    const f = fixture(); f.store.start()
    f.port.lookup.mockRejectedValue(new ConnectError('rate', 2000))
    await f.store.lookup('ABC234XYZ'); f.store.dismiss()
    expect(await f.store.lookup('ABC234XYZ')).toBe(false)
    expect(f.port.lookup).toHaveBeenCalledOnce()
    f.advance(2001); f.port.lookup.mockResolvedValue(f.candidate)
    expect(await f.store.lookup('ABC234XYZ')).toBe(true)
    f.store.dispose()
  })
  it('paginates without duplicating a connection already inserted by approval', async () => {
    const f = fixture(); f.store.start()
    f.port.devices.mockResolvedValueOnce({ items: [{ ...f.device, id: id(2) }], nextCursor: id(2) })
    await f.store.refresh()
    await f.store.lookup('ABC234XYZ'); await f.store.approve()
    f.port.devices.mockResolvedValue({ items: [{ ...f.device, state: 'connected' }], nextCursor: null })
    await f.store.refresh(true)
    expect(f.port.devices).toHaveBeenLastCalledWith(id(2), expect.any(AbortSignal))
    expect(f.store.getSnapshot().devices.map(value => value.id)).toEqual([id(2), f.device.id])
    expect(f.store.getSnapshot().approval).toBeNull()
    expect(await f.store.refresh(true)).toBe(false)
    f.store.dispose()
  })
  it('rejects foreign metadata, mismatched reconciliation and malformed approval states', async () => {
    const f = fixture(); f.store.start()
    f.port.devices.mockResolvedValue({ items: [{ ...f.device, ownerId: id(99) }], nextCursor: null })
    await f.store.refresh(); expect(f.store.getSnapshot().devices).toEqual([])
    await f.store.lookup('ABC234XYZ'); f.port.approve.mockResolvedValue({ ...f.device, state: 'expired' })
    await f.store.approve(); expect(f.store.getSnapshot().approval?.device).toBeNull()
    f.port.request.mockResolvedValue({ ...f.device, ownerId: id(99) } as never)
    await f.store.checkApproval(); expect(f.store.getSnapshot().devices).toEqual([])
    f.store.dispose()
  })
  it('renames and revokes only acknowledged owned connections, preserving failures for refresh', async () => {
    const f = fixture(); f.store.start(); await f.store.refresh()
    expect(await f.store.rename(f.device.id, '')).toBe(false)
    expect(await f.store.rename(id(99), 'Name')).toBe(false)
    expect(await f.store.revoke(id(99))).toBe(false)
    f.port.rename.mockRejectedValueOnce(new ConnectError('network'))
    await f.store.rename(f.device.id, 'Uncertain')
    expect(f.store.getSnapshot().devices[0]?.name).toBe(f.device.name)
    expect(await f.store.rename(f.device.id, 'Renamed')).toBe(true)
    expect(f.store.getSnapshot().devices[0]?.name).toBe('Renamed')
    f.port.revoke.mockResolvedValueOnce({ ...f.device, state: 'pending' } as never)
    expect(await f.store.revoke(f.device.id)).toBe(false)
    expect(f.store.getSnapshot().devices[0]?.state).toBe('pending')
    expect(await f.store.revoke(f.device.id)).toBe(true)
    expect(f.store.getSnapshot().devices[0]?.state).toBe('revoked')
    expect(f.store.getSnapshot().notice).toContain('offline text cannot be recalled')
    expect(await f.store.rename(f.device.id, 'No')).toBe(false)
    f.store.dispose()
  })
})
