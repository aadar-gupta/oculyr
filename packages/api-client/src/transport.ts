export interface DataResult { data: unknown; error: { code?: string } | null; status: number }
export interface DataQuery extends PromiseLike<DataResult> {
  eq(column: string, value: string): DataQuery
  order(column: string): DataQuery
  range(from: number, to: number): DataQuery
  abortSignal(signal: AbortSignal): DataQuery
  select(columns: string): DataQuery
}
export interface SupabaseDataClient {
  from(table: string): {
    select(columns: string): DataQuery
    insert(data: Record<string, unknown>): DataQuery
    update(data: Record<string, unknown>): DataQuery
    delete(): DataQuery
  }
  rpc(name: string, args: Record<string, unknown>): DataQuery
}

export class RepositoryError extends Error {
  constructor(readonly kind: 'auth' | 'conflict' | 'network' | 'backend', message: string) { super(message); this.name = 'RepositoryError' }
}
export interface UserTransport {
  rows(table: string, filters: Readonly<Record<string, string>>, offset: number, limit: number, signal: AbortSignal): Promise<unknown[]>
  rpc(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown>
  write(table: string, action: 'insert' | 'update' | 'delete', filters: Readonly<Record<string, string>>, data: Record<string, unknown>, signal: AbortSignal): Promise<unknown[]>
}
export function transportError(error: { code?: string; status?: number } | null, status: number) {
  if (!error) return
  if (error.code === '40001') throw new RepositoryError('conflict', 'This record changed elsewhere. Export your edits or reload before saving.')
  if (status === 401 || error.code === 'PGRST301') throw new RepositoryError('auth', 'Your session needs attention. Sign in again.')
  if (status === 0 || status >= 500 || error.code === '') throw new RepositoryError('network', 'Cloud request failed. Your pending edits remain in memory; retry when connected.')
  throw new RepositoryError('backend', 'Cloud operation was rejected. Check the account configuration and saved values.')
}
export function supabaseTransport(client: SupabaseDataClient): UserTransport {
  return {
    async rows(table, filters, offset, limit, signal) {
      let query = client.from(table).select('*')
      for (const [key, value] of Object.entries(filters)) query = query.eq(key, value)
      const result = await query.order(table === 'user_preferences' ? 'owner_id' : 'id').range(offset, offset + limit - 1).abortSignal(signal)
      transportError(result.error, result.status)
      if (!Array.isArray(result.data)) throw new RepositoryError('backend', 'Invalid cloud collection response.')
      return result.data as unknown[]
    },
    async rpc(name, args, signal) {
      const result = await client.rpc(name, args).abortSignal(signal)
      transportError(result.error, result.status)
      return result.data as unknown
    },
    async write(table, action, filters, data, signal) {
      const base = client.from(table)
      let query = action === 'insert' ? base.insert(data) : action === 'update' ? base.update(data) : base.delete()
      for (const [key, value] of Object.entries(filters)) query = query.eq(key, value)
      const result = await query.select('*').abortSignal(signal)
      transportError(result.error, result.status)
      if (!Array.isArray(result.data)) throw new RepositoryError('backend', 'Invalid cloud write response.')
      return result.data as unknown[]
    },
  }
}
