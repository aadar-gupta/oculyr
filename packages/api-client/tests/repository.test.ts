import { describe, expect, it } from 'vitest'
import { createDefaultDisplay } from '@oculyr/shared-types'
import { UserRepository } from '../src/repository.js'
import { RepositoryError } from '../src/transport.js'
import { readFolder } from '../src/mapping.js'
import { document, id, lines, MemoryTransport, now, owner, row } from './fixtures.js'

const signal = () => new AbortController().signal
describe('user repository', () => {
  it('reads legacy root folders and strictly validates new parent identities', () => {
    const row = { id: id(20), owner_id: owner, name: 'Folder', created_at: now, updated_at: now }
    expect(readFolder(row, owner).parentId).toBeNull()
    expect(readFolder({ ...row, parent_id: null }, owner).parentId).toBeNull()
    expect(readFolder({ ...row, parent_id: id(21) }, owner).parentId).toBe(id(21))
    for (const parent_id of ['', false, 23, {}, 'not-an-id']) {
      expect(() => readFolder({ ...row, parent_id }, owner)).toThrow()
    }
  })
  it('creates nested folders, preserves parents on rename and rejects folder moves', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    const folder = { id: id(20), ownerId: owner, parentId: id(21), name: 'Nested', createdAt: now, updatedAt: now }
    const saved = await repo.saveFolder(folder, undefined, signal())
    expect(saved.parentId).toBe(id(21))
    expect(transport.write.mock.calls[0]![3]).toMatchObject({ parent_id: id(21) })
    expect((await repo.saveFolder({ ...saved, name: 'Renamed' }, saved, signal())).parentId).toBe(id(21))
    expect(transport.write.mock.calls[1]![3]).toEqual({ name: 'Renamed' })
    await expect(repo.saveFolder({ ...saved, parentId: null }, saved, signal())).rejects.toThrow('parents')
    await expect(repo.saveFolder({ ...folder, parentId: folder.id }, undefined, signal())).rejects.toThrow('parents')
    expect(transport.write).toHaveBeenCalledTimes(2)
  })
  it('never acknowledges a folder saved under the wrong parent or identity', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    const folder = { id: id(20), ownerId: owner, parentId: id(21), name: 'Nested', createdAt: now, updatedAt: now }
    const row = { id: folder.id, owner_id: owner, parent_id: null, name: folder.name, created_at: now, updated_at: now }
    transport.write.mockResolvedValueOnce([row])
    await expect(repo.saveFolder(folder, undefined, signal())).rejects.toMatchObject({ kind: 'conflict' })
    transport.write.mockResolvedValueOnce([{ ...row, id: id(22), parent_id: id(21) }])
    await expect(repo.saveFolder(folder, undefined, signal())).rejects.toMatchObject({ kind: 'conflict' })
    transport.tables.folders = [row]
    transport.write.mockRejectedValueOnce(new RepositoryError('backend', 'Lost response'))
    await expect(repo.saveFolder(folder, undefined, signal())).rejects.toMatchObject({ kind: 'conflict' })
    transport.tables.folders![0]!.parent_id = id(21)
    transport.write.mockRejectedValueOnce(new RepositoryError('backend', 'Lost response'))
    expect((await repo.saveFolder(folder, undefined, signal())).parentId).toBe(id(21))
  })
  it('moves only the owned acknowledged folder and checks the returned identity, name and location', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    const folder = await repo.saveFolder({ id: id(20), ownerId: owner, name: 'Folder', createdAt: now, updatedAt: now }, undefined, signal())
    const saved = await repo.moveFolder(folder, id(21), signal())
    expect(saved.parentId).toBe(id(21))
    expect(transport.rpc.mock.calls[0]!.slice(0, 2)).toEqual(['move_folder', {
      p_id: folder.id, p_expected_updated_at: folder.updatedAt, p_parent_id: id(21),
    }])
    expect((await repo.moveFolder(saved, null, signal())).parentId).toBeNull()
    await expect(repo.moveFolder({ ...folder, ownerId: id(2) }, null, signal())).rejects.toThrow('owner')
    await expect(repo.moveFolder(folder, folder.id, signal())).rejects.toThrow('itself')
    for (const patch of [{ id: id(99) }, { name: 'Unrelated' }, { parent_id: id(22) }, { created_at: '2026-12-21T00:00:00Z' }]) {
      transport.rpc.mockResolvedValueOnce({ id: folder.id, owner_id: owner, name: folder.name,
        parent_id: id(21), created_at: now, updated_at: now, ...patch })
      await expect(repo.moveFolder(folder, id(21), signal())).rejects.toMatchObject({ kind: 'conflict' })
    }
    transport.rpc.mockResolvedValueOnce([{ id: folder.id, owner_id: owner, name: folder.name,
      parent_id: null, created_at: now, updated_at: now }])
    expect((await repo.moveFolder(folder, null, signal())).parentId).toBeNull()
  })
  it('loads only current account collections, without fetching removed setlist tables', async () => {
    const transport = new MemoryTransport()
    const loaded = await new UserRepository(transport, owner).load(signal())
    expect(loaded.scripts[0]).toEqual(document())
    expect(loaded).not.toHaveProperty('setlists')
    expect(loaded.profile.displayName).toBe('Writer')
    expect(transport.rows.mock.calls.every(([table]) =>
      ['scripts', 'script_lines', 'folders', 'profiles', 'user_preferences'].includes(table))).toBe(true)
  })
  it('paginates complete scripts beyond the API row cap', async () => {
    const transport = new MemoryTransport()
    transport.tables.script_lines = lines(document(1201))
    const loaded = await new UserRepository(transport, owner).load(signal())
    expect(loaded.scripts[0]!.cues).toHaveLength(1201)
    expect(transport.rows.mock.calls.some(([table,, offset]) => table === 'script_lines' && offset === 1000)).toBe(true)
  })
  it('retries a changing parent snapshot and stops after bounded conflicts', async () => {
    const transport = new MemoryTransport()
    let calls = 0
    const original = transport.rows.getMockImplementation()!
    transport.rows.mockImplementation(async (...args) => args[0] === 'scripts'
      ? [{ ...row(), version: calls++ === 0 ? 1 : 2 }] : original(...args))
    expect((await new UserRepository(transport, owner).load(signal())).scripts[0]!.version).toBe(2)
    transport.rows.mockImplementation(async (...args) => args[0] === 'scripts' ? [{ ...row(), version: calls++ }] : original(...args))
    await expect(new UserRepository(transport, owner).load(signal())).rejects.toMatchObject({ kind: 'conflict' })
  })
  it('does not silently truncate account collections or ignore cancellation', async () => {
    const transport = new MemoryTransport()
    const original = transport.rows.getMockImplementation()!
    transport.rows.mockImplementation(async (...args) => args[0] === 'folders' ? Array.from({ length: 500 }, () => ({})) : original(...args))
    await expect(new UserRepository(transport, owner).load(signal())).rejects.toThrow('limit')
    const controller = new AbortController(); controller.abort()
    await expect(new UserRepository(transport, owner).load(controller.signal)).rejects.toThrow()
  })
  it('rejects missing profiles and dangling or cross-owner cues', async () => {
    for (const target of ['profile', 'parent', 'owner']) {
      const transport = new MemoryTransport()
      if (target === 'profile') transport.tables.profiles = []
      else transport.tables.script_lines!.push({ ...lines()[0],
        ...(target === 'parent' ? { script_id: id(99) } : { owner_id: id(2) }) })
      if (target === 'owner') {
        const normal = transport.rows.getMockImplementation()!
        transport.rows.mockImplementation(async (...args) =>
          args[0] === 'script_lines' ? transport.tables.script_lines! : normal(...args))
      }
      await expect(new UserRepository(transport, owner).load(signal())).rejects.toThrow()
    }
  })
  it('saves using acknowledged versions and resolves a lost create or update response by identity/content', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    expect((await repo.saveScript(document(), 1, signal())).version).toBe(2)
    expect(transport.rpc.mock.calls[0]![1].p_expected_version).toBe(1)
    expect((await repo.saveScript(document(), null, signal())).version).toBe(2)
    expect((await repo.saveScript(document(), 1, signal())).version).toBe(2)
    await expect(repo.saveScript({ ...document(), title: 'Different' }, 1, signal())).rejects.toMatchObject({ kind: 'conflict' })
    await expect(repo.saveScript({ ...document(), ownerId: id(2) }, 2, signal())).rejects.toThrow('owner')
    transport.tables.scripts = []
    expect((await repo.saveScript({ ...document(), id: id(11) }, null, signal())).version).toBe(1)
  })
  it('handles array RPC results and rejects invalid/unknown responses', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    transport.rpc.mockResolvedValueOnce([row()])
    expect((await repo.saveScript(document(), 1, signal())).id).toBe(id(10))
    transport.rpc.mockResolvedValueOnce(null)
    await expect(repo.saveScript(document(), 1, signal())).rejects.toThrow()
    transport.rpc.mockRejectedValueOnce(new Error('Disconnected'))
    await expect(repo.saveScript(document(), 1, signal())).rejects.toThrow('Disconnected')
    transport.rpc.mockRejectedValueOnce(new RepositoryError('backend', 'Unavailable'))
    transport.tables.scripts = []
    await expect(repo.saveScript(document(), null, signal())).rejects.toThrow('Unavailable')
  })
  it('refuses an unstable response during lost-success recovery', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    let calls = 0
    const original = transport.rows.getMockImplementation()!
    transport.rows.mockImplementation(async (...args) => args[0] === 'scripts' ? [{ ...row(), version: calls++ }] : original(...args))
    transport.rpc.mockRejectedValueOnce(new RepositoryError('conflict', 'Stale'))
    await expect(repo.saveScript(document(), 0, signal())).rejects.toMatchObject({ kind: 'conflict' })
  })
  it('deletes by expected version and safely retries an already-committed deletion', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    await repo.deleteScript(id(10), 1, signal())
    await repo.deleteScript(id(10), 1, signal())
    transport.rpc.mockRejectedValueOnce(new RepositoryError('auth', 'Expired'))
    await expect(repo.deleteScript(id(10), 1, signal())).rejects.toMatchObject({ kind: 'auth' })
    transport.tables.scripts = [row()]
    transport.rpc.mockRejectedValueOnce(new RepositoryError('backend', 'Unavailable'))
    await expect(repo.deleteScript(id(10), 1, signal())).rejects.toThrow()
  })
  it('persists owner-scoped folders/profile/preferences and detects stale updates', async () => {
    const transport = new MemoryTransport(); const repo = new UserRepository(transport, owner)
    const folder = { id: id(20), ownerId: owner, name: 'A', createdAt: now, updatedAt: now }
    expect((await repo.saveFolder(folder, undefined, signal())).name).toBe('A')
    expect((await repo.saveFolder({ ...folder, name: 'B' }, folder, signal())).name).toBe('B')
    transport.write.mockRejectedValueOnce(new RepositoryError('backend','Duplicate'))
    expect((await repo.saveFolder({ ...folder, name: 'B' }, undefined, signal())).name).toBe('B')
    transport.write.mockResolvedValueOnce([])
    expect((await repo.saveFolder({ ...folder, name: 'B' }, folder, signal())).name).toBe('B')
    transport.write.mockRejectedValueOnce(new Error('Network'))
    await expect(repo.saveFolder(folder,undefined,signal())).rejects.toThrow('Network')
    await expect(repo.saveFolder({ ...folder, ownerId: id(2) }, undefined, signal())).rejects.toThrow()
    expect((await repo.profile('Changed', signal())).displayName).toBe('Changed')
    const prefs = { ownerId: owner, theme: 'light' as const, display: createDefaultDisplay() }
    expect((await repo.preferences(prefs, signal())).theme).toBe('light')
    await expect(repo.preferences({ ...prefs, ownerId: id(2) }, signal())).rejects.toThrow()
    await repo.deleteFolder(folder, signal())
    await repo.deleteFolder(folder, signal())
    transport.write.mockResolvedValue([])
    await expect(repo.saveFolder(folder, folder, signal())).rejects.toMatchObject({ kind: 'conflict' })
    await expect(repo.profile('Name', signal())).rejects.toThrow()
    await expect(repo.preferences(prefs, signal())).rejects.toThrow()
    transport.tables.folders = [{ id: id(20), owner_id: owner, name: 'New', created_at: now, updated_at: now }]
    await expect(repo.deleteFolder(folder, signal())).rejects.toThrow()
  })
})
