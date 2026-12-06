import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const test = base.extend<{ runtimeErrors: string[] }>({
  runtimeErrors: [async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await use(errors)
    expect(errors, 'No browser exceptions or console errors').toEqual([])
  }, { auto: true }],
})

async function chooseManual(page: Page) {
  await page.getByRole('radio', { name: /^Manual/ }).click()
  await expect(page.getByRole('radio', { name: /^Manual/ })).toBeChecked()
}

async function begin(page: Page, countIn = false) {
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  const toggle = page.getByRole('switch', { name: /^Count in/ })
  if (await toggle.isChecked() !== countIn) await toggle.click()
  await expect(toggle).toBeChecked({ checked: countIn })
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText(/^(Playing|Count in)/)
}

async function startManual(page: Page, id = 'first-light') {
  await page.goto(`/scripts/${id}`)
  await chooseManual(page)
  await begin(page)
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeFocused()
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => ({
    width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
    height: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight,
  }))).toEqual({
    width: page.viewportSize()!.width, scrollWidth: page.viewportSize()!.width,
    height: page.viewportSize()!.height, scrollHeight: page.viewportSize()!.height,
  })
}

async function captureSettled(page: Page, path: string) {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity)
    await Promise.all(finite.map(animation => animation.finished.catch(() => undefined)))
  })
  await page.screenshot({ path, animations: 'disabled' })
}

async function activateRailAction(page: Page, name: string, direction: 'ArrowLeft' | 'ArrowRight' = 'ArrowRight') {
  const action = page.getByRole('button', { name, exact: true })
  for (let i = 0; i < 8; i++) {
    if (await action.evaluate(element => element === document.activeElement)) break
    await page.keyboard.press(direction)
  }
  await expect(action).toBeFocused()
  await page.keyboard.press('Enter')
}

async function openHomeSettings(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL('/settings')
}

async function startFromHome(page: Page, title: string) {
  await page.getByRole('button', { name: new RegExp(`^${title}\\b`) }).click()
  await chooseManual(page)
  await begin(page)
}

