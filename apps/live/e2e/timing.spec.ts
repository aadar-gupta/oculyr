import { advancedField } from './fixtures.js'
import { visitLive } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'
import {
  test, expect, capture, launch, openAdvanced, adjustDial,
  openTiming, pressButton, railAction, setExact,
} from './fixtures.js'

test('BPM directional adjustment replaces increment buttons and moves one step per input', async ({ page }) => {
  await openTiming(page)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^(?:[+-](?:1|10)|Increase|Decrease)/ })).toHaveCount(0)
  await adjustDial(page, 10)
  await expect(page.getByRole('heading', { name: '130 BPM', exact: true })).toBeVisible()
  await adjustDial(page, -1)
  await expect(page.getByRole('heading', { name: '129 BPM', exact: true })).toBeVisible()
  await adjustDial(page, -10)
  await expect(page.getByRole('heading', { name: '119 BPM', exact: true })).toBeVisible()
})

for (const [value, adjustment, boundary] of [['5', -10, 1], ['295', 10, 300]] as const) {
  test(`BPM directional adjustment clamps at ${boundary} without wrapping`, async ({ page }, info) => {
    await openTiming(page)
    await setExact(page, value)
    await adjustDial(page, adjustment)
    await expect(page.getByRole('heading', { name: `${boundary} BPM`, exact: true })).toBeVisible()
    await pressButton(page, 'Options')
    await expect(page.getByRole('button', { name: /^(?:[+-](?:1|10)|Increase|Decrease)/ })).toHaveCount(0)
    await pressButton(page, 'Done')
    await capture(page, info.outputPath(`bpm-dial-${boundary}.png`))
  })
}

