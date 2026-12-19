import { capture, expect, test } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'

for (const width of [600, 390]) {
  test(`startup credits remain visible at ${width}px until the real app is ready`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 600 ? 600 : 844 })
    let release = () => {}
    let fontRequests = 0
    page.on('request', request => { if (request.url().endsWith('.woff2')) fontRequests++ })
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route('**/assets/mount-app-*.js', async route => {
      await held
      await route.continue().catch(() => {})
    })
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' })
      const loading = page.getByLabel('Oculyr Live loading', { exact: true })
      const credit = loading.getByRole('link', { name: 'Aadar Gupta website (opens in a new tab)', exact: true })
      await expect(loading).toBeVisible()
      expect(await page.locator('style[data-oculyr-startup]').textContent()).toContain('.live-startup')
      expect(await page.locator('link[rel="stylesheet"][href*="/assets/index-"]').count()).toBe(0)
      const preloads = await page.locator('link[rel="modulepreload"]').evaluateAll(elements =>
        elements.map(element => element.getAttribute('href') ?? ''))
      expect(preloads.some(path => /mount-app-[^/]+\.js$/.test(path))).toBe(true)
      expect(preloads.some(path => /Settings|Timing|Performance|Bpm|woff2/.test(path))).toBe(false)
      await expect(page.locator('link[rel="preload"][as="style"][href*="/assets/mount-app-"]')).toHaveCount(1)
      expect(fontRequests).toBe(0)
      await expect(loading).toContainText('Created by: Aadar Gupta')
      await expect(credit).toHaveAttribute('href', 'https://aadargupta.com')
      await expect(credit).toHaveAttribute('target', '_blank')
      await expect(credit).toHaveAttribute('rel', 'noopener noreferrer')
      await expect(credit).toHaveAttribute('referrerpolicy', 'no-referrer')
      await credit.focus()
      await expect(credit).toBeFocused()
      await expect(credit).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
      await capture(page, info.outputPath(`startup-credit-${width}.png`))
      release()
      await expect(page.getByRole('button', { name: 'Connect glasses', exact: true })).toBeFocused()
      await expect(loading).toHaveCount(0)
    } finally {
      release()
      await page.unrouteAll({ behavior: 'wait' })
    }
  })
}

test('the startup shell starts one real fixture session before the Toolkit loads and hands it over', async ({ page }) => {
  let release = () => {}
  let starts = 0
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/mount-app-*.js', async route => {
    await held
    await route.continue().catch(() => {})
  })
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/connect/glasses/pairings')) starts++
  })
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const earlyStart = page.getByRole('button', { name: 'Connect glasses while Live loads' })
    await expect(earlyStart).toBeFocused()
    expect(starts).toBe(0)
    await page.keyboard.down('Enter')
    await page.keyboard.down('Enter')
    await page.keyboard.up('Enter')
    const copy = page.getByRole('button', { name: 'Copy session code', exact: true })
    await expect(copy).toHaveText(/^[A-Z2-9]{3} [A-Z2-9]{3} [A-Z2-9]{3}$/)
    const code = await copy.innerText()
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) },
      })
    })
    await copy.press('Enter')
    await expect(page.getByRole('status')).toHaveText('Clipboard unavailable. Enter the code in Studio.')
    await expect(copy).toHaveText(code)
    expect(starts).toBe(1)
    release()
    await expect(page.getByTestId('glasses-code')).toHaveText(code)
    expect(starts).toBe(1)
    await page.getByRole('button', { name: 'Cancel connection', exact: true }).press('Enter')
    await expect(page.getByTestId('glasses-code')).toHaveCount(0)
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('a delayed local font cannot block D-pad session creation or ending', async ({ page }) => {
  let release = () => {}; let starts = 0; let fontRequests = 0
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/*.woff2', async route => {
    fontRequests++
    await held
    await route.continue().catch(() => {})
  })
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/connect/glasses/pairings')) starts++
  })
  try {
    await page.goto('/')
    const start = page.getByRole('button', { name: 'Connect glasses', exact: true })
    await expect(start).toBeFocused()
    await expect(start).toBeEnabled()
    expect(fontRequests).toBe(0)
    await start.press('Enter')
    await expect(page.getByTestId('glasses-code')).toBeVisible()
    await expect.poll(() => fontRequests).toBe(1)
    expect(starts).toBe(1)
    await page.getByRole('button', { name: 'Cancel connection', exact: true }).press('Enter')
    await expect(page.getByTestId('glasses-code')).toHaveCount(0)
    await expect(start).toBeFocused()
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
})

test('the handoff transport loads only on Start and ending during its download never creates a session', async ({ page }) => {
  let release = () => {}; let starts = 0; let downloads = 0
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/receive-client-*.js', async route => {
    downloads++; await held
    await route.continue().catch(() => {})
  })
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/connect/handoffs')) starts++
  })
  try {
    await page.goto('/receive')
    const start = page.getByRole('button', { name: 'Start session', exact: true })
    await expect(start).toBeFocused()
    expect(downloads).toBe(0)
    await start.press('Enter')
    await expect.poll(() => downloads).toBe(1)
    await expect(page.getByRole('heading', { name: 'Starting session…', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'End session', exact: true }).press('Enter')
    await expect(start).toBeFocused()
    release(); await page.unrouteAll({ behavior: 'wait' })
    await page.waitForLoadState('networkidle')
    expect(starts).toBe(0)
    await expect(page.getByTestId('session-code')).toHaveCount(0)
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
})
