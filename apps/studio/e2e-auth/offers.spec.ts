import AxeBuilder from '@axe-core/playwright'
import jsQR from 'jsqr'
import { OfferClaimClient, offerQrIdentity } from '@oculyr/api-client'
import type { Page } from '@playwright/test'
import { create, expect, saved, signIn, signup, test } from './fixtures.js'

const readQr = jsQR as unknown as (pixels: Uint8ClampedArray, width: number, height: number) => { data: string } | null
const endpoint = '**/connect-account/offers'
const options = { projectUrl: 'http://127.0.0.1:55321', publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, allowLocalhost: true }
async function generator(page: Page, path: string) {
  await page.goto(path); await saved(page)
  await page.getByRole('link', { name: 'Generate session QR', exact: true }).click()
  await expect(page.getByLabel('Text for this session')).toHaveValue(path.split('/').at(-1)!)
}
async function review(page: Page) {
  await page.getByRole('button', { name: 'Review session QR', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Generate QR for this saved text?' })).toBeVisible()
}
async function issue(page: Page) {
  await review(page)
  await page.getByRole('button', { name: 'Generate session QR', exact: true }).press('Enter')
  await expect(page.getByRole('img', { name: 'Single-use session QR', exact: true })).toBeVisible()
}
async function decode(page: Page) {
  // Decode the real canvas in memory; never serialize an image or attach a payload to an assertion.
  const image = await page.locator('canvas.session-qr').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')!
    return { width: canvas.width, height: canvas.height, pixels: Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data) }
  })
  const value = readQr(new Uint8ClampedArray(image.pixels), image.width, image.height)?.data
  if (!value) throw new Error('Local QR interoperability failed; image withheld.')
  offerQrIdentity(value)
  return value
}
async function cancel(page: Page) {
  await page.getByRole('button', { name: 'Cancel offer', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('QR canvas claims the complete immutable saved snapshot with all settings', async ({ page }) => {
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
  await saved(page); await generator(page, path); await review(page)
  await expect(page.getByRole('dialog')).toContainText('1201 cues')
  await expect(page.getByRole('dialog')).toContainText('93 BPM, 0.5 beats per cue')
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Review session QR', exact: true })).toBeFocused()
  await issue(page)
  const payload = await decode(page)
  expect(await page.evaluate(() => document.documentElement.outerHTML.includes('oculyr_claim_v1_'))).toBe(false)
  expect(await page.evaluate(() => JSON.stringify(localStorage).includes('oculyr_claim_v1_'))).toBe(false)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  await page.getByRole('button', { name: 'Hide QR', exact: true }).click()
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show QR', exact: true }).click()
  expect((await decode(page)) === payload).toBe(true)
  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).click()
  await page.getByRole('link', { name: /^Session song/ }).click()
  await saved(page)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Changed after issuance')
  await saved(page)
  const client = new OfferClaimClient(options)
  try {
    const loaded = await client.claim(payload)
    expect(loaded.script?.id === path.split('/').at(-1)).toBe(true)
    expect(loaded.script?.cues.length).toBe(1201)
    expect(loaded.script?.cues[1]?.text === '').toBe(true)
    expect(loaded.script?.presets.bpm).toMatchObject({ bpm: 93, beatsPerCue: 0.5 })
    expect(loaded.script?.presets.time.durationMs).toBe(1234.5)
    expect(loaded.script?.display).toMatchObject({ layout: 'previous-current-next', textSize: 'small', alignment: 'right' })
    await page.getByRole('link', { name: 'Generate session QR', exact: true }).click()
    await cancel(page)
    await expect(page.getByText('Claimed — not playback status', { exact: true })).toBeVisible()
    await expect(page.getByText(/Already delivered text cannot be recalled/)).toBeVisible()
    expect(loaded.script !== null).toBe(true); loaded.end()
    expect(await client.claim(payload).then(() => false, () => true)).toBe(true)
  } finally { client.close() }
})

test('cancellation denies a decoded offer and leaving forgets only its local QR', async ({ page }) => {
  await signup(page)
  const path = await create(page, 'Cancellable text'); await generator(page, path); await issue(page)
  const payload = await decode(page)
  await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByText(/Local QR copy forgotten/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show QR', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Check status', exact: true }).click()
  await expect(page.getByText('Ready to claim — last checked', { exact: true })).toBeVisible()
  await cancel(page)
  await expect(page.getByText('Offer cancelled', { exact: true })).toBeVisible()
  const client = new OfferClaimClient(options)
  try { expect(await client.claim(payload).then(() => false, () => true)).toBe(true) }
  finally { client.close() }
})

test('lost issuance responses retain status and cancellation targets without automatic replay', async ({ page }) => {
  await signup(page)
  const path = await create(page, 'Uncertain offer'); await generator(page, path)
  let sends = 0
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') { await route.continue(); return }
    sends++; const response = await route.fetch(); await response.dispose(); await route.abort('failed')
  })
  await review(page); await page.getByRole('button', { name: 'Generate session QR', exact: true }).click()
  await expect(page.getByText('Issuance outcome unknown', { exact: true })).toBeVisible()
  expect(sends).toBe(1)
  await page.unrouteAll({ behavior: 'wait' })
  await page.getByRole('button', { name: 'Check status', exact: true }).click()
  await expect(page.getByText('Ready to claim — last checked', { exact: true })).toBeVisible()
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
  await cancel(page); await expect(page.getByText('Offer cancelled', { exact: true })).toBeVisible()
  expect(sends).toBe(1)
})

