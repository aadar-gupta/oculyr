import { createClient } from '@supabase/supabase-js'
import { createConnectHandler } from './handler.ts'
import { HttpError } from './core.ts'

export async function runtime(account: boolean) {
  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const hashKey = Deno.env.get('CONNECT_HASH_KEY')
  const configured = Deno.env.get('CONNECT_ALLOWED_ORIGINS')
  if (!url || !service || !hashKey || !/^[a-f0-9]{64}$/.test(hashKey) || !configured) {
    throw new Error('Connect server configuration unavailable')
  }
  const origins = new Set(configured.split(',').map(origin => {
    const parsed = new URL(origin)
    if (parsed.origin !== origin || parsed.username || parsed.password ||
      (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)))) {
      throw new Error('Invalid Connect origin configuration')
    }
    return origin
  }))
  const key = await crypto.subtle.importKey('raw',
    Uint8Array.from(hashKey.match(/../g)!, pair => Number.parseInt(pair, 16)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const client = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10_000), redirect: 'error' }) } })
  return createConnectHandler(account, {
    key, origins,
    async rpc(name, args) {
      const { data, error } = await client.rpc(name, args)
      if (error) {
        const status = ({ '28000': 401, '42501': 403, P0002: 404, '40001': 409,
          P0410: 410, P0429: 429, '22023': 400, '22P02': 400, '23514': 400, '23502': 400,
          '23505': 409, '54000': 413 } as Record<string, number>)[error.code] ?? 503
        throw new HttpError(status, status === 401 ? 'unauthorized' : status === 409 ? 'conflict'
          : status === 410 ? 'expired' : status === 429 ? 'rate_limited' : status === 400 ? 'invalid_request' : 'unavailable',
          status === 429 ? 60 : 0)
      }
      return data as unknown
    },
    async user(token) {
      const { data, error } = await client.auth.getUser(token)
      if (error || !data.user) throw new HttpError(error && error.status && error.status >= 500 ? 503 : 401, 'unauthorized')
      if (data.user.is_anonymous || !data.user.email_confirmed_at) throw new HttpError(403, 'verified_account_required')
      return data.user.id
    },
  })
}
