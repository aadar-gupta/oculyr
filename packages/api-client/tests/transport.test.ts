import { describe, expect, it, vi } from 'vitest'
import { RepositoryError, supabaseTransport, transportError } from '../src/transport.js'
import type { DataQuery, DataResult, SupabaseDataClient } from '../src/transport.js'

function client(result: DataResult) {
  const methods = { eq: vi.fn((): DataQuery => query), order: vi.fn((): DataQuery => query), range: vi.fn((): DataQuery => query),
    abortSignal: vi.fn((): DataQuery => query), select: vi.fn((): DataQuery => query) }
  const query: DataQuery = Object.assign(Promise.resolve(result), methods)
  const table = { select: methods.select, insert: vi.fn(() => query), update: vi.fn(() => query), delete: vi.fn(() => query) }
  return { client: { from: vi.fn(() => table), rpc: vi.fn(() => query) } satisfies SupabaseDataClient, table, methods }
}
describe('validated Supabase transport protocol', () => {
  it.each([[{ code: '40001' },409,'conflict'], [{ code: 'PGRST301' },401,'auth'], [{ code: 'x' },401,'auth'],
    [{ code: '' },0,'network'], [{ code: 'x' },500,'network'], [{ code: '42501' },403,'backend']] as const)(
    'classifies errors without exposing server error text', (error,status,kind) => {
      expect(() => transportError(error,status)).toThrow(RepositoryError)
      try { transportError(error,status) } catch (error) { expect(error).toMatchObject({ kind }) }
    })
  it('filters and orders inclusive pages and passes cancellation', async () => {
    const fixture = client({ data: [], error: null, status: 200 })
    const transport = supabaseTransport(fixture.client); const signal = new AbortController().signal
    await transport.rows('scripts', { owner_id: 'owner' }, 500, 500, signal)
    expect(fixture.methods.range).toHaveBeenCalledWith(500,999)
    expect(fixture.methods.eq).toHaveBeenCalledWith('owner_id','owner')
    expect(fixture.methods.abortSignal).toHaveBeenCalledWith(signal)
    await transport.rows('user_preferences', {}, 0, 500, signal)
    expect(fixture.methods.order).toHaveBeenLastCalledWith('owner_id')
    await transport.rpc('save_script', { p_id: 'id' }, signal)
    for (const action of ['insert','update','delete'] as const) await transport.write('folders', action, { id: 'id' }, { name: 'name' }, signal)
    expect(fixture.table.insert).toHaveBeenCalled()
    expect(fixture.table.update).toHaveBeenCalled()
    expect(fixture.table.delete).toHaveBeenCalled()
  })
  it('rejects malformed collections and writes instead of accepting null results', async () => {
    const transport = supabaseTransport(client({ data: null, error: null, status: 200 }).client)
    await expect(transport.rows('scripts', {}, 0, 500, new AbortController().signal)).rejects.toThrow('collection')
    await expect(transport.write('folders','insert',{}, {}, new AbortController().signal)).rejects.toThrow('write')
  })
})
