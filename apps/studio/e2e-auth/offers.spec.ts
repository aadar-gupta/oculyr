import AxeBuilder from '@axe-core/playwright'
import jsQR from 'jsqr'
import { OfferClaimClient, offerQrIdentity } from '@oculyr/api-client'
import type { Page } from '@playwright/test'
import { accountRequest, create, expect, saved, signIn, signup, test } from './fixtures.js'

const readQr = jsQR as unknown as (pixels: Uint8ClampedArray, width: number, height: number) => { data: string } | null
const endpoint = '**/connect-account/offers'
const options = { projectUrl: 'http://127.0.0.1:55321', publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, allowLocalhost: true }
const trigger = (page: Page) => page.getByRole('button', { name: 'Generate QR code', exact: true })
async function popup(page: Page) {
  const url = page.url()
  await trigger(page).click()
  await expect(page.getByRole('dialog', { name: 'Session QR code', exact: true })).toBeVisible()
  await expect(page).toHaveURL(url)
}
async function issue(page: Page) {
  await popup(page)
  await expect(page.getByRole('img', { name: 'Single-use session QR', exact: true })).toBeVisible()
}
async function close(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
async function decode(page: Page) {
  // Actual canvas decoding stays in memory, never in an image file or diagnostic assertion.
  const image = await page.locator('canvas.session-qr').evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.width, height: canvas.height,
    pixels: Array.from(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data),
  }))
  const value = readQr(new Uint8ClampedArray(image.pixels), image.width, image.height)?.data
  if (!value) throw new Error('Local QR interoperability failed; image withheld.')
  offerQrIdentity(value)
  return value
}
async function cancel(page: Page) {
  await page.getByRole('button', { name: 'Cancel offer', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Confirm offer cancellation' })).toHaveCount(0)
}
async function library(page: Page) { await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).click() }

test('QR generation exists only inside a text and opens on that same route without removed controls', async ({ page }) => {
  await signup(page)
  await expect(trigger(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Generate.*QR/ })).toHaveCount(0)
  await expect(page.getByLabel('Text for this session')).toHaveCount(0)
  for (const name of ['Default cue layout', 'Default text size']) await expect(page.getByLabel(name, { exact: true })).toHaveCount(0)
  await create(page, 'Editor-only text')
  for (const name of ['Duplicate', 'Preview']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  for (const name of ['Cue layout', 'Preview text size', 'Preview alignment']) await expect(page.getByLabel(name, { exact: true })).toHaveCount(0)
  await issue(page)
  await expect(page.getByLabel('Text for this session')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toContainText('Editor-only text')
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await close(page); await expect(trigger(page)).toBeFocused()
  await library(page)
  await expect(page.getByRole('button', { name: /^Duplicate/ })).toHaveCount(0)
})

test('popup canvas claims a complete immutable saved text and timing snapshot', async ({ page }) => {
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
  await saved(page)
  const before = await accountRequest(page, 'scripts?id=eq.' + path.split('/').at(-1))
  const record = (before.data as { layout: string; text_size: string; alignment: string }[])[0]!
  await issue(page)
  const payload = await decode(page)
  expect(await page.evaluate(() => document.documentElement.outerHTML.includes('oculyr_claim_v1_'))).toBe(false)
  expect(await page.evaluate(() => JSON.stringify(localStorage).includes('oculyr_claim_v1_'))).toBe(false)
  await page.getByRole('button', { name: 'Hide QR', exact: true }).click()
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show QR', exact: true }).click()
  expect((await decode(page)) === payload).toBe(true)
  await close(page)
  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
  await issue(page)
  expect((await decode(page)) === payload).toBe(true)
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  await close(page)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Changed after issuance'); await saved(page)
  const client = new OfferClaimClient(options)
  try {
    const loaded = await client.claim(payload)
    expect(loaded.script?.id === path.split('/').at(-1)).toBe(true)
    expect(loaded.script?.cues.length).toBe(1201)
    expect(loaded.script?.cues[1]?.text === '').toBe(true)
    expect(loaded.script?.presets.bpm).toMatchObject({ bpm: 93, beatsPerCue: 0.5 })
    expect(loaded.script?.presets.time.durationMs).toBe(1234.5)
    expect(loaded.script?.display.layout === record.layout && loaded.script.display.textSize === record.text_size && loaded.script.display.alignment === record.alignment).toBe(true)
    await popup(page); await cancel(page)
    await expect(page.getByText('Claimed — not playback status', { exact: true })).toBeVisible()
    await expect(page.getByText(/Already delivered text cannot be recalled/)).toBeVisible()
    expect(loaded.script !== null).toBe(true); loaded.end()
    expect(await client.claim(payload).then(() => false, () => true)).toBe(true)
  } finally { client.close() }
})

test('over-limit cloud lines save unchanged and block new issuance until split into readable cues', async ({ page }) => {
  await signup(page)
  const long = '🙂'.repeat(80) + '\n\n' + '界'.repeat(81)
  const path = await create(page, 'Line readability', long)
  let sends = 0
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/connect-account/offers')) sends++
  })
  await expect(trigger(page)).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('Line 3: 81 / 80 characters.')
  await page.getByText('Line timing (optional)', { exact: true }).click()
  await page.getByLabel('Cue 3 seconds', { exact: true }).fill('1.5')
  await page.getByLabel('Cue 3 seconds', { exact: true }).press('Tab')
  await saved(page)
  const before = await accountRequest(page, 'scripts?id=eq.' + path.split('/').at(-1))
  await page.reload(); await saved(page)
  expect(await page.getByLabel('Lyrics or script', { exact: true }).inputValue() === long).toBe(true)
  await expect(trigger(page)).toBeDisabled()
  const after = await accountRequest(page, 'scripts?id=eq.' + path.split('/').at(-1))
  expect(JSON.stringify(before.data) === JSON.stringify(after.data)).toBe(true)
  expect(sends).toBe(0)
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('🙂'.repeat(80) + '\n\n' + '界'.repeat(40) + '\n' + '界'.repeat(41))
  await saved(page)
  await expect(trigger(page)).toBeEnabled()
  await issue(page)
  expect(sends).toBe(1)
  const client = new OfferClaimClient(options)
  try {
    const loaded = await client.claim(await decode(page))
    expect(loaded.script?.cues.length).toBe(4)
    expect(loaded.script?.cues[0]?.text === '🙂'.repeat(80)).toBe(true)
    expect(loaded.script?.cues[1]?.text === '').toBe(true)
    expect(loaded.script?.cues[2]?.text === '界'.repeat(40)).toBe(true)
    expect(loaded.script?.cues[2]?.durationOverrideMs).toBe(1500)
    expect(loaded.script?.cues[3]?.text === '界'.repeat(41)).toBe(true)
    expect(loaded.script?.cues[3]?.durationOverrideMs).toBeNull()
    loaded.end()
  } finally { client.close() }
})

