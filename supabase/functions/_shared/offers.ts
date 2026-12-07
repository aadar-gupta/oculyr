import { digest, hexDigest, hmac, HttpError, readJson, record, secret, text, uuid } from './core.ts'
import type { ConnectDependencies } from './handler.ts'

const prefix = 'oculyr_claim_v1_'
export async function offerRequest(account: boolean, request: Request, path: string, deps: ConnectDependencies) {
  if (request.method !== 'POST' || new URL(request.url).search) throw new HttpError(400, 'invalid_request')
  const source = await hmac(deps.key, 'offer:source:unverified')
  const global = await hmac(deps.key, 'offer:global')
  async function budget(kind: string, subject: string) {
    const retry = await deps.rpc('offer_budget', { p_kind: kind, p_subject: subject })
    if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) throw new HttpError(503, 'unavailable')
    if (retry) throw new HttpError(429, 'rate_limited', retry)
  }
  async function ingress(kind: string) {
    await budget(kind + '-global', global)
    await budget(kind + '-source', source)
  }
  if (account) {
    const issue = path === '/offers'
    await ingress(issue ? 'issue' : 'manage')
    const auth = request.headers.get('authorization') ?? ''
    if (!auth.startsWith('Bearer ') || auth.length > 8192) throw new HttpError(401, 'unauthorized')
    const owner = uuid(await deps.user(auth.slice(7)))
    await budget(issue ? 'issue-owner' : 'manage-owner', await hmac(deps.key, 'offer:owner:' + owner))
    if (issue) {
      const data = record(await readJson(request), ['id', 'scriptId', 'expectedVersion', 'claimHash'])
      if (typeof data.expectedVersion !== 'number' || !Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0) throw new HttpError(400, 'invalid_request')
      return await deps.rpc('offer_create', { p_owner: owner, p_id: uuid(data.id), p_script: uuid(data.scriptId),
        p_version: data.expectedVersion, p_claim_hash: hexDigest(data.claimHash) })
    }
    const match = /^\/offers\/([^/]+)\/(status|cancel)$/.exec(path)
    if (!match) throw new HttpError(404, 'unavailable')
    record(await readJson(request), [])
    return await deps.rpc('offer_account', { p_owner: owner, p_id: uuid(match[1]), p_action: match[2] })
  }
  const match = /^\/offers\/([^/]+)\/claim$/.exec(path)
  if (!match) throw new HttpError(404, 'unavailable')
  await ingress('claim')
  const id = uuid(match[1])
  await budget('claim-request', await hmac(deps.key, 'offer:request:' + id))
  const data = record(await readJson(request), ['capability'])
  const capability = text(data.capability, 128)
  if (!capability.startsWith(prefix)) throw new HttpError(400, 'invalid_request')
  secret(capability.slice(prefix.length))
  return await deps.rpc('offer_claim', { p_id: id, p_claim_hash: await digest('offer-claim:v1:' + capability) })
}
