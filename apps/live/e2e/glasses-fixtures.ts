import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { claimEnvelope, FIRST_ID, sampleScript, SPEECH_ID } from './receive-fixtures.js'

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const folderId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const deviceId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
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
    else if (path.endsWith('/folders')) json = { items: [{ id: body.cursor ? 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' : folderId,
      owner_id: owner, name: body.cursor ? 'Talks' : 'Speeches', created_at: now, updated_at: now }],
      nextCursor: state.paging && !body.cursor ? folderId : null }
    else if (path.endsWith('/texts')) {
      const id = body.folderId || body.cursor ? SPEECH_ID : FIRST_ID
      const bundle = claimEnvelope(sampleScript(id, { folderId: body.folderId ? folderId : null }), randomUUID())
      json = { items: [bundle.script], nextCursor: state.paging && !body.folderId && !body.cursor ? FIRST_ID : null }
    } else {
      const id = path.split('/').at(-1)!
      const bundle = claimEnvelope(sampleScript(id), randomUUID())
      json = { script: bundle.script, cues: bundle.cues }
    }
    await route.fulfill({ headers, json })
  })
}