test('an existing QR stays visible and cancellable when later editing exceeds the line cap', async ({ page }) => {
  await signup(page)
  await create(page, 'Existing readable offer')
  let sends = 0
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/connect-account/offers')) sends++
  })
  await issue(page)
  const payload = await decode(page)
  await close(page)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('🙂'.repeat(81))
  await saved(page)
  await expect(trigger(page)).toBeEnabled()
  await popup(page)
  expect((await decode(page)) === payload).toBe(true)
  expect(sends).toBe(1)
  await page.getByRole('button', { name: 'Check status', exact: true }).click()
  await expect(page.getByText('Ready to claim — last checked', { exact: true })).toBeVisible()
  await cancel(page)
  await expect(page.getByRole('button', { name: 'Generate new QR code', exact: true })).toBeDisabled()
  expect(sends).toBe(1)
  const client = new OfferClaimClient(options)
  try { expect(await client.claim(payload).then(() => false, () => true)).toBe(true) }
  finally { client.close() }
})

test('leaving a text forgets only its QR copy and its popup can still cancel that offer', async ({ page }) => {
  await signup(page)
  await create(page, 'Cancellable text'); await issue(page)
  const payload = await decode(page)
  await close(page); await library(page)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(trigger(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /Generate.*QR/ })).toHaveCount(0)
  await library(page); await page.getByRole('link', { name: /^Cancellable text/ }).click()
  await popup(page)
  await expect(page.getByText(/Local QR copy forgotten/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show QR', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Check status', exact: true }).click()
  await expect(page.getByText('Ready to claim — last checked', { exact: true })).toBeVisible()
  await cancel(page); await expect(page.getByText('Offer cancelled', { exact: true })).toBeVisible()
  const client = new OfferClaimClient(options)
  try { expect(await client.claim(payload).then(() => false, () => true)).toBe(true) }
  finally { client.close() }
})

test('an uncertain issuance stays in this text popup and reopening never automatically replays', async ({ page }) => {
  await signup(page); await create(page, 'Uncertain offer')
  let sends = 0
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') { await route.continue(); return }
    sends++; const response = await route.fetch(); await response.dispose(); await route.abort('failed')
  })
  await popup(page)
  await expect(page.getByText('Issuance outcome unknown', { exact: true })).toBeVisible()
  await page.unrouteAll({ behavior: 'wait' })
  await close(page)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('x'.repeat(81))
  await saved(page)
  await popup(page)
  expect(sends).toBe(1)
  await page.getByRole('button', { name: 'Check status', exact: true }).click()
  await expect(page.getByText('Ready to claim — last checked', { exact: true })).toBeVisible()
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
  await cancel(page); await expect(page.getByText('Offer cancelled', { exact: true })).toBeVisible()
})