test('Home has local samples, Settings and directional navigation with Back focus restoration', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Home, Local samples' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()
  await expect(page.getByRole('banner', { name: 'Oculyr Live' }).getByRole('img', { name: 'Oculyr', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^First Light\b/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('button', { name: /^Opening Notes\b/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/scripts\/opening-notes$/)
  await page.goBack()
  await expect(page.getByRole('button', { name: /^Opening Notes\b/ })).toBeFocused()
  await expectNoOverflow(page)
  await captureSettled(page, info.outputPath('home.png'))
})

test('Start opens a count-in toggle before any performance begins', async ({ page }) => {
  await page.goto('/scripts/first-light')
  await expect(page.getByRole('button', { name: 'Count in', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Display', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page).toHaveURL(/\/start$/)
  await expect(page.getByRole('switch', { name: /^Count in/ })).not.toBeChecked()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Playing')
})

test('manual mode has exactly the requested five controls and one Enter advances one cue', async ({ page }, info) => {
  await startManual(page)
  const buttons = page.getByRole('main').getByRole('button')
  expect((await buttons.allTextContents()).map(text => text.trim())).toEqual(['Previous', 'Skip', 'Next', 'Restart', 'Exit'])
  const brandBox = await page.getByRole('banner', { name: 'Oculyr Live' }).boundingBox()
  const pageBox = await page.getByRole('main').boundingBox()
  expect(brandBox!.y + brandBox!.height).toBeLessThanOrEqual(pageBox!.y)
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('current-cue')).toHaveText('Find your rhythm.')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('current-cue')).toHaveText('Pause')
  await expect(page.getByText('Cue 2 of 5', { exact: true })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('current-cue')).toHaveText('Keep your words in sight.')
  await captureSettled(page, info.outputPath('manual-performance.png'))
})

test('Skip moves two cues, Next one, and Previous one backwards', async ({ page }) => {
  await startManual(page)
  await activateRailAction(page, 'Skip', 'ArrowLeft')
  await expect(page.getByText('Cue 3 of 5', { exact: true })).toBeVisible()
  await activateRailAction(page, 'Previous', 'ArrowLeft')
  await expect(page.getByText('Cue 2 of 5', { exact: true })).toBeVisible()
  await activateRailAction(page, 'Next')
  await expect(page.getByText('Cue 3 of 5', { exact: true })).toBeVisible()
})

test('Skip beyond the last cue completes and Restart retains manual mode', async ({ page }) => {
  await startManual(page, 'opening-notes')
  await activateRailAction(page, 'Skip', 'ArrowLeft')
  await expect(page.getByText('Cue 3 of 3', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Finished')
  await expect(page.getByRole('button', { name: 'Restart', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Cue 1 of 3', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeFocused()
})

test('automatic mode only has Pause Resume, Restart and Exit, without manual navigation', async ({ page }) => {
  await page.clock.install()
  await page.goto('/scripts/first-light')
  await begin(page)
  expect((await page.getByRole('main').getByRole('button').allTextContents()).map(text => text.trim()))
    .toEqual(['Pause', 'Restart', 'Exit'])
  await page.clock.fastForward(2100)
  await expect(page.getByText('Cue 2 of 5', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.clock.fastForward(60_000)
  await expect(page.getByText('Cue 2 of 5', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await page.clock.fastForward(2100)
  await expect(page.getByText('Cue 3 of 5', { exact: true })).toBeVisible()
})

test('enabled count-in precedes automatic playback without advancing a cue early', async ({ page }) => {
  await page.clock.install()
  await page.goto('/scripts/first-light')
  await begin(page, true)
  await expect(page.getByRole('status')).toContainText('Count in')
  await page.clock.fastForward(2100)
  await expect(page.getByRole('status')).toHaveText('Playing')
  await expect(page.getByText('Cue 1 of 5', { exact: true })).toBeVisible()
})

test('count-in choices remain independent between synchronization modes', async ({ page }) => {
  await page.goto('/scripts/first-light')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('switch', { name: /^Count in/ }).click()
  await page.goBack()
  await page.getByRole('radio', { name: /^Time/ }).click()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.getByRole('switch', { name: /^Count in/ })).not.toBeChecked()
  await page.goBack()
  await page.getByRole('radio', { name: /^BPM/ }).click()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.getByRole('switch', { name: /^Count in/ })).toBeChecked()
})

test('time mode uses its four-second preset', async ({ page }) => {
  await page.clock.install()
  await page.goto('/scripts/first-light')
  await page.getByRole('radio', { name: /^Time/ }).click()
  await begin(page)
  await page.clock.fastForward(4100)
  await expect(page.getByText('Cue 2 of 5', { exact: true })).toBeVisible()
})

test('Home Settings controls three-cue layout globally', async ({ page }) => {
  await openHomeSettings(page)
  await page.getByRole('button', { name: /^Layout\b/ }).click()
  await expect(page.getByRole('button', { name: /^Layout\b/ })).toContainText('Three cues')
  await page.goBack()
  await startFromHome(page, 'First Light')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByTestId('previous-cue')).toHaveText('Find your rhythm.')
  await expect(page.getByTestId('current-cue')).toHaveText('Pause')
  await expect(page.getByTestId('upcoming-cue')).toHaveText('Keep your words in sight.')
})

test('global display preferences affect different texts without performance settings buttons', async ({ page }) => {
  await openHomeSettings(page)
  const layout = page.getByRole('button', { name: /^Layout\b/ })
  await layout.click()
  await layout.click()
  await page.getByRole('switch', { name: 'Progress', exact: true }).click()
  await page.getByRole('switch', { name: 'Cue counter', exact: true }).click()
  await page.getByRole('switch', { name: 'Timing indicator', exact: true }).click()
  await page.getByRole('button', { name: /^Text colour\b/ }).click()
  await page.goBack()
  await startFromHome(page, 'First Light')
  for (let run = 0; run < 2; run++) {
    await expect(page.getByTestId('upcoming-cue')).toHaveCount(0)
    await expect(page.getByRole('progressbar')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Display', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Use BPM|Go manual|Finish/ })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Performance cues' }).getByText('Manual', { exact: true })).toBeVisible()
    await activateRailAction(page, 'Exit')
    await expect(page).toHaveURL('/')
    if (run === 0) await startFromHome(page, 'Opening Notes')
  }
})

test('Exit ends the session and returns directly Home, not to setup', async ({ page }) => {
  await startManual(page)
  await activateRailAction(page, 'Exit')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'Home, Local samples' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^First Light\b/ })).toBeFocused()
  await startFromHome(page, 'First Light')
  await expect(page.getByText('Cue 1 of 5', { exact: true })).toBeVisible()
})

test('Back and pagehide pause automatic playback and require explicit resume', async ({ page }) => {
  await page.clock.install()
  await page.goto('/scripts/first-light')
  await begin(page)
  await page.goBack()
  await expect(page).toHaveURL(/\/scripts\/first-light$/)
  await expect(page.getByRole('radio', { name: /^BPM/ })).toBeVisible()
  await page.clock.fastForward(60_000)
  await page.goForward()
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText('Paused')
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('status')).toHaveText('Paused')
  await expect(page.getByText('Cue 1 of 5', { exact: true })).toBeVisible()
})

test('long cues wrap without document or cue-region horizontal overflow', async ({ page }, info) => {
  await startManual(page, 'long-verse')
  await expectNoOverflow(page)
  const region = page.getByRole('region', { name: 'Performance cues' })
  expect(await region.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expectNoOverflow(page)
  expect(await region.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await captureSettled(page, info.outputPath('long-cue.png'))
})

test('loaded script plays offline without cue requests', async ({ page, context }) => {
  await startManual(page)
  await page.waitForLoadState('networkidle')
  const requests: string[] = []
  page.on('request', request => {
    if (['fetch', 'xhr', 'websocket'].includes(request.resourceType())) requests.push(request.url())
  })
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByTestId('current-cue')).toHaveText('Keep your words in sight.')
  expect(requests).toEqual([])
})

test('deep links require start confirmation and unavailable scripts show an explicit state', async ({ page }) => {
  await page.goto('/scripts/first-light/perform')
  await expect(page.getByRole('switch', { name: /^Count in/ })).toBeVisible()
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await expect(page.getByTestId('current-cue')).toHaveText('Find your rhythm.')
  await page.goto('/scripts/missing')
  await expect(page.getByRole('heading', { name: 'Unavailable' })).toBeVisible()
  await expect(page.getByText('This sample is unavailable.', { exact: true })).toBeVisible()
})

test('Home, Settings, setup, start options and performance pass accessibility checks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openHomeSettings(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.goBack()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByRole('button', { name: /^First Light\b/ }).click()
  await chooseManual(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
})
