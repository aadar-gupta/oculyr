import { expect, headerAction, noOverflow, openTiming, pressButton, test } from './fixtures.js'

test('D-pad traversal scrolls only Settings and reaches both true list boundaries', async ({ page }) => {
  await page.goto('/receive')
  await headerAction(page, 'Settings')
  const menu = page.getByRole('region', { name: 'Display preferences' })
  const rows = menu.getByRole('button').or(menu.getByRole('switch'))
  await expect(rows).toHaveCount(12)
  await expect(rows.first()).toBeFocused()
  const firstY = (await rows.first().boundingBox())!.y
  const historyLength = await page.evaluate(() => history.length)
  const switches = await menu.getByRole('switch').evaluateAll(elements => elements.map(element => element.getAttribute('aria-checked')))
  const insideMenu = async (index: number) => {
    await expect.poll(async () => {
      const outer = await menu.boundingBox()
      const row = await rows.nth(index).boundingBox()
      return outer !== null && row !== null && row.y >= outer.y - 0.01
        && row.y + row.height <= outer.y + outer.height + 0.01
    }).toBe(true)
  }
  await insideMenu(0)
  for (let index = 1; index < 12; index++) {
    await page.keyboard.press('ArrowDown')
    await expect(rows.nth(index)).toBeFocused()
    await expect(rows.nth(index)).toBeInViewport({ ratio: 1 })
    await insideMenu(index)
  }
  await expect.poll(async () => (await rows.first().boundingBox())!.y).toBeLessThan(firstY)
  await expect.poll(() => menu.evaluate(element => element.scrollTop + element.clientHeight >= element.scrollHeight - 1)).toBe(true)
  expect(await menu.getByRole('switch').evaluateAll(elements => elements.map(element => element.getAttribute('aria-checked')))).toEqual(switches)
  for (let index = 10; index >= 0; index--) {
    await page.keyboard.press('ArrowUp')
    await expect(rows.nth(index)).toBeFocused()
    await expect(rows.nth(index)).toBeInViewport({ ratio: 1 })
    await insideMenu(index)
  }
  await expect.poll(() => menu.evaluate(element => element.scrollTop)).toBe(0)
  await expect(rows.first()).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => history.length)).toBe(historyLength)
  await expect(page.getByRole('button', { name: /settings page$/ })).toHaveCount(0)
  await noOverflow(page)
})

test('Timing Options has four directly reachable rows and no side-page buttons', async ({ page }) => {
  await openTiming(page)
  await pressButton(page, 'Options')
  const menu = page.getByRole('region', { name: 'Timing controls' })
  const rows = menu.getByRole('button')
  await expect(rows).toHaveCount(4)
  for (const [index, name] of ['Continue', 'Tap sync', 'Advanced', 'Done'].entries()) {
    if (index) await page.keyboard.press('ArrowDown')
    await expect(rows.nth(index)).toHaveAccessibleName(name)
    await expect(rows.nth(index)).toBeFocused()
    await expect(rows.nth(index)).toBeInViewport({ ratio: 1 })
  }
  await expect(page.getByRole('button', { name: /timing actions page$/ })).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('slider')).toBeFocused()
  await noOverflow(page)
})

for (const [title, path, lastHeading] of [
  ['Privacy Policy', '/privacy', 'Retention, access and correction'],
  ['Terms of Service', '/terms', 'Availability and rights'],
] as const) {
  test(`Settings opens ${title} and supports direct access and Back`, async ({ page }) => {
    await page.goto('/settings')
    const row = page.getByRole('button', { name: title, exact: true })
    await row.focus()
    await expect(row).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(path)
    await expect(page.getByRole('heading', { name: title })).toBeInViewport()
    await expect(page.getByText('Legal review draft')).toBeVisible()
    const end = page.getByRole('heading', { name: lastHeading })
    await expect(end).not.toBeInViewport()
    await end.scrollIntoViewIfNeeded()
    await expect(end).toBeInViewport()
    await noOverflow(page)
    await page.goBack()
    await expect(page).toHaveURL('/settings')
    await expect(row).toBeVisible()
    await page.goto(path)
    await expect(page.getByRole('heading', { name: title })).toBeInViewport()
  })
}
