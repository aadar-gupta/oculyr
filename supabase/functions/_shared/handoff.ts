import { digest, hexDigest, hmac, HttpError, readJson, record, secret, uuid } from './core.ts'
import { normalizeHandoffCode, randomSessionCode } from './handoff-code.ts'
import type { ConnectDependencies } from './handler.ts'

export async function handoffRequest(account: boolean, request: Request, path: string, deps: ConnectDependencies) {
  if (new URL(request.url).search || request.method !== 'POST') throw new HttpError(400, 'invalid_request')
  const source = await hmac(deps.key, 'handoff:source:unverified')
  const global = await hmac(deps.key, 'handoff:global')
  async function budget(kind: string, subject: string) {
    const retry = await deps.rpc('handoff_budget', { p_kind: kind, p_subject: subject })
    if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) throw new HttpError(503, 'unavailable')
    if (retry) throw new HttpError(429, 'rate_limited', retry)
  }
  async function ingress(kind: string) {
    await budget(kind + '-global', global)
    await budget(kind + '-source', source)
  }
  const codeHash = (code: unknown) => hmac(deps.key, 'handoff:code:' + normalizeHandoffCode(code))
  if (account) {
    await ingress('account')
    const auth = request.headers.get('authorization') ?? ''
    if (!auth.startsWith('Bearer ') || auth.length > 8192) throw new HttpError(401, 'unauthorized')
    const owner = uuid(await deps.user(auth.slice(7)))
    await budget('account-owner', await hmac(deps.key, 'handoff:owner:' + owner))
    const args: Record<string, unknown> = { p_owner: owner }
    if (path === '/handoffs/lookup') {
      const data = record(await readJson(request), ['code'])
      args.p_action = 'lookup'; args.p_code = await codeHash(data.code)
    } else if (path === '/handoffs/attach') {
      const data = record(await readJson(request), ['id', 'code', 'scriptId', 'expectedVersion'])
      if (typeof data.expectedVersion !== 'number' || !Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0) {
        throw new HttpError(400, 'invalid_request')
      }
      args.p_action = 'attach'; args.p_id = uuid(data.id); args.p_code = await codeHash(data.code)
      args.p_script = uuid(data.scriptId); args.p_version = data.expectedVersion
    } else {
      const match = /^\/handoffs\/([^/]+)\/(cancel|status)$/.exec(path)
      if (!match) throw new HttpError(404, 'unavailable')
      record(await readJson(request), [])
      if (match[2] === 'status') return await deps.rpc('handoff_status', { p_owner: owner, p_id: uuid(match[1]) })
      args.p_action = 'cancel'; args.p_id = uuid(match[1])
    }
    return await deps.rpc('handoff_account', args)
  }
  if (path === '/handoffs') {
    await ingress('start')
    const data = record(await readJson(request), ['proofHash'])
    const proof = hexDigest(data.proofHash)
    const code = randomSessionCode()
    const ticket = record(await deps.rpc('handoff_create', { p_code: await codeHash(code), p_proof: proof }), ['id', 'expiresAt', 'pollAfterMs'])
    return { ...ticket, code }
  }
  const match = /^\/handoffs\/([^/]+)\/(poll|consume|cancel)$/.exec(path)
  if (!match) throw new HttpError(404, 'unavailable')
  await ingress('receive')
  const id = uuid(match[1])
  await budget('request', await hmac(deps.key, 'handoff:request:' + id))
  const data = record(await readJson(request), ['proof'])
  return await deps.rpc('handoff_receive', { p_id: id, p_proof: await digest(secret(data.proof)), p_action: match[2] })
}
