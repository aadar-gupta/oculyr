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
const pending = new WeakMap<Page, Map<string, Script>>()
export function sampleScript(id = FIRST_ID, patch: Partial<Script> = {}) {
  const index = SAMPLE_SCRIPTS.findIndex((script, index) => script.id === id || ids[index] === id)
  const source = SAMPLE_SCRIPTS[index]
  if (!source) throw new Error('Unknown synthetic text')
  return parseScript({ ...source, id: ids[index], ownerId: owner,
    cues: source.cues.map((cue, position) => ({ ...cue, id: `44444444-4444-4444-8444-${String(index * 10000 + position).padStart(12, '0')}` })),
    ...patch })
}
export function claimEnvelope(script: Script, requestId: string) {
  return {
    requestId,
    script: { ...scriptPatch(script), id: script.id, owner_id: script.ownerId,
      created_at: script.createdAt, updated_at: script.updatedAt, version: script.version },
    cues: cueRows(script.cues).map(cue => ({ ...cue, owner_id: script.ownerId, script_id: script.id })),
  }
}
/** This harness cannot issue authority: it serves synthetic data, never a real offer. */
export async function installSyntheticClaims(page: Page) {
  const queue = new Map<string, Script>(); pending.set(page, queue)
  await page.route('http://127.0.0.1:55321/functions/v1/connect/offers/*/claim', async route => {
    const headers = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4174',
      'Access-Control-Allow-Headers': 'apikey,content-type', 'Access-Control-Allow-Methods': 'POST,OPTIONS' }
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return }
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!
    const script = queue.get(id); queue.delete(id)
    if (!script) { await route.fulfill({ status: 404, headers, json: { error: 'unavailable' } }); return }
    if (route.request().headers()['authorization']) throw new Error('Synthetic receiver unexpectedly sent account authorization.')
    await route.fulfill({ status: 200, headers, json: claimEnvelope(script, id) })
  })
}
export async function receiveSample(page: Page, id = FIRST_ID, patch: Partial<Script> = {}) {
  const script = sampleScript(id, patch)
  const requestId = randomUUID()
  const queue = pending.get(page)
  if (!queue) throw new Error('Synthetic receive transport fixture missing.')
  queue.set(requestId, script)
  await page.goto('/')
  await page.getByRole('button', { name: 'Paste QR', exact: true }).click()
  // Valid syntax, but no corresponding database row or usable grant exists.
  const payload = `oculyr-text:1:${requestId}:oculyr_claim_v1_${'A'.repeat(43)}`
  await page.getByRole('textbox', { name: 'QR payload', exact: true }).fill(payload)
  await page.getByRole('textbox', { name: 'QR payload', exact: true }).press('Enter')
  await page.waitForURL(`/scripts/${script.id}`)
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', /^(BPM|Manual|Time)$/)
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toBeFocused()
  return script
}
