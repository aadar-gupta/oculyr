import { execFile } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { cueRows, GlassesAccountClient, HandoffAccountClient, readScript, scriptPatch } from '@oculyr/api-client'
import { createDefaultDisplay, createDefaultPresets } from '@oculyr/shared-types'
import type { HandoffCandidate, HandoffReceipt, Script, TextType } from '@oculyr/shared-types'
import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'

interface FixtureResult<T> { data: T; error: unknown }
interface FixtureClient {
  auth: {
    admin: {
      createUser(input: { email: string; password: string; email_confirm: boolean }): Promise<FixtureResult<{ user: { id: string } | null }>>
      deleteUser(id: string): Promise<{ error: unknown }>
    }
    signInWithPassword(input: { email: string; password: string }): Promise<FixtureResult<{ session: { access_token: string } | null }>>
    signOut(input: { scope: 'local' }): Promise<unknown>
  }
  rpc(name: string, input: Record<string, unknown>): Promise<FixtureResult<unknown>>
  from(table: 'folders'): { insert(input: Record<string, unknown>): Promise<FixtureResult<unknown>> }
}
// Keep this Node-only adapter at a narrow runtime boundary. Importing the SDK's
// browser WebAuthn declaration graph into the strict DOM test project conflicts
// with the current TypeScript DOM definitions; no dependency/typecheck is patched.
const { createClient } = createRequire(import.meta.url)('@supabase/supabase-js') as {
  createClient(url: string, key: string, options: { auth: { persistSession: boolean; autoRefreshToken: boolean } }): FixtureClient
}

