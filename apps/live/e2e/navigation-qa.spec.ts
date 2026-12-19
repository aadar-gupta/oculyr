import { expect, headerAction, openTiming, pressButton, test } from './fixtures.js'

test('declares exactly one device-width viewport and caps the app at 600 square in a desktop browser', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/receive')
  const viewport = page.locator('meta[name="viewport"]')
  await expect(viewport).toHaveCount(1)
  await expect(viewport).toHaveAttribute('content', 'width=device-width, initial-scale=1.0')
  await expect.poll(() => page.locator('.live-frame').boundingBox()).toEqual({
    x: 340, y: 100, width: 600, height: 600,
  })
})

test('Settings adds a same-origin history entry and browser Back and Forward restore its screen', async ({ page }) => {
  await page.goto('/receive')
  await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeFocused()
  const before = await page.evaluate(() => ({ length: history.length, index: history.state.idx, origin: location.origin }))
  await headerAction(page, 'Settings')
  await expect(page.getByRole('region', { name: 'Display preferences' })).toBeVisible()
  expect(await page.evaluate(() => location.origin)).toBe(before.origin)
  expect(await page.evaluate(() => history.length)).toBe(before.length + 1)
  expect(await page.evaluate(() => history.state.idx)).toBe(before.index + 1)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('region', { name: 'Display preferences' })).toBeVisible()
})

test('timing Options and Advanced have URLs and browser Back restores each screen without recording field selection', async ({ page }) => {
  await openTiming(page, 'time')
  const before = await page.evaluate(() => history.state.idx)
  await pressButton(page, 'Advanced')
  await expect(page).toHaveURL(/\/timing\?view=advanced$/)
  expect(await page.evaluate(() => history.state.idx)).toBe(before + 2)
  const field = page.getByRole('textbox', { name: 'Exact seconds', exact: true })
  const current = await page.evaluate(() => history.state.idx)
  await field.fill('1.2345')
  expect(await page.evaluate(() => history.state.idx)).toBe(current)
  await page.goBack()
  await expect(page).toHaveURL(/\/timing\?view=options$/)
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/timing$/)
  await expect(page.getByRole('slider', { name: 'Duration dial' })).toBeVisible()
})
