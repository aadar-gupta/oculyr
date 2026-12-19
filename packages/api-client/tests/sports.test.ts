import { describe, expect, it, vi } from 'vitest'
import type { SportsFocus } from '@oculyr/shared-types'
import { SportsPreferencesRepository } from '../src/sports.js'
import { RepositoryError } from '../src/transport.js'
import { id, MemoryTransport, owner } from './fixtures.js'

const team = { sport: 'cricket', provider: 'cricketdata', kind: 'team', id: 'a' } as const
const signal = () => new AbortController().signal
const prefs = (version = 0, focus: readonly SportsFocus[] = []) => ({ schemaVersion: 1, ownerId: owner, version, focus })
function fixture() {
  const transport = new MemoryTransport()
  transport.rpc.mockResolvedValue(prefs())
  const repo = new SportsPreferencesRepository(transport, owner)
  return { transport, repo }
}

describe('account sports preferences repository', () => {
  it('loads only through the narrow RPC and never writes defaults or supplies an owner', async () => {
    const { transport, repo } = fixture()
    const abort = signal()
    expect(await repo.load(abort)).toEqual(prefs())
    expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('get_sports_preferences', {}, abort)
    expect(transport.rows).not.toHaveBeenCalled()
    expect(transport.write).not.toHaveBeenCalled()
    expect(() => new SportsPreferencesRepository(transport, 'invalid')).toThrow()
  })
  it('saves only the captured focus and expected version; returns the actual acknowledgement', async () => {
    const { transport, repo } = fixture()
    transport.rpc.mockResolvedValue(prefs(3, [team]))
    const abort = signal()
    expect(await repo.save([team], 2, abort)).toEqual(prefs(3, [team]))
    expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('save_sports_preferences',
      { p_focus: [team], p_expected_version: 2 }, abort)
    expect(transport.write).not.toHaveBeenCalled()
  })
  it('clears selection explicitly without touching unrelated preferences', async () => {
    const { transport, repo } = fixture()
    transport.rpc.mockResolvedValue(prefs(2))
    expect((await repo.save([], 1, signal())).focus).toEqual([])
    expect(Object.keys(transport.rpc.mock.calls[0]![1])).toEqual(['p_expected_version', 'p_focus'])
  })
  it('captures mutable inputs before sending and does not mutate newer drafts', async () => {
    const { transport, repo } = fixture()
    let resolve!: (value: unknown) => void
    transport.rpc.mockImplementation(() => new Promise(done => { resolve = done }))
    const draft = [{ ...team, id: String(team.id) }]
    const pending = repo.save(draft, 0, signal())
    draft[0]!.id = 'newer'
    expect(transport.rpc.mock.calls[0]![1].p_focus).toEqual([team])
    resolve(prefs(1, [team]))
    expect((await pending).focus).toEqual([team])
    expect(draft[0]!.id).toBe('newer')
  })
  it('rejects malformed or foreign responses for both reads and writes', async () => {
    const { transport, repo } = fixture()
    for (const value of [null, [prefs()], { ...prefs(), ownerId: id(2) }, { ...prefs(), schemaVersion: 2 }]) {
      transport.rpc.mockResolvedValue(value)
      await expect(repo.load(signal())).rejects.toThrow()
      await expect(repo.save([], 0, signal())).rejects.toThrow()
    }
  })
  it('does not accept a wrong version or content as saved', async () => {
    const { transport, repo } = fixture()
    for (const value of [prefs(0, [team]), prefs(2, [team]), prefs(1), prefs(1, [{ ...team, id: 'other' }])]) {
      transport.rpc.mockResolvedValue(value)
      await expect(repo.save([team], 0, signal())).rejects.toMatchObject({ kind: 'backend' })
    }
  })
  it('rejects invalid writes before any request', async () => {
    const { transport, repo } = fixture()
    for (const version of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(repo.save([], version, signal())).rejects.toThrow()
    }
    await expect(repo.save([team, team], 0, signal())).rejects.toThrow()
    expect(transport.rpc).not.toHaveBeenCalled()
  })
  it('propagates conflicts, auth errors and uncertain network failures without replay or recovery reads', async () => {
    const { transport, repo } = fixture()
    for (const kind of ['conflict', 'auth', 'network', 'backend'] as const) {
      transport.rpc.mockClear()
      transport.rpc.mockRejectedValue(new RepositoryError(kind, 'Rejected'))
      await expect(repo.save([], 0, signal())).rejects.toMatchObject({ kind })
      expect(transport.rpc).toHaveBeenCalledTimes(1)
    }
  })
  it('blocks already-aborted calls and discards responses even if transport ignores cancellation', async () => {
    const { transport, repo } = fixture()
    const controller = new AbortController()
    controller.abort()
    await expect(repo.load(controller.signal)).rejects.toThrow()
    await expect(repo.save([], 0, controller.signal)).rejects.toThrow()
    expect(transport.rpc).not.toHaveBeenCalled()
    for (const save of [false, true]) {
      const next = new AbortController()
      transport.rpc.mockImplementation(async () => {
        next.abort()
        return prefs(save ? 1 : 0)
      })
      await expect(save ? repo.save([], 0, next.signal) : repo.load(next.signal)).rejects.toThrow()
    }
  })
  it('preserves account binding across simultaneous repositories and late responses', async () => {
    const { transport, repo } = fixture()
    const other = new SportsPreferencesRepository(transport, id(2))
    transport.rpc.mockImplementation(vi.fn(async () => prefs()))
    await expect(other.load(signal())).rejects.toMatchObject({ kind: 'auth' })
    expect(await repo.load(signal())).toEqual(prefs())
  })
})
