import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { cueRows, scriptPatch } from '@oculyr/api-client'
import { parseScript } from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import { SAMPLE_SCRIPTS } from '../tests/sample-scripts.js'

export const FIRST_ID = '11111111-1111-4111-8111-111111111111'
export const SPEECH_ID = '22222222-2222-4222-8222-222222222222'
export const LONG_ID = '33333333-3333-4333-8333-333333333333'
const ids = [FIRST_ID, SPEECH_ID, LONG_ID]
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
interface Session { id: string; code: string; expiresAt: string; script: Script | null; ended: boolean }
const states = new WeakMap<Page, { queue: Script[]; sessions: Map<string, Session> }>()
export function sampleScript(id = FIRST_ID, patch: Partial<Script> = {}) {
  const index = SAMPLE_SCRIPTS.findIndex((script, index) => script.id === id || ids[index] === id)
  const source = SAMPLE_SCRIPTS[index]
  if (!source) throw new Error('Unknown synthetic text')
  return parseScript({ ...source, id: ids[index], ownerId: owner,
    cues: source.cues.map((cue, position) => ({ ...cue, id: `44444444-4444-4444-8444-${String(index * 10000 + position).padStart(12, '0')}` })),
    ...patch })
}
export function claimEnvelope(script: Script, requestId: string) {
  return { requestId,
    script: { ...scriptPatch(script), id: script.id, owner_id: script.ownerId,
      created_at: script.createdAt, updated_at: script.updatedAt, version: script.version },
    cues: cueRows(script.cues).map(cue => ({ ...cue, owner_id: script.ownerId, script_id: script.id })),
  }
}
/** No real server row/proof/grant exists. This fixture serves only synthetic text. */
export async function installSyntheticSessions(page: Page) {
  const state = { queue: [] as Script[], sessions: new Map<string, Session>() }
  states.set(page, state)
  await page.route('http://127.0.0.1:55321/functions/v1/connect/handoffs**', async route => {
    const headers = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4174',
      'Access-Control-Allow-Headers': 'apikey,content-type', 'Access-Control-Allow-Methods': 'POST,OPTIONS' }
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return }
    if (route.request().headers()['authorization']) throw new Error('Receiver unexpectedly sent account authorization.')
    const path = new URL(route.request().url()).pathname.split('/').slice(5)
    if (path.length === 0) {
      const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
      const session: Session = { id: randomUUID(), code: `ABC23422${alphabet[state.sessions.size % alphabet.length]}`,
        expiresAt: new Date(Date.now() + 600_000).toISOString(), script: state.queue.shift() ?? null, ended: false }
      state.sessions.set(session.id, session)
      await route.fulfill({ headers, json: { id: session.id, code: session.code, expiresAt: session.expiresAt, pollAfterMs: 2000 } })
      return
    }
    const session = state.sessions.get(path[0]!)
    if (!session || session.ended) { await route.fulfill({ status: 404, headers, json: { error: 'unavailable' } }); return }
    if (path[1] === 'poll') {
      await route.fulfill({ headers, json: { status: session.script ? 'ready' : 'waiting',
        expiresAt: session.expiresAt, pollAfterMs: 2000 } }); return
    }
    if (path[1] === 'consume' && session.script) {
      session.ended = true
      await route.fulfill({ headers, json: claimEnvelope(session.script, session.id) }); return
    }
    if (path[1] === 'cancel') {
      session.ended = true; session.script = null
      await route.fulfill({ headers, json: { status: 'cancelled' } }); return
    }
    await route.fulfill({ status: 409, headers, json: { error: 'conflict' } })
  })
}
export async function receiveSample(page: Page, id = FIRST_ID, patch: Partial<Script> = {}) {
  const script = sampleScript(id, patch)
  const state = states.get(page)
  if (!state) throw new Error('Synthetic receive transport fixture missing.')
  state.queue.push(script)
  await page.goto('/receive', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Start session', exact: true }).click()
  await page.waitForURL(`/scripts/${script.id}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', /^(BPM|Manual|Time)$/)
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toBeFocused()
  return script
}