test('focused Select confirms timing without a permanent strip of action buttons', async ({ page }) => {
  await openTiming(page)
  const options = page.getByRole('button', { name: 'Options', exact: true })
  await expect(options).toBeInViewport()
  await expect(page.getByRole('button', { name: /^(Continue|-10|-1|\+1|\+10|Advanced)$/ })).toHaveCount(0)
  const bounds = await options.boundingBox()
  const viewport = page.viewportSize()!
  expect(bounds!.x).toBeGreaterThanOrEqual(-0.01)
  expect(bounds!.y).toBeGreaterThanOrEqual(-0.01)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 0.01)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 0.01)
  await launch(page)
  await expect(page.getByTestId('current-cue')).toHaveText('Find your rhythm.')
  await expect(page.getByRole('button', { name: 'Begin', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Use once', exact: true })).toHaveCount(0)
})

test('time adjustment retains decimal values and progresses through standard minute stops', async ({ page }) => {
  await openTiming(page, 'time')
  await setExact(page, '59')
  await page.getByRole('slider').press('ArrowRight')
  await expect(page.getByRole('heading', { name: '1 minute', exact: true })).toBeVisible()
  await page.getByRole('slider').press('ArrowRight')
  await expect(page.getByRole('heading', { name: '2 minutes', exact: true })).toBeVisible()
  await setExact(page, '600')
  await page.getByRole('slider').press('ArrowRight')
  await expect(page.getByRole('heading', { name: '10 minutes', exact: true })).toBeVisible()
  await pressButton(page, 'Options')
  await expect(page.getByRole('button', { name: /^(?:[+-](?:1|10)|Increase|Decrease)/ })).toHaveCount(0)
  await pressButton(page, 'Done')
  await setExact(page, '1.2345')
  await openAdvanced(page)
  await expect(page.getByRole('textbox', { name: 'Exact seconds', exact: true })).toHaveValue('1.2345')
})

test('advanced fields round BPM and preserve fractional beats without Save default', async ({ page }) => {
  await openTiming(page)
  await openAdvanced(page)
  await page.getByRole('textbox', { name: 'Exact BPM', exact: true }).fill('90.5')
  await (await advancedField(page, 'Beats per cue')).fill('0.5')
  await expect(page.getByText('BEATS PER CUE', { exact: true })).toBeVisible()
  await advancedField(page, 'Start offset in seconds')
  await expect(page.getByText('START OFFSET IN SECONDS', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save default', exact: true })).toHaveCount(0)
  await pressButton(page, 'Apply options')
  await expect(page.getByRole('heading', { name: '91 BPM', exact: true })).toBeVisible()
  await openAdvanced(page)
  await expect((await advancedField(page, 'Beats per cue'))).toHaveValue('0.5')
})

test('timing adjustments are discarded by End session and never saved in browser storage', async ({ page }) => {
  await openTiming(page)
  await setExact(page, '101')
  await launch(page)
  await railAction(page, 'End session')
  await openTiming(page)
  await expect(page.getByRole('heading', { name: '120 BPM', exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('oculyr.live.sample-presets.v1'))).toBeNull()
  await openTiming(page, 'time')
  await setExact(page, '1.2345')
  await launch(page)
  await railAction(page, 'End session')
  await openTiming(page, 'time')
  await expect(page.getByRole('heading', { name: '4 seconds', exact: true })).toBeVisible()
})

test('invalid values and offsets are rejected without losing the editable fields', async ({ page }) => {
  await openTiming(page)
  await openAdvanced(page)
  await page.getByRole('textbox', { name: 'Exact BPM', exact: true }).fill('301')
  await pressButton(page, 'Apply options')
  await expect(page.getByRole('status')).toContainText('BPM must be between 1 and 300.')
  await page.getByRole('textbox', { name: 'Exact BPM', exact: true }).fill('120')
  await (await advancedField(page, 'Start offset in seconds')).fill('99999')
  await pressButton(page, 'Apply options')
  await expect(page.getByRole('status')).toContainText('Start offset must be inside this text.')
  await pressButton(page, 'Cancel')
  await expect(page.getByRole('slider')).toBeFocused()
})

test('tap average displays whole BPM, requires four taps and Confirm opens lyrics', async ({ page }) => {
  await page.clock.install()
  await openTiming(page, 'bpm', true)
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.keyboard.press('Enter')
  for (let i = 0; i < 2; i++) {
    await page.clock.runFor(508)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled()
  await page.clock.runFor(508)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: '118 BPM', exact: true })).toBeVisible()
  await railAction(page, 'Confirm')
  await page.clock.runFor(1000)
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByTestId('performance-surface')).toBeVisible()
})

test('Tap Sync starts with the manual BPM and restores it on reset', async ({ page }) => {
  await openTiming(page, 'bpm')
  await page.getByRole('slider').press('ArrowRight')
  await pressButton(page, 'Tap sync')
  const preset = page.getByRole('heading', { name: '121 BPM', exact: true })
  await expect(preset).toBeVisible()
  await expect(page.getByText(/Measuring|taps? measured/i)).toHaveCount(0)
  await page.getByRole('button', { name: 'Tap', exact: true }).press('Enter')
  await expect(preset).toBeVisible()
  await railAction(page, 'Reset')
  await expect(preset).toBeVisible()
})

test('tap measurement can be fine-tuned manually before continuing', async ({ page }) => {
  await page.clock.install()
  await openTiming(page, 'bpm', true)
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.keyboard.press('Enter')
  for (let i = 0; i < 3; i++) {
    await page.clock.runFor(500)
    await page.keyboard.press('Enter')
  }
  await railAction(page, 'Adjust manually')
  await page.clock.runFor(1000)
  await page.getByRole('slider').press('ArrowRight')
  await expect(page.getByRole('heading', { name: '121 BPM', exact: true })).toBeVisible()
})

test('time taps allow several-minute intervals and retain out-of-range feedback', async ({ page }) => {
  await page.clock.install()
  await openTiming(page, 'time')
  await pressButton(page, 'Tap sync')
  await expect(page.getByRole('button', { name: 'Tap', exact: true })).toBeFocused()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.keyboard.press('Enter')
  for (let i = 0; i < 3; i++) {
    await page.clock.fastForward(120_000)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('heading', { name: '2 minutes', exact: true })).toBeVisible()
  await railAction(page, 'Reset')
  await railAction(page, 'Tap', 'ArrowLeft')
  for (let i = 0; i < 3; i++) {
    await page.clock.runFor(500)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByText(/Below permitted range/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled()
})

test('received timing and playback do not require Web Storage', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException('Denied', 'SecurityError') }
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  })
  await openTiming(page)
  await setExact(page, '99')
  await openAdvanced(page)
  await expect(page.getByRole('button', { name: 'Save default', exact: true })).toHaveCount(0)
  await pressButton(page, 'Apply options')
  await launch(page)
  await expect(page.getByTestId('current-cue')).toBeVisible()
})

test('offline shell cold-loads receive but cannot restore a lost private session', async ({ page, context }) => {
  await visitLive(page, '/receive')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  await page.goto('/receive')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open text', exact: true })).toHaveCount(0)
  await page.goto('/scripts/11111111-1111-4111-8111-111111111111')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: 'New session' })).toHaveCount(0)
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
})

for (const surface of ['timing', 'advanced', 'tap'] as const) {
  test(`${surface} timing surface passes accessibility checks`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openTiming(page)
    if (surface !== 'timing') {
      await openAdvanced(page)
      if (surface === 'tap') {
        await pressButton(page, 'Cancel')
        await pressButton(page, 'Tap sync')
        await expect(page.getByRole('button', { name: 'Tap', exact: true })).toBeFocused()
      }
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  })
}
