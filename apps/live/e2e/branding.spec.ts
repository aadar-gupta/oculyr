import { visitLive } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'
import { BRAND } from '@oculyr/shared-types'
import { capture, expect, headerAction, openAdvanced, openTiming, receiveSample, selectSyncMode, test } from './fixtures.js'

test('full Live branding stays visible across navigation, timing, settings and missing screens', async ({ page }, info) => {
  for (const [name, route] of [
    ['library', '/'], ['settings', '/settings'], ['methods', '/scripts/11111111-1111-4111-8111-111111111111'],
    ['bpm', '/scripts/11111111-1111-4111-8111-111111111111/bpm'], ['timing', '/scripts/11111111-1111-4111-8111-111111111111/timing'],
    ['tap', '/scripts/11111111-1111-4111-8111-111111111111/timing?input=tap'], ['missing', '/not-a-route'],
  ]) {
    await visitLive(page, route!)
    const banner = page.getByRole('banner', { name: 'Oculyr Live' })
    const logo = banner.getByRole('img', { name: 'Oculyr', exact: true })
    await expect(logo).toBeVisible()
    await expect(logo).toBeInViewport()
    await expect(logo).toHaveAttribute('src', '/oculyr-wordmark.webp')
    await expect.poll(() => logo.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(banner.getByText('Live', { exact: true })).toBeVisible()
    await expect(banner.getByRole('link', { name: 'Oculyr Live Home', exact: true })).toBeVisible()
    await expect(banner.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()
    await capture(page, info.outputPath(`branded-${name}.png`))
  }
  await openTiming(page)
  await openAdvanced(page)
  await expect(page.getByRole('banner').getByRole('img', { name: 'Oculyr', exact: true })).toBeInViewport()
  await capture(page, info.outputPath('branded-advanced.png'))
})

test('compact performance keeps the original eye and the previous/current/upcoming hierarchy', async ({ page }, info) => {
  await receiveSample(page)
  await headerAction(page, 'Settings')
  await page.getByRole('button', { name: /^Layout\b/ }).click()
  await headerAction(page, 'Home')
  await page.getByRole('button', { name: 'Open text', exact: true }).click()
  await selectSyncMode(page, 'Manual')
  const text = page.getByRole('region', { name: 'Performance cues' })
  await text.press('ArrowRight')
  await text.press('ArrowRight')
  const logo = page.getByRole('banner').getByRole('img', { name: 'Oculyr', exact: true })
  await expect(logo).toHaveAttribute('src', '/oculyr.png')
  await expect(logo).toBeInViewport()
  await expect.poll(() => logo.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(page.getByTestId('previous-cue')).toHaveText('Pause')
  await expect(page.getByTestId('current-cue')).toHaveText('Keep your words in sight.')
  await expect(page.getByTestId('upcoming-cue')).toHaveText('Let the moment carry you.')
  await expect(page.getByRole('status')).toHaveCSS('clip-path', 'inset(50%)')
  await expect(page.getByRole('progressbar', { name: /Script progress/ })).toBeInViewport()
  expect(await page.getByTestId('upcoming-cue').evaluate(element =>
    element.style.getPropertyValue('--uit-color-text-primary'))).toBe(BRAND.palette.neuralMint)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await capture(page, info.outputPath('branded-three-cue-performance.png'))
})
