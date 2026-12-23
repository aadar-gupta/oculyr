import AxeBuilder from '@axe-core/playwright'
import { capture, expect, headerAction, launch, noOverflow, openTiming, test } from './fixtures.js'
import { approveSyntheticGlasses } from './glasses-fixtures.js'

for (const surroundings of ['light', 'dark'] as const) {
  test(`${surroundings} surroundings cover library, settings, Help and restored focus`, async ({ page }, info) => {
    await page.goto('/')
    const toggle = page.getByRole('button', { name: 'Dark surroundings', exact: true })
    if (surroundings === 'dark') await toggle.press('Enter')
    const app = page.locator('.live-app')
    await expect(page.locator('.live-display')).toHaveAttribute('data-surroundings', surroundings)
    await expect(app).toHaveCSS('background-color', 'rgb(0, 0, 0)')
    await page.getByRole('button', { name: 'Connect glasses', exact: true }).press('Enter')
    approveSyntheticGlasses(page)
    const list = page.getByRole('region', { name: 'Saved library', exact: true })
    await expect(list).toBeVisible()
    await expect.poll(async () => {
      const settings = await page.getByRole('button', { name: 'Settings', exact: true }).boundingBox()
      const header = await page.getByRole('banner').evaluate(element => ({
        right: element.getBoundingClientRect().right,
        padding: Number.parseFloat(getComputedStyle(element).paddingInlineEnd),
      }))
      return settings !== null && settings.x + settings.width <= header.right - header.padding
    }).toBe(true)
    const folder = list.getByRole('button', { name: 'Speeches Folder', exact: true })
    await folder.focus()
    await capture(page, info.outputPath(`${surroundings}-library.png`))
    await folder.press('Enter')
    await expect(page.getByRole('region', { name: 'Folder texts', exact: true })).toBeVisible()
    await page.goBack()
    await expect(folder).toBeFocused()
    await headerAction(page, 'Settings')
    const layout = page.getByRole('button', { name: /^Layout\b/ })
    await expect(layout).toBeFocused()
    await expect(page.locator('.live-display')).toHaveAttribute('data-surroundings', surroundings)
    const before = await layout.innerText()
    await layout.press('Enter')
    await expect(layout).not.toHaveText(before)
    await expect(layout).toBeFocused()
    await capture(page, info.outputPath(`${surroundings}-settings.png`))
    await page.getByRole('button', { name: 'Help', exact: true }).press('Enter')
    const help = page.getByRole('dialog')
    await expect(help).toBeVisible()
    const primary = await app.evaluate(element => getComputedStyle(element).getPropertyValue('--uit-color-text-primary').trim())
    expect(await help.evaluate(element => getComputedStyle(element).getPropertyValue('--uit-color-text-primary').trim())).toBe(primary)
    await capture(page, info.outputPath(`${surroundings}-help.png`))
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeFocused()
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await layout.focus()
      await expect(layout).toBeInViewport({ ratio: 1 })
      await noOverflow(page)
    }
    await page.reload()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(await page.evaluate(() => Object.keys(sessionStorage).some(key => /theme|surroundings/.test(key)))).toBe(false)
  })

  test(`${surroundings} timing and reader retain one activation and local playback state`, async ({ page }, info) => {
    await openTiming(page)
    if (surroundings === 'dark') await page.getByRole('button', { name: 'Dark surroundings', exact: true }).press('Enter')
    const dial = page.getByRole('slider', { name: 'BPM dial', exact: true })
    await dial.focus()
    await dial.press('ArrowRight')
    await expect(dial).toHaveAttribute('aria-valuetext', '121 BPM')
    await expect(page.getByText('1 BPM', { exact: true })).toBeVisible()
    await expect(page.getByText('300 BPM', { exact: true })).toBeVisible()
    await capture(page, info.outputPath(`${surroundings}-timing.png`))
    await launch(page)
    await expect(page.locator('[data-page-transition-active]')).toHaveAttribute('data-page-transition-active', 'false')
    await expect(page.getByRole('region', { name: 'Performance cues', exact: true })).toBeFocused()
    await page.getByRole('button', { name: 'Pause playback', exact: true }).press('Enter')
    await expect(page.getByRole('status')).toHaveText('Paused')
    const cue = await page.getByTestId('current-cue').innerText()
    await expect(page.getByTestId('bpm-beat-indicator')).toBeVisible()
    await capture(page, info.outputPath(`${surroundings}-reader.png`))
    await headerAction(page, 'Settings')
    await expect(page.getByRole('button', { name: /^Layout\b/ })).toBeFocused()
    await expect(page.locator('[data-page-transition-active]')).toHaveAttribute('data-page-transition-active', 'false')
    await page.goBack()
    await expect(page.locator('[data-page-transition-active]')).toHaveAttribute('data-page-transition-active', 'false')
    await expect(page.getByTestId('current-cue')).toHaveText(cue)
    await expect(page.getByRole('status')).toHaveText('Paused')
    await expect(page.locator('.live-display')).toHaveAttribute('data-surroundings', surroundings)
    await expect(page.getByRole('button', { name: 'Resume playback', exact: true })).toBeFocused()
    await page.getByRole('region', { name: 'Performance cues', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/controls$/)
    await capture(page, info.outputPath(`${surroundings}-controls.png`))
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await noOverflow(page)
  })
}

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
    await expect(page.getByRole('button', { name: /^Layout\b/ })).toBeFocused()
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