test('dirty drafts and stale server versions cannot silently generate a different snapshot', async ({ page, context }) => {
  await signup(page)
  const path = await create(page, 'Versioned text')
  let release: () => void = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  await page.route('**/rest/v1/rpc/save_script', async route => { await waiting; await route.continue() })
  await page.getByLabel('Text description', { exact: true }).fill('Still saving')
  await expect(trigger(page)).toBeDisabled()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  release(); await page.unrouteAll({ behavior: 'wait' }); await saved(page)
  const other = await context.newPage(); await other.goto(path); await saved(other)
  await other.getByLabel('Text description', { exact: true }).fill('Saved elsewhere'); await saved(other); await other.close()
  await popup(page)
  await expect(page.getByRole('alert')).toContainText('saved text changed')
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
})

test('expiry clears the popup QR and sign-out clears all private offer metadata', async ({ page }) => {
  const email = await signup(page); await create(page, 'Private QR title'); await issue(page)
  await page.clock.setFixedTime(new Date(Date.now() + 601_000))
  await expect(page.getByText('Receive window expired', { exact: true })).toBeVisible()
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
  await page.clock.setFixedTime(new Date()); await close(page)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  await expect(page.getByText('Private QR title', { exact: true })).toHaveCount(0)
  await signIn(page, email)
  await page.getByRole('link', { name: /^Private QR title/ }).click(); await issue(page)
  await expect(page.getByText('Receive window expired', { exact: true })).toHaveCount(0)
  await close(page); await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  await expect(trigger(page)).toHaveCount(0)
})

test('late issuance cannot survive logout or restore its QR on another sign-in', async ({ page }) => {
  const email = await signup(page); await create(page, 'Late private offer')
  let release: () => void = () => {}; let entered: () => void = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve }); const started = new Promise<void>(resolve => { entered = resolve })
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') { await route.continue(); return }
    const response = await route.fetch(); entered(); await waiting
    await route.fulfill({ response }).catch(() => {}); await response.dispose()
  })
  await popup(page); await started; await close(page)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  release(); await page.unrouteAll({ behavior: 'wait' }); await signIn(page, email)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('canvas.session-qr')).toHaveCount(0)
})

test('different texts cannot expose or reuse one another pending QR offers', async ({ page }) => {
  await signup(page); const a = await create(page, 'Text A'); await issue(page)
  const payloadA = await decode(page); await close(page)
  const b = await create(page, 'Text B'); await issue(page)
  await expect(page.getByRole('dialog')).not.toContainText('Text A')
  const payloadB = await decode(page)
  expect(offerQrIdentity(payloadA) !== offerQrIdentity(payloadB)).toBe(true)
  const client = new OfferClaimClient(options)
  try {
    const first = await client.claim(payloadA); const second = await client.claim(payloadB)
    expect(first.script?.id === a.split('/').at(-1)).toBe(true)
    expect(second.script?.id === b.split('/').at(-1)).toBe(true)
    first.end(); second.end()
  } finally { client.close() }
})

test('a different verified account cannot manage another text offer', async ({ page }) => {
  await signup(page); await create(page, 'Owner-only offer'); await issue(page)
  const id = offerQrIdentity(await decode(page)); await close(page)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await signup(page)
  const status = await page.evaluate(async ({ id, key }) => {
    const sessionKey = Object.keys(localStorage).find(name => name.startsWith('oculyr.studio.auth.') && !name.endsWith('code-verifier'))!
    const token = (JSON.parse(localStorage.getItem(sessionKey)!) as { access_token: string }).access_token
    return (await fetch(`http://127.0.0.1:55321/functions/v1/connect-account/offers/${id}/cancel`, {
      method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
    })).status
  }, { id, key: options.publishableKey })
  expect(status).toBe(404)
})

test('real capacity cooldown survives editor and Settings navigation without cross-text generation', async ({ page }) => {
  test.setTimeout(150_000)
  await signup(page)
  for (let index = 0; index < 5; index++) {
    await create(page, `Capacity text ${index}`); await issue(page); await close(page)
  }
  await create(page, 'Capacity limit')
  const response = page.waitForResponse(result => result.url().endsWith('/connect-account/offers') && result.request().method() === 'POST')
  await popup(page); expect((await response).status()).toBe(429)
  await expect(page.getByText(/Session cooldown: \d+ seconds remaining/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Generate new QR code', exact: true })).toBeDisabled()
  await close(page); await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(trigger(page)).toHaveCount(0)
  await page.goBack(); await popup(page)
  await expect(page.getByText(/Session cooldown: \d+ seconds remaining/)).toBeVisible()
})
