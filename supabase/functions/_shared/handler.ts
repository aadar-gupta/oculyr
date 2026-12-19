import {
  DEVICE_PREFIX, DOCUMENT_BYTES, HttpError, digest, hexDigest, hmac, normalizeCode,
  presetPatch, randomCode, randomSecret, readJson, record, secret, text, uuid,
} from './core.ts'
import { handoffRequest } from './handoff.ts'
import { offerRequest } from './offers.ts'
import { guestRequest } from './guest.ts'
import { glassesRequest } from './glasses.ts'

export interface ConnectDependencies {
  rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>
  user: (token: string) => Promise<string>
  key: CryptoKey
  origins: ReadonlySet<string>
}
export function createConnectHandler(account: boolean, deps: ConnectDependencies) {
  return async (request: Request): Promise<Response> => {
    const headers = new Headers({
      'Cache-Control': 'no-store', 'Vary': 'Origin', 'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
    })
    try {
      const origin = request.headers.get('origin')
      if (origin !== null) {
        if (!deps.origins.has(origin)) throw new HttpError(403, 'origin_denied')
        headers.set('Access-Control-Allow-Origin', origin)
        headers.set('Access-Control-Expose-Headers', 'Retry-After')
      }
      if (request.method === 'OPTIONS') {
        const wanted = (request.headers.get('access-control-request-headers') ?? '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean)
        if (wanted.some(name => !['authorization', 'apikey', 'content-type', 'x-client-info'].includes(name))) throw new HttpError(403, 'origin_denied')
        headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS')
        headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info')
        return new Response(null, { status: 204, headers })
      }
      const url = new URL(request.url)
      const functionName = account ? 'connect-account' : 'connect'
      const prefix = ['/functions/v1/' + functionName, '/' + functionName]
        .find(candidate => url.pathname === candidate || url.pathname.startsWith(candidate + '/'))
      if (!prefix) throw new HttpError(404, 'unavailable')
      const path = url.pathname.slice(prefix.length) || '/'
      if ([...url.searchParams.keys()].some(key => key !== 'cursor')) throw new HttpError(400, 'invalid_request')
      const cursor = url.searchParams.has('cursor') ? uuid(url.searchParams.get('cursor')) : null
      // No unverified X-Forwarded-For/real-IP header is an authority. Until a trusted
      // ingress is established, callers share this fail-closed source budget.
      const source = await hmac(deps.key, 'source:unverified')
      const global = await hmac(deps.key, 'global')
      const budget = async (kind: string, subject: string) => {
        const retry = await deps.rpc('connect_budget', { p_kind: kind, p_subject: subject })
        if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) throw new HttpError(503, 'unavailable')
        if (retry > 0) throw new HttpError(429, 'rate_limited', retry)
      }
      const ingress = async (kind: string) => {
        await budget(kind + '-global', global)
        await budget(kind + '-source', source)
      }
      const bearer = () => {
        const auth = request.headers.get('authorization') ?? ''
        if (!auth.startsWith('Bearer ') || auth.length > 8192) throw new HttpError(401, 'unauthorized')
        return auth.slice(7)
      }
      let result: unknown
      if (path.startsWith('/glasses/')) {
        result = await glassesRequest(account, request, path, deps)
      } else if (path.startsWith('/guest-handoffs/')) {
        if (account) throw new HttpError(404, 'unavailable')
        result = await guestRequest(request, path, deps)
      } else if (path === '/offers' || path.startsWith('/offers/')) {
        result = await offerRequest(account, request, path, deps)
      } else if (path === '/handoffs' || path.startsWith('/handoffs/')) {
        result = await handoffRequest(account, request, path, deps)
      } else if (account) {
        await ingress('account')
        const owner = uuid(await deps.user(bearer()))
        await budget('account-owner', await hmac(deps.key, 'owner:' + owner))
        const args: Record<string, unknown> = { p_owner: owner }
        if (path === '/devices' && request.method === 'GET') {
          args.p_action = 'devices'; args.p_cursor = cursor
        } else if (path === '/lookup' && request.method === 'POST') {
          const data = record(await readJson(request), ['code'])
          args.p_action = 'lookup'; args.p_code = await hmac(deps.key, 'code:' + normalizeCode(data.code))
        } else if (path === '/approve' && request.method === 'POST') {
          const data = record(await readJson(request), ['id', 'code'])
          args.p_action = 'approve'; args.p_id = uuid(data.id)
          args.p_code = await hmac(deps.key, 'code:' + normalizeCode(data.code))
        } else {
          const match = /^\/devices\/([^/]+)(\/revoke)?$/.exec(path)
          if (!match || (match[2] ? request.method !== 'POST' : request.method !== 'PATCH')) throw new HttpError(404, 'unavailable')
          args.p_id = uuid(match[1])
          const data = record(await readJson(request), match[2] ? [] : ['name'])
          args.p_action = match[2] ? 'revoke' : 'rename'
          if (!match[2]) args.p_name = text(data.name, 200)
        }
        result = await deps.rpc('connect_account', args)
      } else if (path === '/pairings' && request.method === 'POST') {
        await ingress('start')
        const data = record(await readJson(request), ['proofHash', 'name'])
        const proof = hexDigest(data.proofHash)
        const name = text(data.name, 200)
        const code = randomCode()
        const ticket = await deps.rpc('connect_create_pairing', { p_code: await hmac(deps.key, 'code:' + code), p_proof: proof, p_name: name })
        result = { ...record(ticket, ['id', 'expiresAt', 'pollAfterMs']), code }
      } else if (/^\/pairings\/[^/]+\/(poll|exchange)$/.test(path) && request.method === 'POST') {
        const exchange = path.endsWith('/exchange')
        await ingress(exchange ? 'exchange' : 'poll')
        const id = uuid(path.split('/')[2])
        await budget('pairing', await hmac(deps.key, 'pair:' + id))
        const data = record(await readJson(request), ['proof'])
        const proof = await digest(secret(data.proof))
        if (exchange) {
          const credential = DEVICE_PREFIX + randomSecret()
          const device = await deps.rpc('connect_exchange', { p_id: id, p_proof: proof, p_new_hash: await digest(credential) })
          result = { device, credential }
        } else result = await deps.rpc('connect_poll_pairing', { p_id: id, p_proof: proof })
      } else {
        await ingress('device')
        const credential = bearer()
        if (!credential.startsWith(DEVICE_PREFIX)) throw new HttpError(401, 'unauthorized')
        try { secret(credential.slice(DEVICE_PREFIX.length)) } catch { throw new HttpError(401, 'unauthorized') }
        const hash = await digest(credential)
        const deviceId = uuid(await deps.rpc('connect_subject', { p_hash: hash }))
        const deviceSubject = await hmac(deps.key, 'device:' + deviceId)
        await budget('device', deviceSubject)
        const args: Record<string, unknown> = { p_hash: hash }
        if (path === '/device' && request.method === 'GET') args.p_action = 'me'
        else if (path === '/scripts' && request.method === 'GET') {
          args.p_action = path.slice(1); args.p_cursor = cursor
        } else if (path === '/credentials/rotate' && request.method === 'POST') {
          record(await readJson(request), [])
          await budget('write-global', global); await budget('device-write', deviceSubject)
          const next = DEVICE_PREFIX + randomSecret()
          args.p_action = 'rotate'; args.p_new_hash = await digest(next)
          const device = await deps.rpc('connect_device_request', args)
          result = { device, credential: next }
        } else {
          const match = /^\/(scripts)\/([^/]+)(\/defaults)?$/.exec(path)
          if (!match) throw new HttpError(404, 'unavailable')
          args.p_id = uuid(match[2])
          if (match[3] && match[1] === 'scripts' && request.method === 'POST') {
            await budget('write-global', global); await budget('device-write', deviceSubject)
            const data = record(await readJson(request), ['expectedVersion', 'mode', 'preset'])
            if (typeof data.expectedVersion !== 'number' || !Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0) throw new HttpError(400, 'invalid_request')
            result = await deps.rpc('connect_save_defaults', {
              p_hash: hash, p_id: args.p_id, p_version: data.expectedVersion, p_mode: data.mode,
              p_patch: presetPatch(data.mode, data.preset),
            })
          } else if (!match[3] && request.method === 'GET') args.p_action = 'script'
          else throw new HttpError(404, 'unavailable')
        }
        if (result === undefined) result = await deps.rpc('connect_device_request', args)
      }
      if (result === undefined || result === null) throw new HttpError(503, 'unavailable')
      const body = JSON.stringify(result)
      if (new TextEncoder().encode(body).byteLength > DOCUMENT_BYTES) throw new HttpError(413, 'document_too_large')
      return new Response(body, { status: 200, headers })
    } catch (error) {
      const safe = error instanceof HttpError ? error : new HttpError(503, 'unavailable')
      if (safe.retryAfter) headers.set('Retry-After', String(safe.retryAfter))
      return new Response(JSON.stringify({ error: safe.code }), { status: safe.status, headers })
    }
  }
}
