import AxeBuilder from '@axe-core/playwright'
import { execFileSync } from 'node:child_process'
import { ConnectError, HandoffClient, handoffQrPayload } from '@oculyr/api-client'
import type { Page } from '@playwright/test'
import { accountRequest, create, expect, saved, signIn, signup, test } from './fixtures.js'

const endpoint = 'http://127.0.0.1:55321/functions/v1/connect-account/handoffs'
const inputLabel = 'Live session code or QR payload'
async function startHandoff() {
  const client = new HandoffClient({ projectUrl: 'http://127.0.0.1:55321',
    publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, allowLocalhost: true })
  // Only a definite pre-operation 429 waits; an uncertain/network start is never replayed.
  try { return await client.start() }
  catch (error) {
    if (!(error instanceof ConnectError) || error.kind !== 'rate') throw error
    await new Promise(resolve => setTimeout(resolve, error.retryAfterMs + 100))
  }
  return client.start()
}
async function review(page: Page, code: string) {
  await page.getByLabel(inputLabel).fill(code)
  await page.getByRole('button', { name: 'Review session', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Send this saved text?' })).toBeVisible()
}
async function sender(page: Page, path: string) {
  await page.goto(path); await saved(page)
  await page.getByRole('link', { name: 'Send to Live', exact: true }).click()
  await expect(page.getByLabel('Text for this session')).toHaveValue(path.split('/').at(-1)!)
}
async function send(page: Page) {
  await page.getByRole('button', { name: 'Send saved text', exact: true }).press('Enter')
  await expect(page.getByText(/Ready for Live to receive\./)).toBeVisible()
}

test('Studio sends only the reviewed complete saved text and settings, not library access', async ({ page, browser }, info) => {
  test.setTimeout(150_000)
  await signup(page)
  const text = Array.from({ length: 1201 }, (_, index) => index === 1 ? '' : `Session line ${index}`).join('\n')
  const path = await create(page, 'Session song', text)
  await page.getByRole('tab', { name: 'Time', exact: true }).click()
  await page.getByLabel('Seconds per cue', { exact: true }).fill('1.2345')
  await page.getByLabel('Seconds per cue', { exact: true }).press('Tab')
  await page.getByLabel('Text type', { exact: true }).selectOption('song')
  await page.getByRole('spinbutton', { name: 'BPM', exact: true }).fill('93')
  await page.getByRole('spinbutton', { name: 'BPM', exact: true }).press('Tab')
  await page.getByLabel('Beats per cue', { exact: true }).fill('0.5')
  await page.getByLabel('Beats per cue', { exact: true }).press('Tab')
  await page.getByLabel('Cue layout', { exact: true }).selectOption('previous-current-next')
  await page.getByLabel('Preview text size', { exact: true }).selectOption('small')
  await page.getByLabel('Preview alignment', { exact: true }).selectOption('right')
  await saved(page)
  const pending = await startHandoff()
  try {
    await page.getByRole('link', { name: 'Send to Live', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Your devices', exact: true })).toHaveCount(0)
    await review(page, handoffQrPayload(pending.ticket))
    await expect(page.getByRole('dialog')).toContainText('Session song')
    await expect(page.getByRole('dialog')).toContainText('1201 cues')
    await expect(page.getByRole('dialog')).toContainText('93 BPM, 0.5 beats per cue')
    await expect(page.getByRole('dialog')).toContainText('previous-current-next')
    await page.keyboard.press('Escape')
    await expect(page.getByLabel(inputLabel)).toBeFocused()
    expect((await pending.poll()).status).toBe('waiting')
    await review(page, pending.ticket.code.toLowerCase())
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await page.screenshot({ path: info.outputPath('session-review.png') })
    await send(page)
    const other = await browser.newContext()
    try {
      const b = await other.newPage(); await signup(b)
      const bPath = await create(b, 'Other account text')
      await sender(b, bPath)
      await expect(b.getByRole('option', { name: 'Session song', exact: true })).toHaveCount(0)
      await b.getByLabel(inputLabel).fill(pending.ticket.code)
      await b.getByRole('button', { name: 'Review session', exact: true }).click()
      await expect(b.getByRole('alert')).toContainText('unavailable')
    } finally { await other.close() }
    const loaded = await pending.consume()
    expect(loaded.script?.id).toBe(path.split('/').at(-1))
    expect(loaded.script?.cues.length).toBe(1201)
    expect(loaded.script?.cues[1]!.text).toBe('')
    expect(loaded.script?.presets.bpm.bpm).toBe(93)
    expect(loaded.script?.presets.bpm.beatsPerCue).toBe(0.5)
    expect(loaded.script?.presets.time.durationMs).toBe(1234.5)
    expect(loaded.script?.display).toMatchObject({ layout: 'previous-current-next', textSize: 'small', alignment: 'right' })
    await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Cancel pending transfer', exact: true }).click()
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Delivered text cannot be recalled')
    await page.getByRole('button', { name: 'Keep transfer', exact: true }).click()
    expect(loaded.script?.cues.length).toBe(1201)
    loaded.end()
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
    await expect(page.getByText('Session song', { exact: true })).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('oculyr.studio.workspace.v1'))).toBeNull()
  } finally { pending.close() }
})

test('uncertain sends retain a cancellable receipt and never automatically resend', async ({ page }) => {
  test.setTimeout(150_000)
  await signup(page)
  const path = await create(page, 'Cancellable text')
  await sender(page, path)
  const pending = await startHandoff()
  try {
    await review(page, pending.ticket.code)
    let sends = 0
    await page.route('**/connect-account/handoffs/attach', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return }
      sends++
      const response = await route.fetch(); await response.dispose()
      await route.abort('failed')
    })
    await page.getByRole('button', { name: 'Send saved text', exact: true }).click()
    await expect(page.getByText('Outcome unknown — check Live or cancel', { exact: true })).toBeVisible()
    expect(sends).toBe(1)
    await page.unrouteAll({ behavior: 'wait' })
    await page.getByRole('button', { name: 'Cancel pending transfer', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('cannot erase')
    await page.getByRole('button', { name: 'Keep transfer', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel pending transfer', exact: true }).click()
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click()
    await expect(page.getByText('Pending transfer cancelled', { exact: true })).toBeVisible()
    const denied = await pending.consume().then(() => false, () => true)
    expect(denied).toBe(true)
    expect(sends).toBe(1)
  } finally { pending.close() }
})

test('dirty drafts, local expiry, other-tab versions and expired codes cannot send silently', async ({ page, context }) => {
  test.setTimeout(150_000)
  await signup(page)
  const path = await create(page, 'Versioned text')
  let release: () => void = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  await page.route('**/rest/v1/rpc/save_script', async route => { await waiting; await route.continue() })
  await page.getByLabel('Text description', { exact: true }).fill('Still saving')
  await page.getByRole('link', { name: 'Send to Live', exact: true }).click()
  await page.getByLabel(inputLabel).fill('ABCDEF23')
  await expect(page.getByRole('button', { name: 'Review session', exact: true })).toBeDisabled()
  await expect(page.getByText(/This text has unsaved/)).toBeVisible()
  release()
  await page.unrouteAll({ behavior: 'wait' }); await saved(page)
  const pending = await startHandoff()
  try {
    await review(page, pending.ticket.code)
    await page.clock.setFixedTime(new Date(Date.now() + 601_000))
    await expect(page.getByRole('button', { name: 'Send saved text', exact: true })).toBeDisabled()
    await page.clock.setFixedTime(new Date())
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByRole('button', { name: 'Send saved text', exact: true })).toBeEnabled()
    const b = await context.newPage()
    await b.goto(path); await saved(b)
    await b.getByLabel('Text description', { exact: true }).fill('Saved in another tab')
    await saved(b); await b.close()
    await page.getByRole('button', { name: 'Send saved text', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('saved text or handoff changed')
    if (!/^[a-f0-9-]{36}$/i.test(pending.ticket.id)) throw new Error('Invalid local expiry fixture')
    execFileSync('docker', ['exec', 'supabase_db_oculyr-local', 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-c', `update private.session_handoffs set created_at=clock_timestamp()-interval '2 minutes',
      expires_at=clock_timestamp()-interval '1 minute' where id='${pending.ticket.id}';`],
    { stdio: 'ignore', env: { PATH: process.env.PATH, HOME: process.env.HOME, DOCKER_HOST: process.env.DOCKER_HOST, DOCKER_CONTEXT: process.env.DOCKER_CONTEXT } })
    await page.getByLabel(inputLabel).fill(pending.ticket.code)
    await page.getByRole('button', { name: 'Review session', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('unavailable')
  } finally { pending.close() }
})

test('real account cooldowns disable session actions and survive Settings navigation', async ({ page }) => {
  await signup(page)
  const path = await create(page, 'Cooldown text'); await sender(page, path)
  await page.getByLabel(inputLabel).fill('ZZZZZZZZ')
  let limited = false
  for (let i = 0; i < 12; i++) {
    const response = page.waitForResponse(response => response.url() === endpoint + '/lookup' && response.request().method() === 'POST')
    await page.getByRole('button', { name: 'Review session', exact: true }).click()
    const result = await response
    if (result.status() === 429) { limited = true; break }
    await expect(page.getByRole('button', { name: 'Review session', exact: true })).toBeEnabled()
  }
  expect(limited).toBe(true)
  await expect(page.getByText(/Session cooldown: \d+ seconds remaining/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review session', exact: true })).toBeDisabled()
  await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByText(/Session cooldown: \d+ seconds remaining/)).toBeVisible()
})

test('late lookup responses and private reviews cannot survive sign-out or local mode', async ({ page }) => {
  const email = await signup(page)
  const path = await create(page, 'Private send candidate'); await sender(page, path)
  const record = await accountRequest(page, 'scripts?id=eq.' + path.split('/').at(-1))
  expect(record.status).toBe(200)
  let release: () => void = () => {}; let entered: () => void = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  const started = new Promise<void>(resolve => { entered = resolve })
  await page.route('**/connect-account/handoffs/lookup', async route => {
    if (route.request().method() !== 'POST') { await route.continue(); return }
    entered(); await waiting
    await route.fulfill({ json: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', expiresAt: new Date(Date.now() + 60_000).toISOString() } }).catch(() => {})
  })
  await page.getByLabel(inputLabel).fill('ABCDEF23')
  await page.getByRole('button', { name: 'Review session', exact: true }).click()
  await started
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  release(); await page.unrouteAll({ behavior: 'wait' })
  await signIn(page, email)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Transfers in this sign-in', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Use local workspace', exact: true }).click()
  await expect(page.getByText(/Sending requires a verified cloud account/)).toBeVisible()
  await expect(page.getByLabel(inputLabel)).toHaveCount(0)
})

test('optional browser camera scanning stops locally and never submits without review', async ({ page }) => {
  test.setTimeout(150_000)
  await signup(page)
  const path = await create(page, 'QR text')
  const pending = await startHandoff()
  try {
    await page.addInitScript(({ payload }) => {
      const state = { opens: 0, stops: 0, value: '', denied: true }
      Object.assign(window, { scannerTest: state })
      Object.defineProperty(window, 'BarcodeDetector', { configurable: true, value: class {
        static async getSupportedFormats() { return ['qr_code'] }
        async detect() { return state.value ? [{ rawValue: state.value }] : [] }
      } })
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
        state.opens++
        if (state.denied) throw new DOMException('Denied fixture', 'NotAllowedError')
        const canvas = document.createElement('canvas')
        canvas.width = 2; canvas.height = 2; canvas.getContext('2d')!.fillRect(0, 0, 2, 2)
        const stream = canvas.captureStream(1)
        for (const track of stream.getTracks()) {
          const stop = track.stop.bind(track)
          track.stop = () => { state.stops++; stop() }
        }
        return stream
      } })
      Object.assign(window, { scannerPayload: payload })
    }, { payload: handoffQrPayload(pending.ticket) })
    await sender(page, path)
    await expect(page.getByRole('button', { name: 'Scan session QR', exact: true })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { scannerTest: { opens: number } }).scannerTest.opens)).toBe(0)
    await page.getByRole('button', { name: 'Scan session QR', exact: true }).click()
    await expect(page.getByText(/Camera permission was denied/)).toBeVisible()
    await page.evaluate(() => {
      const state = (window as unknown as { scannerTest: { denied: boolean; value: string }; scannerPayload: string })
      state.scannerTest.denied = false; state.scannerTest.value = state.scannerPayload
    })
    await page.getByRole('button', { name: 'Scan session QR', exact: true }).click()
    await expect(page.getByLabel(inputLabel)).toHaveValue(handoffQrPayload(pending.ticket))
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect((await pending.poll()).status).toBe('waiting')
    expect(await page.evaluate(() => (window as unknown as { scannerTest: { stops: number } }).scannerTest.stops)).toBe(1)
    await page.evaluate(() => { (window as unknown as { scannerTest: { value: string } }).scannerTest.value = '' })
    await page.getByRole('button', { name: 'Scan session QR', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop camera', exact: true })).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await expect(page.getByRole('button', { name: 'Scan session QR', exact: true })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { scannerTest: { stops: number } }).scannerTest.stops)).toBe(2)
    await review(page, pending.ticket.code)
    await send(page)
    const loaded = await pending.consume()
    expect(loaded.script?.title).toBe('QR text'); loaded.end()
  } finally { pending.close() }
})
