import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { claimEnvelope, FIRST_ID, sampleScript, SPEECH_ID } from './receive-fixtures.js'

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const folderId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const deviceId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
export const syntheticOwner = owner
export function syntheticFolder(id: string, name: string, parentId: string | null = null) {
  return { id, name, parent_id: parentId, owner_id: owner,
    created_at: '2026-12-23T00:00:00Z', updated_at: '2026-12-23T00:00:00Z' }
}
export function syntheticLibrary(folder: ReturnType<typeof syntheticFolder> | null = null,
  parent: ReturnType<typeof syntheticFolder> | null = null,
  folders: ReturnType<typeof syntheticFolder>[] = [], texts: ReturnType<typeof claimEnvelope>['script'][] = []) {
  return { version: 1, ownerId: owner, folderId: folder?.id ?? null, folder, parent,
    folders: { items: folders, nextCursor: null as string | null },
    texts: { items: texts.map(text => Object.fromEntries(Object.entries(text).filter(([key]) =>
      ['id', 'owner_id', 'folder_id', 'title', 'text_type', 'default_mode', 'description',
        'favourite', 'version', 'updated_at'].includes(key)))), nextCursor: null as string | null } }
}
// This fixture has no backend row or authorizing credential anywhere.
const syntheticCredential = 'oculyr_glasses_v1_' + 'A'.repeat(43)
const states = new WeakMap<Page, { approved: boolean; connected: boolean; starts: number; paging: boolean }>()
export function approveSyntheticGlasses(page: Page) {
  const state = states.get(page)
  if (!state) throw new Error('Synthetic glasses fixture missing')
  state.approved = true
}
export function syntheticGlassesStarts(page: Page) { return states.get(page)?.starts ?? 0 }
export function enableSyntheticPagination(page: Page) { states.get(page)!.paging = true }
export async function installSyntheticGlasses(page: Page) {
  const state = { approved: false, connected: false, starts: 0, paging: false }; states.set(page, state)
  let expiresAt = ''
  const now = new Date().toISOString()
  const metadata = () => ({ id: deviceId, ownerId: owner, name: 'Synthetic glasses', createdAt: now,
    lastSeenAt: now, revokedAt: state.connected ? null : now, state: state.connected ? 'connected' : 'revoked' })
  await page.route('http://127.0.0.1:55321/functions/v1/connect/glasses/**', async route => {
    const headers = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4174',
      'Access-Control-Allow-Headers': 'apikey,authorization,content-type', 'Access-Control-Allow-Methods': 'POST,OPTIONS' }
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return }
    const path = new URL(route.request().url()).pathname
    const body = route.request().postDataJSON() as Record<string, unknown>
    let json: unknown
    if (path.endsWith('/pairings')) {
      state.starts++
      expiresAt = new Date(Date.now() + 600_000).toISOString()
      json = { id: randomUUID(), code: 'ABC234XYZ', expiresAt, pollAfterMs: 2000 }
    } else if (path.endsWith('/poll')) json = { status: state.approved ? 'approved' : 'pending', expiresAt, pollAfterMs: 2000 }
    else if (path.endsWith('/exchange')) { state.connected = true; json = { device: metadata(), credential: syntheticCredential } }
    else if (path.endsWith('/cancel')) json = { status: 'cancelled' }
    else if (path.endsWith('/device')) json = metadata()
    else if (path.endsWith('/disconnect')) { state.connected = false; json = metadata() }
    else if (path.endsWith('/library')) {
      const current = body.folderId ? syntheticFolder(String(body.folderId), 'Speeches') : null
      const id = body.folderId || body.textsCursor ? SPEECH_ID : FIRST_ID
      const bundle = claimEnvelope(sampleScript(id, { folderId: current?.id ?? null }), randomUUID())
      const folder = syntheticFolder(body.foldersCursor ? 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' : folderId,
        body.foldersCursor ? 'Talks' : 'Speeches')
      const result = syntheticLibrary(current, null, current ? [] : [folder], [bundle.script])
      result.folders.nextCursor = state.paging && !current && !body.foldersCursor ? folderId : null
      result.texts.nextCursor = state.paging && !current && !body.textsCursor ? FIRST_ID : null
      json = result
    } else {
      const id = path.split('/').at(-1)!
      const bundle = claimEnvelope(sampleScript(id), randomUUID())
      json = { script: bundle.script, cues: bundle.cues }
    }
    await route.fulfill({ headers, json })
  })
}
