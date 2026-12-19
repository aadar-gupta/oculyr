import { describe, expect, it, vi } from 'vitest'
import { GlassesAccountClient, GlassesClient, GlassesConnection } from '../src/glasses.js'
import { document, id, lines, now, owner, row } from './fixtures.js'

const token = 'oculyr_glasses_v1_' + 'A'.repeat(43)
const device = { id: id(80), ownerId: owner, name: 'Synthetic glasses', createdAt: now,
  lastSeenAt: now, revokedAt: null, state: 'connected' }
const stored = { version: 1, credential: token, deviceId: device.id, ownerId: owner }
const ticket = { id: id(90), code: 'ABC234XYZ', expiresAt: new Date(Date.now() + 600_000).toISOString(), pollAfterMs: 2000 }
function fixture() {
  let handle: (path: string, body: Record<string, unknown>) => Response | Promise<Response> = (path, body) => {
    if (path.endsWith('/pairings')) return Response.json(ticket)
    if (path.endsWith('/poll')) return Response.json({ status: 'approved', expiresAt: ticket.expiresAt, pollAfterMs: 2000 })
    if (path.endsWith('/exchange')) return Response.json({ device, credential: token })
    if (path.endsWith('/cancel')) return Response.json({ status: 'cancelled' })
    if (path.endsWith('/device')) return Response.json(device)
    if (path.endsWith('/disconnect')) return Response.json({ ...device, state: 'revoked', revokedAt: now })
    if (path.endsWith('/folders')) return Response.json({ items: [{ id: id(11), owner_id: owner, name: 'Folder', created_at: now, updated_at: now }], nextCursor: null })
    if (path.endsWith('/texts')) return Response.json({ items: [row()], nextCursor: null })
    if (path.includes('/texts/')) return Response.json({ script: row(), cues: lines() })
    if (body.action === 'lookup') return Response.json({ id: ticket.id, name: device.name, expiresAt: ticket.expiresAt })
    if (body.action === 'devices') return Response.json({ items: [device], nextCursor: null })
    return Response.json(body.action === 'revoke' ? { ...device, state: 'revoked', revokedAt: now } : device)
  }
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) =>
    handle(new URL(String(url)).pathname, JSON.parse(String(init?.body))))
  const options = { projectUrl: 'https://project.example.invalid', publishableKey: 'sb_publishable_' + 'p'.repeat(20), fetch }
  const client = new GlassesClient(options)
  return { client, options, fetch, set: (next: typeof handle) => { handle = next } }
}
describe('read-only remembered glasses protocol', () => {
  it('pairs once, validates before library access and exposes secrets only through explicit remembering', async () => {
    const f = fixture(); const pending = await f.client.start()
    expect(pending.ticket).toEqual(ticket)
    expect(JSON.stringify(pending)).not.toContain('oculyr_glasses_proof_v1_')
    expect(await pending.poll()).toBe('approved')
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'rate' })
    const connection = await pending.exchange()
    await expect(pending.exchange()).rejects.toMatchObject({ kind: 'cancelled' })
    expect(JSON.stringify(connection)).toBe('{}')
    await expect(connection.texts(null)).rejects.toMatchObject({ kind: 'auth' })
    expect(await connection.me()).toEqual(device)
    let remembered: unknown
    connection.remember(value => { remembered = value })
    expect(remembered).toEqual(stored)
    expect((await connection.folders()).items[0]?.name).toBe('Folder')
    expect((await connection.texts(null)).items[0]?.folderId).toBeNull()
    expect(await connection.text(document().id)).toEqual(document())
    const restoration = f.client.restore(remembered)
    await expect(restoration.folders()).rejects.toMatchObject({ kind: 'auth' })
    await restoration.me(); await restoration.folders(id(1)); await restoration.texts(null, id(1))
    restoration.close()
    expect((await connection.disconnect()).state).toBe('revoked')
    await expect(connection.me()).rejects.toMatchObject({ kind: 'auth' })
    for (const [, init] of f.fetch.mock.calls) {
      expect(init?.cache).toBe('no-store'); expect(init?.credentials).toBe('omit')
      expect(init?.redirect).toBe('error')
    }
  })
  it('clears authority before uncertain exchange and never replays', async () => {
    const f = fixture(); const pending = await f.client.start()
    f.set(() => { throw new Error('Synthetic lost reply') })
    await expect(pending.exchange()).rejects.toMatchObject({ kind: 'network' })
    await expect(pending.exchange()).rejects.toMatchObject({ kind: 'cancelled' })
    expect(f.fetch.mock.calls.length).toBe(2)
    pending.close()
  })
  it('cancels the pending server request and locally disables all further operations', async () => {
    const f = fixture(); const pending = await f.client.start('Name')
    await pending.cancel()
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'cancelled' })
    await pending.cancel()
    expect(f.fetch.mock.calls.length).toBe(2)
  })
  it('rejects malformed storage, input and wrong-purpose credentials', async () => {
    const f = fixture()
    for (const value of [null, [], {}, { ...stored, version: 2 }, { ...stored, extra: true },
      { ...stored, credential: token.replace('glasses', 'device') }, { ...stored, deviceId: 'bad' },
      { ...stored, ownerId: 'bad' }, { ...stored, credential: token.slice(0, -1) + 'B' }]) {
      expect(() => f.client.restore(value)).toThrow()
    }
    await expect(f.client.start(' ')).rejects.toMatchObject({ kind: 'invalid' })
    const abort = new AbortController(); abort.abort()
    await expect(f.client.start('Name', abort.signal)).rejects.toMatchObject({ kind: 'cancelled' })
    expect(() => new GlassesConnection(f.options, 'bad', device)).toThrow()
  })
  it('rejects malformed tickets and polling evidence, including expired requests', async () => {
    for (const patch of [{ code: 'ABCDEFGH' }, { pollAfterMs: 1 }, { expiresAt: 'bad' }, { extra: true }]) {
      const f = fixture(); f.set(() => Response.json({ ...ticket, ...patch }))
      await expect(f.client.start()).rejects.toMatchObject({ kind: 'protocol' })
    }
    for (const patch of [{ status: 'ready' }, { pollAfterMs: 1 }, { expiresAt: now }, { extra: true }]) {
      const f = fixture(); const pending = await f.client.start()
      f.set(() => Response.json({ status: 'approved', expiresAt: ticket.expiresAt, pollAfterMs: 2000, ...patch }))
      await expect(pending.poll()).rejects.toMatchObject({ kind: 'protocol' }); pending.close()
    }
    const f = fixture(); f.set(() => Response.json({ ...ticket, expiresAt: now }))
    const expired = await f.client.start()
    await expect(expired.poll()).rejects.toMatchObject({ kind: 'expired' })
  })
  it('validates device identity, terminal consistency and response field boundaries', async () => {
    for (const patch of [{ state: 'pending' }, { state: 'invalid' }, { ownerId: id(2) },
      { id: id(2) }, { name: '' }, { revokedAt: now }, { extra: true }]) {
      const f = fixture(); const connection = f.client.restore(stored)
      f.set(() => Response.json({ ...device, ...patch }))
      await expect(connection.me()).rejects.toBeInstanceOf(Error); connection.close()
    }
    for (const value of [{ device: { ...device, state: 'pending' }, credential: token },
      { device, credential: 'bad' }, { device, credential: token, extra: 1 }]) {
      const f = fixture(); const pending = await f.client.start()
      f.set(() => Response.json(value))
      await expect(pending.exchange()).rejects.toMatchObject({ kind: 'protocol' }); pending.close()
    }
  })
  it('rejects mixed-owner/folder/ID text bundles and invalid pagination', async () => {
    const f = fixture(); const connection = f.client.restore(stored); await connection.me()
    for (const value of [{ items: [{ ...row(), owner_id: id(2) }], nextCursor: null },
      { items: [{ ...row(), folder_id: id(3) }], nextCursor: null }, { items: [row()], nextCursor: id(3) }]) {
      f.set(() => Response.json(value))
      await expect(connection.texts(null)).rejects.toMatchObject({ kind: 'protocol' })
    }
    for (const value of [{ script: { ...row(), id: id(2) }, cues: lines() },
      { script: row(), cues: 'bad' }, { script: row(), cues: lines(), extra: true }]) {
      f.set(() => Response.json(value))
      await expect(connection.text(document().id)).rejects.toMatchObject({ kind: 'protocol' })
    }
    await expect(connection.text('bad')).rejects.toMatchObject({ kind: 'invalid' })
    await expect(connection.folders('bad')).rejects.toMatchObject({ kind: 'invalid' })
    await expect(connection.texts('bad')).rejects.toMatchObject({ kind: 'invalid' }); connection.close()
  })
  it('forgets rejected credentials but retains authority after temporary failures', async () => {
    for (const status of [401, 403, 503]) {
      const f = fixture(); const connection = f.client.restore(stored)
      f.set(() => Response.json({}, { status }))
      await expect(connection.me()).rejects.toMatchObject({ kind: status === 401 ? 'auth' : status === 403 ? 'forbidden' : 'network' })
      f.set(() => Response.json(device))
      if (status === 503) expect(await connection.me()).toEqual(device)
      else await expect(connection.me()).rejects.toMatchObject({ kind: 'auth' })
      connection.close()
    }
  })
  it('account approval and device management remain owner/token bound', async () => {
    const f = fixture()
    const jwt = `e30.${btoa(JSON.stringify({ sub: owner, role: 'authenticated' }))}.signature`
    const account = new GlassesAccountClient(f.options, owner, () => jwt)
    const candidate = await account.lookup('abc 234 xyz')
    expect(candidate.id).toBe(ticket.id)
    expect((await account.approve(candidate, ticket.code)).id).toBe(device.id)
    expect((await account.request(ticket.id)).id).toBe(device.id)
    expect((await account.devices()).items[0]).toEqual(device)
    await account.devices(id(1)); await account.rename(device.id, 'Updated')
    expect((await account.revoke(device.id)).state).toBe('revoked')
    f.set(() => Response.json({ ...device, ownerId: id(2) }))
    await expect(account.request(ticket.id)).rejects.toMatchObject({ kind: 'protocol' })
    f.set(() => Response.json({ ...device, id: id(3) }))
    await expect(account.rename(device.id, 'Updated')).rejects.toMatchObject({ kind: 'protocol' })
    await expect(account.lookup('bad')).rejects.toMatchObject({ kind: 'invalid' })
    expect(() => account.rename(device.id, '')).toThrow()
    expect(() => account.revoke('bad')).toThrow()
    account.close()
    await expect(account.devices()).rejects.toMatchObject({ kind: 'cancelled' })
  })
})
