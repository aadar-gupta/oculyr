import { capture, expect, headerAction, test } from './fixtures.js'

test('a deferred screen keeps the header usable and suspends its spinner while hidden', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/SettingsPage-*.js', async route => {
    await held
    await route.continue()
  })
  try {
    await page.goto('/')
    await headerAction(page, 'Settings')
    const loading = page.locator('.live-loading')
    await expect(loading).toHaveText('Loading screen…')
    await expect(page.getByRole('banner')).toBeVisible()
    await expect(loading.locator('span[aria-hidden="true"]')).toHaveCount(1)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(loading.locator('span[aria-hidden="true"]')).toHaveCount(0)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(loading.locator('span[aria-hidden="true"]')).toHaveCount(1)
    release()
    await expect(page.getByRole('button', { name: /^Surroundings\b/ })).toBeFocused()
    await expect(loading).toHaveCount(0)
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
})

for (const reducedMotion of [false, true]) {
  test(`deferred connection keeps its shell and ${reducedMotion ? 'static' : 'animated'} loading feedback`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' })
    let release = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route('**/connect/glasses/pairings', async route => {
      if (route.request().method() !== 'POST') { await route.fallback(); return }
      await held
      await route.fallback()
    })
    try {
      await page.goto('/')
      await page.getByRole('button', { name: 'Connect glasses', exact: true }).press('Enter')
      const loading = page.locator('.live-loading')
      await expect(loading).toHaveText('Creating a connection code…')
      await expect(loading.locator('span[aria-hidden="true"]')).toHaveCount(reducedMotion ? 0 : 1)
      await expect(page.getByRole('banner')).toBeVisible()
      await capture(page, info.outputPath(`loading-${reducedMotion ? 'static' : 'animated'}.png`))
      release()
      await expect(page.getByTestId('glasses-code')).toBeVisible()
      await expect(loading).toHaveCount(0)
    } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
  })
}
