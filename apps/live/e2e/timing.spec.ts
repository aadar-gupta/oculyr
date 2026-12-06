import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const test = base.extend<{ runtimeErrors: string[] }>({
  runtimeErrors: [async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await use(errors)
    expect(errors).toEqual([])
  }, { auto: true }],
})

async function openTiming(page: Page, mode: 'bpm' | 'time' = 'bpm') {
  await page.goto('/scripts/first-light')
  if (mode === 'time') await page.getByRole('radio', { name: /^Time/ }).click()
  await page.getByRole('button', { name: 'Timing', exact: true }).click()
  await expect(page.getByRole('slider')).toBeFocused()
}

async function exactValue(page: Page, value: string, mode: 'bpm' | 'time' = 'bpm') {
  const input = page.getByRole('textbox', { name: mode === 'bpm' ? 'Exact BPM' : 'Exact seconds', exact: true })
  await input.fill(value)
  await input.press('Enter')
}

async function review(page: Page) {
  const dial = page.getByRole('slider')
  await dial.focus()
  await dial.press('Enter')
  await expect(page.getByRole('button', { name: 'Use once', exact: true })).toBeFocused()
}

async function activate(page: Page, name: string, direction: 'ArrowRight' | 'ArrowLeft' = 'ArrowRight') {
  const action = page.getByRole('button', { name, exact: true })
  for (let i = 0; i < 8; i++) {
    if (await action.evaluate(element => element === document.activeElement)) break
    await page.keyboard.press(direction)
  }
  await expect(action).toBeFocused()
  await page.keyboard.press('Enter')
}

