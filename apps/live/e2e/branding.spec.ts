import { visitLive } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'
import { BRAND } from '@oculyr/shared-types'
import type { Page } from '@playwright/test'
import { capture, expect, headerAction, noOverflow, openAdvanced, openTiming, receiveSample, selectSyncMode, test } from './fixtures.js'

async function adjacentIdentity(page: Page) {
  const banner = page.getByRole('banner', { name: 'Oculyr Live' })
  const logo = banner.getByRole('img', { name: 'Oculyr', exact: true })
  const label = banner.getByText('Live', { exact: true })
  await expect(logo).toBeInViewport({ ratio: 1 })
  await expect(label).toBeInViewport({ ratio: 1 })
  const gap = await banner.locator('.live-identity-content').evaluate(element => Number.parseFloat(getComputedStyle(element).columnGap))
  await expect.poll(async () => {
    const image = await logo.boundingBox()
    const text = await label.boundingBox()
    if (!image || !text) return false
    return Math.abs(text.x - image.x - image.width - gap) < 1
      && Math.abs(text.y + text.height / 2 - image.y - image.height / 2) < 1
  }).toBe(true)
}

for (const [name, route] of [
    ['library', '/'], ['settings', '/settings'], ['methods', '/scripts/11111111-1111-4111-8111-111111111111'],
    ['bpm', '/scripts/11111111-1111-4111-8111-111111111111/bpm'], ['timing', '/scripts/11111111-1111-4111-8111-111111111111/timing'],
    ['tap', '/scripts/11111111-1111-4111-8111-111111111111/timing?input=tap'], ['missing', '/not-a-route'],
  ] as const) {
  test(`full Live branding stays visible on ${name}`, async ({ page }, info) => {
    await visitLive(page, route!)
    const banner = page.getByRole('banner', { name: 'Oculyr Live' })
    const logo = banner.getByRole('img', { name: 'Oculyr', exact: true })
    await expect(logo).toBeVisible()
    await expect(logo).toBeInViewport()
    await expect(logo).toHaveAttribute('src', /^data:image\/webp;base64,/)
    await expect.poll(() => logo.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(banner.getByText('Live', { exact: true })).toBeVisible()
    await adjacentIdentity(page)
    await expect(banner.getByRole('link', { name: 'Oculyr Live Home', exact: true })).toBeVisible()
    await expect(banner.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()
    await capture(page, info.outputPath(`branded-${name}.png`))
  })
}

test('full Live branding stays visible on Advanced timing', async ({ page }, info) => {
  await openTiming(page)
  await openAdvanced(page)
  await expect(page.getByRole('banner').getByRole('img', { name: 'Oculyr', exact: true })).toBeInViewport()
  await capture(page, info.outputPath('branded-advanced.png'))
})

test('wordmark and Live label stay adjacent in Meta, desktop and narrow browser layouts', async ({ page }, info) => {
  for (const viewport of [{ width: 600, height: 600 }, { width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/receive')
    await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeFocused()
    await adjacentIdentity(page)
    await noOverflow(page)
    const label = (await page.getByRole('banner').getByText('Live', { exact: true }).boundingBox())!
    const help = (await page.getByRole('button', { name: 'Help', exact: true }).boundingBox())!
    expect(label.x + label.width).toBeLessThanOrEqual(help.x)
    await capture(page, info.outputPath(`adjacent-branding-${viewport.width}.png`))
  }
})

test('compact performance keeps the original eye and the previous/current/upcoming hierarchy', async ({ page }, info) => {
  await receiveSample(page)
  await headerAction(page, 'Settings')
  await page.getByRole('button', { name: /^Layout\b/ }).click()
  await page.goBack()
  await selectSyncMode(page, 'Manual')
  const text = page.getByRole('region', { name: 'Performance cues' })
  await text.press('ArrowRight')
  await text.press('ArrowRight')
  const logo = page.getByRole('banner').getByRole('img', { name: 'Oculyr', exact: true })
  await expect(logo).toHaveAttribute('src', /^data:image\/webp;base64,/)
  await expect(logo).toBeInViewport()
  await expect.poll(() => logo.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(page.getByTestId('previous-cue')).toHaveText('Pause')
  await expect(page.getByTestId('current-cue')).toHaveText('Keep your words in sight.')
  await expect(page.getByTestId('upcoming-cue')).toHaveText('Let the moment carry you.')
  await expect(page.getByRole('status')).toHaveCSS('clip-path', 'inset(50%)')
  await expect(page.getByRole('progressbar', { name: /Script progress/ })).toBeInViewport()
  expect(await page.getByTestId('upcoming-cue').evaluate(element =>
    getComputedStyle(element).getPropertyValue('--uit-color-text-primary').trim())).toBe(BRAND.palette.neuralMint)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await capture(page, info.outputPath('branded-three-cue-performance.png'))
})
