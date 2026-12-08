import { capture, expect, test } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'

for (const width of [600, 390]) {
  test(`startup credits remain visible at ${width}px until the real app is ready`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 600 ? 600 : 844 })
    let release = () => {}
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
      await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeFocused()
      await expect(loading).toHaveCount(0)
    } finally {
      release()
      await page.unrouteAll({ behavior: 'wait' })
    }
  })
}
