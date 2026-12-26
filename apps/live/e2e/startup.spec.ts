import { expect, headerAction, noOverflow, receiveSample, selectSyncMode, test } from './fixtures.js'

test.describe('nonblocking startup', () => {
  test.use({ serviceWorkers: 'block' })

  test('initial HTML and the mounted library keep default input mode while the app bundle is delayed', async ({ page }) => {
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route('**/assets/mount-app-*.js', async route => {
      await held
      await route.continue()
    })
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' })
      expect(await page.locator('style[data-oculyr-startup]').textContent()).toContain('touch-action: auto')
      await expect(page.locator('body')).toHaveCSS('touch-action', 'auto')
      await expect(page.getByRole('banner')).toHaveCount(0)
      release()
      await expect(page.getByRole('banner')).toBeVisible()
      await expect(page.locator('body')).toHaveCSS('touch-action', 'auto')
      await expect(page.getByRole('button', { name: 'Connect glasses', exact: true })).toBeFocused()
    } finally { release() }
  })

  test('receiving and playback stay usable while the local font is delayed', async ({ page }) => {
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    let fontRequested = false
    await page.route('**/*.woff2', async route => {
      fontRequested = true
      await held
      await route.continue()
    })
    try {
      await receiveSample(page)
      await expect.poll(() => fontRequested).toBe(true)
      await selectSyncMode(page, 'Manual')
      await expect(page.getByTestId('current-cue')).toHaveText('Find your rhythm.')
      await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
      await expect(page.getByTestId('current-cue')).toHaveText('Pause')
      release()
      await expect.poll(() => page.evaluate(() => document.fonts.check('32px "Noto Sans"'))).toBe(true)
      await expect(page.getByTestId('current-cue').locator('[data-truncated]')).toHaveAttribute('data-truncated', 'false')
      await noOverflow(page)
    } finally { release() }
  })

  test('a rejected explicit font load does not replace the app with an asset error', async ({ page }) => {
    await page.addInitScript(() => {
      const load = FontFace.prototype.load
      FontFace.prototype.load = function () {
        return this.family === 'Noto Sans' ? Promise.reject(new Error('Synthetic font failure')) : load.call(this)
      }
    })
    await page.goto('/receive')
    const start = page.getByRole('button', { name: 'Start session', exact: true })
    await expect(start).toBeFocused()
    await start.press('Enter')
    await expect(page.getByTestId('session-code')).toBeVisible()
    await noOverflow(page)
  })

  test('Settings code loads only on navigation and receives focus after a slow download', async ({ page }) => {
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    let requests = 0
    await page.route('**/assets/SettingsPage-*.js', async route => {
      requests++
      await held
      await route.continue()
    })
    try {
      await page.goto('/receive')
      await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeFocused()
      expect(requests).toBe(0)
      await headerAction(page, 'Settings')
      await expect(page.getByRole('status')).toHaveText('Loading screen…')
      expect(requests).toBe(1)
      await expect(page.getByRole('banner')).toBeVisible()
      await page.waitForTimeout(800)
      release()
      await expect(page.getByRole('button', { name: /^Surroundings\b/ })).toBeFocused()
      await noOverflow(page)
      await page.goBack()
      await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeVisible()
    } finally { release() }
  })
})
