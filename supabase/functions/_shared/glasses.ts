import { digest, hexDigest, hmac, HttpError, randomSecret, readJson, record, secret, text, uuid } from './core.ts'
import { normalizeSessionCode, randomSessionCode } from './handoff-code.ts'
import type { ConnectDependencies } from './handler.ts'

function prefixed(value: unknown, prefix: string) {
  if (typeof value !== 'string' || !value.startsWith(prefix)) throw new HttpError(401, 'unauthorized')
  secret(value.slice(prefix.length))
  return value
}
export async function glassesRequest(account: boolean, request: Request, path: string, deps: ConnectDependencies) {
  if (request.method !== 'POST' || new URL(request.url).search) throw new HttpError(400, 'invalid_request')
  async function budget(kind: string, subject: string) {
    const retry = await deps.rpc('glasses_budget', { p_kind: kind, p_subject: subject })
    if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) throw new HttpError(503, 'unavailable')
    if (retry) throw new HttpError(429, 'rate_limited', retry)
  }
  async function ingress(kind: string) {
    await budget(kind + '-global', await hmac(deps.key, 'glasses:global'))
    await budget(kind + '-source', await hmac(deps.key, 'glasses:source:unverified'))
  }
  if (account) {
    if (path !== '/glasses/account') throw new HttpError(404, 'unavailable')
    await ingress('account')
    const bearer = request.headers.get('authorization') ?? ''
    if (!bearer.startsWith('Bearer ') || bearer.length > 8192) throw new HttpError(401, 'unauthorized')
    const owner = uuid(await deps.user(bearer.slice(7)))
    await budget('account-owner', await hmac(deps.key, 'glasses:owner:' + owner))
    const data = record(await readJson(request), ['action'], ['id', 'code', 'name', 'cursor'])
    const args: Record<string, unknown> = { p_owner: owner, p_action: data.action }
    switch (data.action) {
      case 'lookup': record(data, ['action', 'code']); break
      case 'approve': record(data, ['action', 'id', 'code']); break
      case 'request': case 'revoke': record(data, ['action', 'id']); break
      case 'rename': record(data, ['action', 'id', 'name']); args.p_name = text(data.name, 200); break
      case 'devices': record(data, ['action', 'cursor']); args.p_cursor = data.cursor === null ? null : uuid(data.cursor); break
      default: throw new HttpError(400, 'invalid_request')
    }
    if ('id' in data) args.p_id = uuid(data.id)
    if ('code' in data) args.p_code = await hmac(deps.key, 'glasses:code:' + normalizeSessionCode(data.code))
    return deps.rpc('glasses_account', args)
  }
  if (path === '/glasses/account') throw new HttpError(404, 'unavailable')
  if (path === '/glasses/pairings' || path.startsWith('/glasses/pairings/')) {
    if (request.headers.has('authorization')) throw new HttpError(400, 'invalid_request')
    if (path === '/glasses/pairings') {
      await ingress('start')
      const data = record(await readJson(request), ['proofHash', 'name'])
      const code = randomSessionCode()
      const ticket = await deps.rpc('glasses_pair', { p_action: 'start', p_name: text(data.name, 200),
        p_code: await hmac(deps.key, 'glasses:code:' + code), p_proof: hexDigest(data.proofHash) })
      return { ...record(ticket, ['id', 'expiresAt', 'pollAfterMs']), code }
    }
    const match = /^\/glasses\/pairings\/([^/]+)\/(poll|exchange|cancel)$/.exec(path)
    if (!match) throw new HttpError(404, 'unavailable')
    await ingress(match[2] === 'exchange' ? 'exchange' : 'poll')
    const id = uuid(match[1])
    await budget('pairing', await hmac(deps.key, 'glasses:pairing:' + id))
    const data = record(await readJson(request), ['proof'])
    const proof = await digest('glasses:proof:v1:' + prefixed(data.proof, 'oculyr_glasses_proof_v1_'))
    if (match[2] === 'exchange') {
      const credential = 'oculyr_glasses_v1_' + randomSecret()
      const device = await deps.rpc('glasses_pair', { p_action: 'exchange', p_id: id, p_proof: proof,
        p_credential: await digest('glasses:credential:v1:' + credential) })
      return { device, credential }
    }
    return deps.rpc('glasses_pair', { p_action: match[2], p_id: id, p_proof: proof })
  }
  await ingress('read')
  const bearer = request.headers.get('authorization') ?? ''
  if (!bearer.startsWith('Bearer ')) throw new HttpError(401, 'unauthorized')
  const hash = await digest('glasses:credential:v1:' + prefixed(bearer.slice(7), 'oculyr_glasses_v1_'))
  const subject = uuid(await deps.rpc('glasses_subject', { p_hash: hash }))
  await budget('device', await hmac(deps.key, 'glasses:device:' + subject))
  const data = await readJson(request)
  if (path === '/glasses/library') {
    const row = record(data, ['version', 'folderId', 'foldersCursor', 'textsCursor'])
    if (row.version !== 1) throw new HttpError(400, 'invalid_request')
    return deps.rpc('glasses_browse', { p_hash: hash,
      p_folder: row.folderId === null ? null : uuid(row.folderId),
      p_folders_cursor: row.foldersCursor === null ? null : uuid(row.foldersCursor),
      p_texts_cursor: row.textsCursor === null ? null : uuid(row.textsCursor) })
  }
  if (path === '/glasses/search') {
    const row = record(data, ['query', 'textType', 'folderId', 'unfoldered', 'cursor'])
    if (typeof row.query !== 'string' || !row.query.trim() || Array.from(row.query).length > 200 ||
      /[\uD800-\uDFFF]/u.test(row.query) || Array.from(row.query).some(character => {
        const point = character.codePointAt(0)!
        return point < 32 || point >= 127 && point <= 159
      }) ||
      row.textType !== null && row.textType !== 'song' && row.textType !== 'speech' ||
      typeof row.unfoldered !== 'boolean' || row.unfoldered && row.folderId !== null) {
      throw new HttpError(400, 'invalid_request')
    }
    return deps.rpc('glasses_search', { p_hash: hash, p_query: row.query, p_type: row.textType,
      p_folder: row.folderId === null ? null : uuid(row.folderId), p_unfoldered: row.unfoldered,
      p_cursor: row.cursor === null ? null : uuid(row.cursor) })
  }
  const args: Record<string, unknown> = { p_hash: hash }
  if (path === '/glasses/device' || path === '/glasses/disconnect') {
    record(data, []); args.p_action = path.endsWith('/device') ? 'me' : 'disconnect'
  } else if (path === '/glasses/folders') {
    const row = record(data, ['cursor']); args.p_action = 'folders'
    args.p_cursor = row.cursor === null ? null : uuid(row.cursor)
  } else if (path === '/glasses/texts') {
    const row = record(data, ['cursor', 'folderId']); args.p_action = 'texts'
    args.p_cursor = row.cursor === null ? null : uuid(row.cursor)
    args.p_folder = row.folderId === null ? null : uuid(row.folderId)
  } else {
    const match = /^\/glasses\/texts\/([^/]+)$/.exec(path)
    if (!match) throw new HttpError(404, 'unavailable')
    record(data, []); args.p_action = 'text'; args.p_id = uuid(match[1])
  }
  return deps.rpc('glasses_read', args)
}