export const options = {
  projectUrl: 'http://127.0.0.1:55321',
  publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,
  allowLocalhost: true,
}
export type Owner = {
  connectGlasses: (code: string) => Promise<string>
  revokeGlasses: (id: string) => Promise<void>
  folder: (parentId?: string | null) => Promise<{ id: string; name: string }>
  save: (type?: TextType, length?: number, firstText?: string, folderId?: string | null) => Promise<Script>
  mutate: (script: Script) => Promise<void>
  lookup: (code: string) => Promise<HandoffCandidate>
  send: (script: Script, code: string) => Promise<HandoffReceipt>
  cancel: (id: string) => Promise<void>
  expire: (id: string) => Promise<void>
}
export const test = base.extend<{ owner: Owner; privateBoundary: void }>({
  privateBoundary: [async ({ context }, use, info) => {
    const deny = async () => { throw new Error('Private browser capture is prohibited.') }
    let forbiddenRequests = 0
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      const shell = url.origin === 'http://127.0.0.1:4177'
      const handoff = url.origin === options.projectUrl
        && (/^\/functions\/v1\/connect\/handoffs(?:\/[a-f0-9-]{36}\/(?:poll|consume|cancel))?$/.test(url.pathname)
          || /^\/functions\/v1\/connect\/glasses\/(?:pairings(?:\/[a-f0-9-]{36}\/(?:poll|exchange|cancel))?|device|disconnect|library|folders|texts(?:\/[a-f0-9-]{36})?)$/.test(url.pathname))
      if (!shell && !handoff) { forbiddenRequests++; await route.abort('blockedbyclient') }
      else await route.continue()
    })
    const protect = (page: Page) => {
      page.screenshot = deny
      page.pdf = deny
      page.video = () => null
    }
    context.pages().forEach(protect)
    context.on('page', protect)
    context.tracing.start = deny
    context.tracing.startChunk = deny
    info.attach = deny
    // No request URL/body/header/console text is collected by this fixture.
    await use()
    context.off('page', protect)
    expect(forbiddenRequests).toBe(0)
  }, { auto: true }],
  owner: async ({ browserName }, provide) => {
    if (browserName !== 'chromium') throw new Error('Fixed private browser required.')
    if (process.env.OCULYR_LIVE_SESSION_ARTIFACT_GUARD !== '1'
      || process.env.VITE_SUPABASE_URL !== options.projectUrl) throw new Error('Protected local fixture required.')
    const key = process.env.OCULYR_LIVE_SESSION_SERVICE_KEY
    if (!key) throw new Error('Protected local service configuration unavailable.')
    const admin = createClient(options.projectUrl, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const user = createClient(options.projectUrl, options.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const email = `live-${randomUUID()}@example.invalid`
    const password = randomBytes(24).toString('base64url')
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (created.error || !created.data.user) throw new Error('Local fixture account creation failed.')
    const id = created.data.user.id
    let handoffs: HandoffAccountClient | undefined
    let glasses: GlassesAccountClient | undefined
    try {
      const signed = await user.auth.signInWithPassword({ email, password })
      const token = signed.data.session?.access_token
      if (signed.error || !token) throw new Error('Local fixture account verification failed.')
      handoffs = new HandoffAccountClient(options, id, () => token)
      glasses = new GlassesAccountClient(options, id, () => token)
      const save = async (script: Script, version: number | null) => {
        const result = await user.rpc('save_script', {
          p_id: script.id, p_expected_version: version, p_patch: scriptPatch(script), p_cues: cueRows(script.cues),
        })
        if (result.error) throw new Error('Local fixture text save failed.')
        const row: unknown = Array.isArray(result.data) ? result.data[0] : result.data
        return readScript(row, cueRows(script.cues).map(cue => ({ ...cue, owner_id: id, script_id: script.id })), id)
      }
      await provide({
        async connectGlasses(code) {
          const candidate = await glasses!.lookup(code)
          return (await glasses!.approve(candidate, code)).id
        },
        async revokeGlasses(connection) { await glasses!.revoke(connection) },
        async folder(parentId = null) {
          const folder = { id: randomUUID(), name: `Private folder ${randomUUID()}` }
          const result = await user.from('folders').insert({ ...folder, owner_id: id, parent_id: parentId })
          if (result.error) throw new Error('Local fixture folder save failed.')
          return folder
        },
        async save(type = 'speech', length = 1201, firstText?: string, folderId = null) {
          const now = new Date().toISOString()
          const defaults = createDefaultPresets()
          return save({
            id: randomUUID(), ownerId: id, folderId, title: `Private fixture ${randomUUID()}`,
            textType: type, description: 'Local private integration fixture', defaultMode: type === 'song' ? 'bpm' : 'manual',
            presets: { ...defaults, bpm: { ...defaults.bpm, bpm: 93, beatsPerCue: 0.5 },
              time: { ...defaults.time, durationMs: 1234.5 } },
            // Deliberately conflicts with Live defaults and a user-adjusted layout.
            display: { ...createDefaultDisplay(), layout: 'previous-current-next', textSize: 'large', alignment: 'right' },
            favourite: false, version: 0, createdAt: now, updatedAt: now, lastPerformedAt: null,
            cues: Array.from({ length }, (_, position) => ({
              id: randomUUID(), position, text: position === 0 && firstText !== undefined ? firstText : position === 1 ? '' : `Private cue ${position} ${randomUUID()}`,
              beatOverride: position === 2 ? 0.25 : null,
              durationOverrideMs: position === 2 ? 2345.67 : null,
            })),
          }, null)
        },
        async mutate(script) {
          await save({ ...script, title: 'Changed after issue', cues: [{ ...script.cues[0]!, text: 'Changed after issue' }] }, script.version)
        },
        lookup: code => handoffs!.lookup(code),
        async send(script, code) {
          const candidate = await handoffs!.lookup(code)
          return handoffs!.attach(candidate, code, script.id, script.version)
        },
        async cancel(id) { await handoffs!.cancel(id) },
        async expire(id) {
          // Only the fixed, locked local database. UUID is non-authorizing; no
          // capabilities/private content are sent through process arguments.
          if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid fixture identity.')
          await promisify(execFile)('docker', ['exec', 'supabase_db_oculyr-local', 'psql', '-X', '-U', 'postgres',
            '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
            `update private.session_handoffs set created_at=clock_timestamp()-interval '2 minutes', expires_at=clock_timestamp()-interval '1 minute' where id='${id}';`],
          { maxBuffer: 100_000 }).catch(() => { throw new Error('Local expiry fixture failed; output withheld.') })
        },
      })
    } finally {
      handoffs?.close()
      glasses?.close()
      await user.auth.signOut({ scope: 'local' }).catch(() => {})
      await admin.auth.admin.deleteUser(id).then(removed => {
        if (removed.error) throw new Error('Local fixture account cleanup failed.')
      })
    }
  },
})
export { expect }
function classifyStartFailure(created: number | null, polled: number | null, message: string) {
  if (created === 400) throw new Error('Fixed creation status: invalid')
  if (created === 401 || created === 403) throw new Error('Fixed creation status: authorization')
  if (created === 503) throw new Error('Fixed creation status: unavailable')
  if (created !== 200 && created !== 429) throw new Error('Fixed creation status: network or unexpected')
  if (polled !== null && polled !== 200 && polled !== 429) throw new Error('Fixed first-poll status: rejected')
  if (message === 'Receiving was interrupted. Start a fresh session.') throw new Error('Fixed receive category: interrupted')
  if (message === 'Session expired. Start a fresh session.') throw new Error('Fixed receive category: expired')
  if (message === 'Unable to receive text. Start a fresh session.') throw new Error('Fixed receive category: failed')
  throw new Error('Fixed receive category: other')
}
export async function start(page: Page) {
  let created: number | null = null
  let polled: number | null = null
  const observe = (response: import('@playwright/test').Response) => {
    if (response.request().method() !== 'POST') return
    const path = new URL(response.url()).pathname
    if (path === '/functions/v1/connect/handoffs') created = response.status()
    if (/^\/functions\/v1\/connect\/handoffs\/[a-f0-9-]{36}\/poll$/.test(path)) polled = response.status()
  }
  page.on('response', observe)
  try {
    const button = page.getByRole('button', { name: 'Start session', exact: true })
    for (let attempt = 0; attempt < 3; attempt++) {
      await button.click()
      await expect.poll(async () => await page.getByTestId('session-code').isVisible()
        || await page.getByRole('alert').isVisible()).toBe(true)
      if (await page.getByTestId('session-code').isVisible()) {
        return (await page.getByTestId('session-code').innerText()).replaceAll(' ', '')
      }
      // Only a definite pre-creation 429 may be retried by this test driver.
      // Production never retries creation, and uncertain outcomes are not retried.
      const message = await page.getByRole('alert').innerText()
      if (message !== 'Too many requests. Wait before starting a new session.') classifyStartFailure(created, polled, message)
      await expect(button).toBeEnabled({ timeout: 64_000 })
    }
    throw new Error('Local initiation budget did not recover.')
  } finally { page.off('response', observe) }
}
export async function receive(page: Page, owner: Owner, script: Script, afterSend?: () => Promise<void>) {
  const code = await start(page)
  const receipt = await owner.send(script, code)
  await afterSend?.()
  await expect.poll(() => new URL(page.url()).pathname === `/scripts/${script.id}`).toBe(true)
  return receipt
}
export async function selectMode(page: Page, mode: 'BPM' | 'Manual' | 'Time') {
  const primary = page.getByRole('main').locator('[data-oculyr-primary]')
  await expect(primary).toHaveAttribute('data-sync-mode', /^(BPM|Manual|Time)$/)
  const selected = await primary.getAttribute('data-sync-mode')
  if (selected !== mode) await primary.press(mode === 'Manual' && selected === 'BPM' || mode === 'Time' ? 'ArrowRight' : 'ArrowLeft')
  await page.getByRole('button', { name: new RegExp(`^${mode}\\b`) }).press('Enter')
}
export async function home(page: Page) {
  await page.getByRole('banner').getByRole('link', { name: 'Oculyr Live Home', exact: true }).click()
}
export async function tools(page: Page, name: 'Settings' | 'Help') {
  await page.getByRole('button', { name: 'Tools', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
  if (name === 'Settings') await expect.poll(() => new URL(page.url()).pathname).toBe('/settings')
}
export async function performanceAction(page: Page, name: string) {
  const action = page.getByRole('button', { name, exact: true })
  await expect(action).toBeVisible()
  return action
}
export async function timingAction(page: Page, name: string) {
  const action = page.getByRole('button', { name, exact: true })
  await expect(action).toBeVisible()
  return action
}
export async function timingField(page: Page, name: string) {
  const field = page.getByRole('textbox', { name, exact: true })
  for (let index = 0; index < 4 && !await field.isVisible(); index++) {
    const next = page.getByRole('button', { name: 'Next timing fields page', exact: true })
    if (await next.isEnabled()) await next.click()
    else {
      const previous = page.getByRole('button', { name: 'Previous timing fields page', exact: true })
      while (await previous.isEnabled()) await previous.click()
    }
  }
  await expect(field).toBeVisible()
  return field
}
export async function end(page: Page) {
  if (new URL(page.url()).pathname.endsWith('/perform')) {
    await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
  }
  await page.getByRole('button', { name: 'End session', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).press('Enter')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/receive')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
}
export async function privateStateEmpty(page: Page, script: Script) {
  const safe = await page.evaluate(async ({ title, text }) => {
    const privateValue = (value: string) => value.includes(title) || value.includes(text)
      || /oculyr_claim_v1_[A-Za-z0-9_-]{43}/.test(value)
    if (privateValue(location.href) || privateValue(document.cookie)
      || privateValue(JSON.stringify(localStorage)) || privateValue(JSON.stringify(sessionStorage))) return false
    if (localStorage.length !== 0 || sessionStorage.length !== 0) return false
    if (typeof indexedDB.databases === 'function' && (await indexedDB.databases()).length !== 0) return false
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        if (privateValue(request.url) || request.url.includes('/functions/v1/')) return false
        const response = await cache.match(request)
        if (response && privateValue(await response.text())) return false
      }
    }
    return true
  }, { title: script.title, text: script.cues[0]!.text })
  expect(safe).toBe(true)
}