test('dirty drafts and remotely changed versions cannot generate a different saved snapshot', async ({ page, context }) => {
  await signup(page)
  const path = await create(page, 'Versioned text')
  let release: () => void = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  await page.route('**/rest/v1/rpc/save_script', async route => { await waiting; await route.continue() })
  await page.getByLabel('Text description', { exact: true }).fill('Still saving')
  await page.getByRole('link', { name: 'Generate session QR', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Review session QR', exact: true })).toBeDisabled()
  release(); await page.unrouteAll({ behavior: 'wait' }); await saved(page)
  await review(page)
  const other = await context.newPage(); await other.goto(path); await saved(other)
  await other.getByLabel('Text description', { exact: true }).fill('Saved elsewhere')
  await saved(other); await other.close()
  await page.getByRole('button', { name: 'Generate session QR', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('saved text changed')
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
})

test('expiry removes a visible QR and sign-out clears private offer metadata', async ({ page }) => {
  const email = await signup(page)
  const path = await create(page, 'Private QR title'); await generator(page, path); await issue(page)
  await page.clock.setFixedTime(new Date(Date.now() + 601_000))
  await expect(page.getByText('Receive window expired', { exact: true })).toBeVisible()
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
  await page.clock.setFixedTime(new Date())
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  await expect(page.getByText('Private QR title', { exact: true })).toHaveCount(0)
  await signIn(page, email)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Offers in this sign-in', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Use local workspace', exact: true }).click()
  await expect(page.getByText(/Sending requires a verified cloud account/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review session QR', exact: true })).toHaveCount(0)
})

test('late issuance cannot survive logout and local mode never invokes offer endpoints', async ({ page }) => {
  const email = await signup(page)
  const path = await create(page, 'Late private offer'); await generator(page, path)
  let release: () => void = () => {}; let entered: () => void = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve }); const started = new Promise<void>(resolve => { entered = resolve })
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') { await route.continue(); return }
    const response = await route.fetch(); entered(); await waiting
    await route.fulfill({ response }).catch(() => {}); await response.dispose()
  })
  await review(page); await page.getByRole('button', { name: 'Generate session QR', exact: true }).click()
  await started
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  release(); await page.unrouteAll({ behavior: 'wait' }); await signIn(page, email)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Offers in this sign-in', exact: true })).toHaveCount(0)
})

test('a different verified account cannot manage another offer', async ({ page, context }) => {
  await signup(page)
  const path = await create(page, 'Owner-only offer'); await generator(page, path); await issue(page)
  const id = offerQrIdentity(await decode(page))
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await signup(page)
  const status = await page.evaluate(async ({ id, key }) => {
    const sessionKey = Object.keys(localStorage).find(name => name.startsWith('oculyr.studio.auth.') && !name.endsWith('code-verifier'))!
    const token = (JSON.parse(localStorage.getItem(sessionKey)!) as { access_token: string }).access_token
    const response = await fetch(`http://127.0.0.1:55321/functions/v1/connect-account/offers/${id}/cancel`, {
      method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
    })
    return response.status
  }, { id, key: options.publishableKey })
  expect(status).toBe(404)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('option', { name: 'Owner-only offer', exact: true })).toHaveCount(0)
  await context.clearCookies()
})

test('real capacity cooldown survives Settings navigation and blocks duplicate generation', async ({ page }) => {
  test.setTimeout(150_000)
  await signup(page)
  const path = await create(page, 'Capacity text'); await generator(page, path)
  for (let index = 0; index < 5; index++) await issue(page)
  await review(page)
  const response = page.waitForResponse(result => result.url().endsWith('/connect-account/offers') && result.request().method() === 'POST')
  await page.getByRole('button', { name: 'Generate session QR', exact: true }).click()
  expect((await response).status()).toBe(429)
  await expect(page.getByText(/Session cooldown: \d+ seconds remaining/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review session QR', exact: true })).toBeDisabled()
  await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByText(/Session cooldown: \d+ seconds remaining/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review session QR', exact: true })).toBeDisabled()
})
