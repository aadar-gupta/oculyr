import AxeBuilder from '@axe-core/playwright'
import { capture, expect, headerAction, noOverflow, selectSyncMode, test } from './fixtures.js'
import { fileURLToPath } from 'node:url'
import { approveSyntheticGlasses, enableSyntheticPagination, syntheticGlassesStarts } from './glasses-fixtures.js'

test('default Live explicitly links once, remembers only authority and browses saved folders', async ({ page }) => {
  await page.goto('/')
  const connect = page.getByRole('button', { name: 'Connect glasses', exact: true })
  await expect(connect).toBeVisible()
  await expect(page.getByText('Connect once to browse your saved files and folders.', { exact: true })).toBeVisible()
  await expect(page.getByText(/not hardware-protected/)).toBeVisible()
  await capture(page, fileURLToPath(new URL('../../../test-results/live-library-disconnected.png', import.meta.url)))
  expect(syntheticGlassesStarts(page)).toBe(0)
  await connect.click()
  await expect(page.getByTestId('glasses-code')).toHaveText('ABC 234 XYZ')
  await expect(page.getByText('In Studio, choose Connect glasses, enter this code and approve account access.', { exact: true })).toBeVisible()
  await expect(page.getByText(/Expires at .*Keep Live open while approving/)).toBeVisible()
  await expect(page.getByText(/coming|Phase 2/)).toHaveCount(0)
  await noOverflow(page)
  approveSyntheticGlasses(page)
  await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'More items', exact: true })).toHaveCount(0)
  await capture(page, fileURLToPath(new URL('../../../test-results/live-library-connected.png', import.meta.url)))
  expect(syntheticGlassesStarts(page)).toBe(1)
  const remembered = await page.evaluate(() => Object.entries(localStorage).map(([key, value]) => ({ key,
    fields: Object.keys(JSON.parse(value) as object).sort() })))
  expect(remembered).toEqual([{ key: 'oculyr.live.glasses.v1:http://127.0.0.1:55321',
    fields: ['credential', 'deviceId', 'ownerId', 'version'] }])
  await page.getByRole('button', { name: /Speeches/ }).click()
  await expect(page.getByRole('region', { name: 'Folder texts', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('button', { name: /Speeches/ })).toBeFocused()
  await page.reload()
  await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
  expect(syntheticGlassesStarts(page)).toBe(1)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await noOverflow(page)
  await page.getByRole('button', { name: 'Disconnect glasses', exact: true }).click()
  await expect(connect).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test('opening a saved text uses existing local playback and Home retains only the connection', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  approveSyntheticGlasses(page)
  const region = page.getByRole('region', { name: 'Saved library', exact: true })
  await expect(region).toBeVisible()
  const text = region.getByRole('button', { name: /Song$/ })
  await expect(text).toHaveAccessibleName('First Light Song')
  await text.click()
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', /BPM|Manual/)
  await selectSyncMode(page, 'Manual')
  await expect(page.getByTestId('current-cue')).toHaveText('Find your rhythm.')
  await headerAction(page, 'Home')
  await expect(region).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  expect(syntheticGlassesStarts(page)).toBe(1)
  await page.goBack()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
})

test('connection polling pauses while hidden without automatically creating a replacement', async ({ page }) => {
  let polls = 0
  page.on('request', request => { if (/\/glasses\/pairings\/[^/]+\/poll$/.test(request.url()) && request.method() === 'POST') polls++ })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  await expect(page.getByTestId('glasses-code')).toBeVisible()
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')) })
  const before = polls; await page.waitForTimeout(2300); expect(polls).toBe(before)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')) })
  await expect.poll(() => polls).toBeGreaterThan(before)
  expect(syntheticGlassesStarts(page)).toBe(1)
  await page.getByRole('button', { name: 'Cancel connection', exact: true }).click()
  await expect(page.getByTestId('glasses-code')).toHaveCount(0)
})

test('storage denial is visibly disclosed before continuing with a memory-only connection', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Denied', 'QuotaExceededError') }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  approveSyntheticGlasses(page)
  await expect(page.getByRole('alert')).toContainText('open app only')
  await page.getByRole('button', { name: 'Open library', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test('paginated folders and texts remain reachable in narrow and wide layouts', async ({ page }) => {
  await page.goto('/')
  enableSyntheticPagination(page)
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  approveSyntheticGlasses(page)
  const list = page.getByRole('region', { name: 'Saved library', exact: true })
  await expect(list).toBeVisible()
  const more = page.getByRole('button', { name: 'More items', exact: true })
  await more.click()
  await expect(list.getByRole('button', { name: 'Talks Folder', exact: true })).toBeVisible()
  await expect(more).toBeEnabled()
  await more.press('Enter')
  await expect(more).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Refresh library', exact: true })).toBeFocused()
  await expect(list.getByRole('button')).toHaveCount(4)
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await noOverflow(page)
    const first = list.getByRole('button').first()
    await first.focus()
    await expect(first).toBeInViewport({ ratio: 1 })
    if (width === 320) await capture(page, fileURLToPath(new URL('../../../test-results/live-library-narrow.png', import.meta.url)))
  }
})

test('an empty saved library explains Save and refresh without starting a new connection', async ({ page }) => {
  for (const kind of ['folders', 'texts']) {
    await page.route(`http://127.0.0.1:55321/functions/v1/connect/glasses/${kind}`, async route => {
      if (route.request().method() !== 'POST') { await route.fallback(); return }
      await route.fulfill({ headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4174' },
        json: { items: [], nextCursor: null } })
    })
  }
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  approveSyntheticGlasses(page)
  await expect(page.getByText('Your saved library is empty.', { exact: true })).toBeVisible()
  await expect(page.getByText('Save a text in Studio, then refresh here. Unsaved drafts won’t appear.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'More items', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Refresh library', exact: true }).press('Enter')
  await expect(page.getByText('Your saved library is empty.', { exact: true })).toBeVisible()
  expect(syntheticGlassesStarts(page)).toBe(1)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await noOverflow(page)
})

test.describe('remembered connection recovery', () => {
  test.use({ expectedGlassesRestoreFailure: true })
  test('a failed remembered restore offers retry without automatically pairing again', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
    approveSyntheticGlasses(page)
    await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
    let unavailable = true
    await page.route('http://127.0.0.1:55321/functions/v1/connect/glasses/device', async route => {
      if (!unavailable || route.request().method() !== 'POST') { await route.fallback(); return }
      await route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4174' },
        json: { error: 'unavailable' } })
    })
    await page.reload()
    await expect(page.getByRole('button', { name: 'Retry connection', exact: true })).toBeVisible()
    await expect(page.getByText('Retry your remembered connection, or disconnect to start over.', { exact: true })).toBeVisible()
    await expect(page.getByRole('alert')).toBeVisible()
    expect(syntheticGlassesStarts(page)).toBe(1)
    unavailable = false
    await page.getByRole('button', { name: 'Retry connection', exact: true }).press('Enter')
    await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
    expect(syntheticGlassesStarts(page)).toBe(1)
  })
})