test('BPM dial moves horizontally by one without wrapping at either limit', async ({ page }, info) => {
  await openTiming(page)
  const dial = page.getByRole('slider')
  await dial.press('ArrowRight')
  await expect(page.getByRole('heading', { name: '121 BPM', exact: true })).toBeVisible()
  await dial.press('ArrowLeft')
  await expect(page.getByRole('heading', { name: '120 BPM', exact: true })).toBeVisible()
  await exactValue(page, '1')
  await dial.focus()
  await dial.press('ArrowLeft')
  await expect(page.getByRole('heading', { name: '1 BPM', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Decrease', exact: true })).toBeDisabled()
  await exactValue(page, '300')
  await dial.focus()
  await dial.press('ArrowRight')
  await expect(page.getByText('Maximum reached', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '300 BPM', exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('bpm-dial.png'), animations: 'disabled' })
})

test('time dial progresses from seconds through whole minutes and stops at ten minutes', async ({ page }) => {
  await openTiming(page, 'time')
  const dial = page.getByRole('slider')
  await exactValue(page, '59', 'time')
  await dial.focus()
  await dial.press('ArrowRight')
  await expect(page.getByRole('heading', { name: '1 minute', exact: true })).toBeVisible()
  await dial.press('ArrowRight')
  await expect(page.getByRole('heading', { name: '2 minutes', exact: true })).toBeVisible()
  await exactValue(page, '600', 'time')
  await dial.focus()
  await dial.press('ArrowRight')
  await expect(page.getByRole('heading', { name: '10 minutes', exact: true })).toBeVisible()
  await exactValue(page, '1', 'time')
  await dial.focus()
  await dial.press('ArrowLeft')
  await expect(page.getByRole('heading', { name: '1 seconds', exact: true })).toBeVisible()
})

test('decimal duration and fractional beats are not snapped and independent defaults survive reload', async ({ page }) => {
  await openTiming(page)
  await exactValue(page, '90.5')
  await page.getByRole('textbox', { name: 'Beats per cue', exact: true }).fill('0.5')
  await review(page)
  await page.getByRole('button', { name: 'Save default', exact: true }).click()
  await page.getByRole('radio', { name: /^Time/ }).click()
  await page.getByRole('button', { name: 'Timing', exact: true }).click()
  await exactValue(page, '1.2345', 'time')
  await review(page)
  await page.getByRole('button', { name: 'Save default', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('radio', { name: /^BPM/ })).toContainText('90.5 BPM')
  await expect(page.getByRole('radio', { name: /^BPM/ })).toContainText('0.5 beats per cue')
  await expect(page.getByRole('radio', { name: /^Time/ })).toContainText('1.2345 seconds per cue')
  await page.getByRole('button', { name: 'Timing', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Exact seconds', exact: true })).toHaveValue('1.2345')
})

test('Use once applies to one performance and is discarded on Exit', async ({ page }) => {
  await openTiming(page)
  await exactValue(page, '101')
  await review(page)
  await page.getByRole('button', { name: 'Use once', exact: true }).click()
  await expect(page.getByRole('radio', { name: /^BPM/ })).toContainText('101 BPM')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await activate(page, 'Exit')
  await page.getByRole('button', { name: /^First Light\b/ }).click()
  await expect(page.getByRole('radio', { name: /^BPM/ })).toContainText('120 BPM')
  await page.getByRole('button', { name: 'Timing', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Exact BPM', exact: true })).toHaveValue('120')
})

test('invalid exact values and out-of-script offsets are rejected visibly', async ({ page }) => {
  await openTiming(page)
  await exactValue(page, '301')
  await expect(page.getByRole('status')).toContainText('bpm:')
  await exactValue(page, '120')
  await page.getByRole('textbox', { name: 'Start offset in seconds', exact: true }).fill('99999')
  await page.getByRole('slider').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('startOffsetMs')
  await expect(page.getByRole('slider')).toBeVisible()
})

test('tap-to-BPM requires four taps, measures the mean, and allows fine tuning', async ({ page }) => {
  await page.clock.install()
  await openTiming(page)
  await page.getByRole('button', { name: 'Tap sync', exact: true }).click()
  const tap = page.getByRole('button', { name: 'Tap', exact: true })
  await expect(tap).toBeFocused()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.keyboard.press('Enter')
  for (let i = 0; i < 2; i++) {
    await page.clock.runFor(500)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled()
  await page.clock.runFor(500)
  await page.keyboard.press('Enter')
  await expect(page.getByText('4 taps · stable', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '120 BPM', exact: true })).toBeVisible()
  await activate(page, 'Confirm')
  await page.clock.runFor(1000)
  await expect(page.getByRole('slider')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { name: '121 BPM', exact: true })).toBeVisible()
})

test('tap-to-time allows multi-minute intervals and never clamps out-of-range measurements', async ({ page }) => {
  await page.clock.install()
  await openTiming(page, 'time')
  await page.getByRole('button', { name: 'Tap sync', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Tap', exact: true })).toBeFocused()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.keyboard.press('Enter')
  for (let i = 0; i < 3; i++) {
    await page.clock.fastForward(120_000)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('heading', { name: '2 minutes', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeEnabled()
  await activate(page, 'Reset')
  await activate(page, 'Tap', 'ArrowLeft')
  for (let i = 0; i < 3; i++) {
    await page.clock.runFor(500)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByText(/Below permitted range/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled()
})

test('denied default storage is recoverable and never reports a successful save', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  })
  await openTiming(page)
  await exactValue(page, '99')
  await review(page)
  await page.getByRole('button', { name: 'Save default', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Not saved')
  await page.getByRole('button', { name: 'Use once', exact: true }).click()
  await expect(page.getByRole('radio', { name: /^BPM/ })).toContainText('99 BPM')
  await page.reload()
  await expect(page.getByRole('radio', { name: /^BPM/ })).toContainText('120 BPM')
})

test('installed public app shell can cold-load a script offline after a controlled reload', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  await page.goto('/scripts/first-light')
  await expect(page.getByRole('radio', { name: /^Manual/ })).toBeVisible()
  await page.getByRole('radio', { name: /^Manual/ }).click()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await expect(page.getByTestId('current-cue')).toHaveText('Find your rhythm.')
})

test('timing dial, tap and confirmation surfaces pass automated accessibility checks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openTiming(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByRole('button', { name: 'Tap sync', exact: true }).click()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByRole('button', { name: 'Adjust manually', exact: true }).click()
  await review(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
})
