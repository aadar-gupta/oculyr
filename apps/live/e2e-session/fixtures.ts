import { execFile } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { cueRows, OfferAccountClient, readScript, scriptPatch } from '@oculyr/api-client'
import type { OfferQr } from '@oculyr/api-client'
import { createDefaultDisplay, createDefaultPresets } from '@oculyr/shared-types'
import type { Script, TextType } from '@oculyr/shared-types'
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
type Owner = {
  save: (type?: TextType, length?: number) => Promise<Script>
  mutate: (script: Script) => Promise<void>
  issue: (script: Script) => Promise<OfferQr>
  cancel: (offer: OfferQr) => Promise<void>
  expire: (offer: OfferQr) => Promise<void>
}
export const test = base.extend<{ owner: Owner; privateBoundary: void }>({
  privateBoundary: [async ({ context }, use, info) => {
    const deny = async () => { throw new Error('Private browser capture is prohibited.') }
    let forbiddenRequests = 0
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      const shell = url.origin === 'http://127.0.0.1:4177'
      const claim = url.origin === options.projectUrl && /^\/functions\/v1\/connect\/offers\/[a-f0-9-]{36}\/claim$/.test(url.pathname)
      if (!shell && !claim) { forbiddenRequests++; await route.abort('blockedbyclient') }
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
    let offers: OfferAccountClient | undefined
    try {
      const signed = await user.auth.signInWithPassword({ email, password })
      const token = signed.data.session?.access_token
      if (signed.error || !token) throw new Error('Local fixture account verification failed.')
      offers = new OfferAccountClient(options, id, () => token)
      const save = async (script: Script, version: number | null) => {
        const result = await user.rpc('save_script', {
          p_id: script.id, p_expected_version: version, p_patch: scriptPatch(script), p_cues: cueRows(script.cues),
        })
        if (result.error) throw new Error('Local fixture text save failed.')
        const row: unknown = Array.isArray(result.data) ? result.data[0] : result.data
        return readScript(row, cueRows(script.cues).map(cue => ({ ...cue, owner_id: id, script_id: script.id })), id)
      }
      await provide({
        async save(type = 'speech', length = 1201) {
          const now = new Date().toISOString()
          const defaults = createDefaultPresets()
          return save({
            id: randomUUID(), ownerId: id, folderId: null, title: `Private fixture ${randomUUID()}`,
            textType: type, description: 'Local private integration fixture', defaultMode: type === 'song' ? 'bpm' : 'manual',
            presets: { ...defaults, bpm: { ...defaults.bpm, bpm: 93, beatsPerCue: 0.5 },
              time: { ...defaults.time, durationMs: 1234.5 } },
            // Deliberately conflicts with Live defaults and a user-adjusted layout.
            display: { ...createDefaultDisplay(), layout: 'previous-current-next', textSize: 'large', alignment: 'right' },
            favourite: false, version: 0, createdAt: now, updatedAt: now, lastPerformedAt: null,
            cues: Array.from({ length }, (_, position) => ({
              id: randomUUID(), position, text: position === 1 ? '' : `Private cue ${position} ${randomUUID()}`,
              beatOverride: position === 2 ? 0.25 : null,
              durationOverrideMs: position === 2 ? 2345.67 : null,
            })),
          }, null)
        },
        async mutate(script) {
          await save({ ...script, title: 'Changed after issue', cues: [{ ...script.cues[0]!, text: 'Changed after issue' }] }, script.version)
        },
        issue: script => offers!.issue(script.id, script.version),
        async cancel(offer) { await offers!.cancel(offer.info.id) },
        async expire(offer) {
          // Only the fixed, locked local database. UUID is non-authorizing; no
          // capabilities/private content are sent through process arguments.
          if (!/^[a-f0-9-]{36}$/.test(offer.info.id)) throw new Error('Invalid fixture identity.')
          await promisify(execFile)('docker', ['exec', 'supabase_db_oculyr-local', 'psql', '-X', '-U', 'postgres',
            '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
            `update private.session_offers set created_at=clock_timestamp()-interval '2 minutes', expires_at=clock_timestamp()-interval '1 minute' where id='${offer.info.id}';`],
          { maxBuffer: 100_000 }).catch(() => { throw new Error('Local expiry fixture failed; output withheld.') })
        },
      })
    } finally {
      offers?.close()
      await user.auth.signOut({ scope: 'local' }).catch(() => {})
      await admin.auth.admin.deleteUser(id).then(removed => {
        if (removed.error) throw new Error('Local fixture account cleanup failed.')
      })
    }
  },
})
export { expect }
export async function paste(page: Page, payload: string, submit = true) {
  await page.getByRole('button', { name: 'Paste QR', exact: true }).click()
  await expect(page).toHaveURL(/\/receive\/paste$/)
  const field = page.getByRole('textbox', { name: 'QR payload', exact: true })
  await field.fill(payload).catch(() => { throw new Error('Private payload entry failed; value withheld.') })
  if (submit) await field.press('Enter')
}
export async function receive(page: Page, offer: OfferQr, script: Script) {
  const payload = offer.qrPayload
  if (!payload) throw new Error('Local offer unavailable.')
  await paste(page, payload)
  await expect.poll(() => new URL(page.url()).pathname === `/scripts/${script.id}`).toBe(true)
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
export async function end(page: Page) {
  if (new URL(page.url()).pathname.endsWith('/perform')) {
    await page.getByRole('region', { name: 'Performance cues' }).press('Enter')
  }
  await page.getByRole('button', { name: 'End session', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/')
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeVisible()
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

type CameraState = { starts: number; stops: number; detections: number; release: () => void }
export async function cameraFixture(page: Page, payload: string | null = null, late = false) {
  await page.addInitScript(({ payload, late }) => {
    const state: CameraState = { starts: 0, stops: 0, detections: 0, release: () => {} }
    Object.defineProperty(window, '__cameraCounts', { value: state })
    Object.defineProperty(window, 'BarcodeDetector', { configurable: true, value: class {
      static async getSupportedFormats() { return ['qr_code'] }
      async detect() {
        state.detections++
        const value = payload
        payload = null
        return value ? [{ rawValue: value, format: 'qr_code' }] : []
      }
    } })
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
      state.starts++
      const canvas = document.createElement('canvas')
      canvas.width = 32; canvas.height = 32
      canvas.getContext('2d')!.fillRect(0, 0, 32, 32)
      const stream = canvas.captureStream(1)
      for (const track of stream.getTracks()) {
        const stop = track.stop.bind(track)
        track.stop = () => { state.stops++; stop() }
      }
      if (late) await new Promise<void>(resolve => { state.release = resolve })
      return stream
    } })
  }, { payload, late })
}
export const cameraCounts = (page: Page) => page.evaluate(() => {
  const state = (window as unknown as { __cameraCounts: CameraState }).__cameraCounts
  return { starts: state.starts, stops: state.stops, detections: state.detections }
})
export const releaseCamera = (page: Page) => page.evaluate(() => {
  ;(window as unknown as { __cameraCounts: CameraState }).__cameraCounts.release()
})
