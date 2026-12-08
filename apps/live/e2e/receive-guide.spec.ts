import { capture, expect, headerAction, noOverflow, pressButton, receiveSample, selectSyncMode, test } from './fixtures.js'

test('receive contacts only its shell and configured handoff origin', async ({ page }) => {
  const origins = new Set<string>()
  await page.route('**/*', async route => { origins.add(new URL(route.request().url()).origin); await route.fallback() })
  await receiveSample(page); await page.waitForLoadState('networkidle')
  expect([...origins].filter(origin => !['http://127.0.0.1:4174', 'http://127.0.0.1:55321'].includes(origin))).toEqual([])
})
test('starts only explicitly and shows a readable mixed code with no camera paste or library', async ({ page }, info) => {
  let starts = 0
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/connect/handoffs')) starts++ })
  await page.goto('/')
  const start = page.getByRole('button', { name: 'Start session', exact: true })
  await expect(start).toBeFocused()
  expect(starts).toBe(0)
  await expect(page.locator('video')).toHaveCount(0)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByText('One saved text. No account or library connection.', { exact: true })).toHaveCount(0)
  await start.press('Enter')
  await expect(page.getByTestId('session-code')).toHaveText(/^[A-Z2-9]{3} [A-Z2-9]{3} [A-Z2-9]{3}$/)
  await expect(page.getByText(/Expires at/)).toBeVisible()
  expect(starts).toBe(1)
  await noOverflow(page)
  await capture(page, info.outputPath('session-code-meta.png'))
  await page.getByRole('button', { name: 'End session', exact: true }).press('Enter')
  await expect(page.getByTestId('session-code')).toHaveCount(0)
  await expect(start).toBeFocused()
})
test('waiting status polling stops while hidden and resumes without creating another session', async ({ page }) => {
  let starts = 0; let polls = 0
  page.on('request', request => {
    if (request.method() !== 'POST') return
    if (request.url().endsWith('/connect/handoffs')) starts++
    if (/\/handoffs\/[^/]+\/poll$/.test(request.url())) polls++
  })
  await page.goto('/'); await page.getByRole('button', { name: 'Start session', exact: true }).click()
  await expect.poll(() => polls).toBeGreaterThan(0)
  const code = await page.getByTestId('session-code').innerText()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const before = polls; await page.waitForTimeout(2400); expect(polls).toBe(before)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => polls).toBeGreaterThan(before)
  expect(starts).toBe(1); await expect(page.getByTestId('session-code')).toHaveText(code)
})
test('help and Settings pause waiting reads without replacing the session code', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Start session', exact: true }).click()
  const code = await page.getByTestId('session-code').innerText()
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: 'Close help', exact: true }).click()
  await expect(page.getByTestId('session-code')).toHaveText(code)
  await headerAction(page, 'Settings'); await page.goBack()
  await expect(page.getByTestId('session-code')).toHaveText(code)
})
test('received text opens synchronization and Home ends the current session', async ({ page }) => {
  await receiveSample(page); await selectSyncMode(page, 'Manual')
  await page.getByRole('region', { name: 'Performance cues' }).press('ArrowRight')
  await headerAction(page, 'Home')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await receiveSample(page); await selectSyncMode(page, 'Manual')
  await expect(page.getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
})
test('End session drops text and Back cannot restore it', async ({ page }) => {
  await receiveSample(page); await selectSyncMode(page, 'Manual')
  await page.getByRole('region', { name: 'Performance cues' }).press('Enter'); await pressButton(page, 'End session')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
  await page.goBack(); await expect(page.getByTestId('current-cue')).toHaveCount(0)
})
test('Back to session start ends text and a retired paste URL cannot restore it', async ({ page }) => {
  await receiveSample(page); await selectSyncMode(page, 'Manual'); await page.goBack(); await page.goBack()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await page.goto('/receive/paste')
  await expect(page.getByRole('main', { name: 'Unavailable', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox')).toHaveCount(0)
})
