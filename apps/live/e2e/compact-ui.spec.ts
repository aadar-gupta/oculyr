import type { Page } from '@playwright/test'
import {
  advancedField, capture, expect, headerAction, LONG_ID, noOverflow, openAdvanced,
  openTiming, pressButton, receiveSample, sampleScript, selectSyncMode, setExact, test,
} from './fixtures.js'

async function noInternalScrolling(page: Page) {
  await noOverflow(page)
  for (const region of await page.getByRole('region').all()) {
    if (!await region.isVisible()) continue
    await expect.poll(() => region.evaluate(element =>
      element.scrollWidth === element.clientWidth && element.scrollHeight === element.clientHeight,
    )).toBe(true)
  }
}

test('the Meta display fills its 600 square viewport without scrolling or scaling controls', async ({ page }, info) => {
  await page.goto('/receive')
  await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeFocused()
  await noInternalScrolling(page)
  const frame = (await page.locator('.live-frame').boundingBox())!
  expect(frame).toEqual({ x: 0, y: 0, width: 600, height: 600 })
  await capture(page, info.outputPath('session-meta-600.png'))
})

test('overflow keeps the actual Unicode cue with ellipsis and recovers when more space is available', async ({ page }, info) => {
  const text = 'W'.repeat(50) + '界'.repeat(20) + '🙂'.repeat(10)
  const source = sampleScript(LONG_ID)
  await receiveSample(page, LONG_ID, { cues: source.cues.map(cue => ({ ...cue, text })) })
  await selectSyncMode(page, 'Manual')
  const stress = await page.addStyleTag({ content: '.fitted-cue { inline-size: 25%; block-size: 3lh; max-block-size: 100%; }' })
  const current = page.getByTestId('current-cue')
  await expect(current.locator('[data-truncated]')).toHaveAttribute('data-truncated', 'true')
  await expect(current).toHaveText(text)
  await expect(page.getByText(/Cannot fit|Use Single cue layout/)).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('Playing')
  await expect.poll(() => current.getByRole('heading').evaluate(element => {
    const style = getComputedStyle(element)
    return style.display === 'flow-root' || style.display === '-webkit-box'
      ? Number(style.webkitLineClamp) >= 1 && style.overflow === 'hidden' : false
  })).toBe(true)
  await capture(page, info.outputPath('unicode-cue-ellipsis.png'))
  await page.evaluate(() => document.fonts.dispatchEvent(new Event('loadingdone')))
  await expect(current.locator('[data-truncated]')).toHaveAttribute('data-truncated', 'true')
  await expect(current).toHaveText(text)
  await stress.evaluate(element => (element as HTMLStyleElement).remove())
  await expect(current.locator('[data-truncated]')).toHaveAttribute('data-truncated', 'false')
  await expect(current).toHaveText(text)
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await expect(current).toHaveText(text)
  await expect(page.getByRole('status')).toHaveText('Playing')
  await noInternalScrolling(page)
})

for (const mode of ['bpm', 'time'] as const) {
  test(`${mode} tap feedback and duplicate-input errors fit without scrolling`, async ({ page }, info) => {
    await page.clock.install()
    await openTiming(page, mode, true)
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
    const tap = page.getByRole('button', { name: 'Tap', exact: true })
    for (let index = 0; index < 4; index++) {
      if (index) await page.clock.runFor(mode === 'bpm' ? 100 : 500)
      await tap.press('Enter')
    }
    await expect(page.getByText(mode === 'bpm' ? /Above permitted range/ : /Below permitted range/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled()
    await noInternalScrolling(page)
    await tap.press('Enter')
    await expect(page.getByRole('status')).toContainText('Tap not counted')
    await noInternalScrolling(page)
    await capture(page, info.outputPath(`compact-tap-${mode}-boundary.png`))
  })
}

test('maximum accepted Latin CJK and emoji cues fit without tiny text or reading scroll', async ({ page }, info) => {
  const text = ['W'.repeat(80), '界'.repeat(80), '🙂'.repeat(80)]
  const source = sampleScript(LONG_ID)
  await receiveSample(page, LONG_ID, { cues: source.cues.map((cue, index) => ({ ...cue, text: text[index]! })) })
  await selectSyncMode(page, 'Manual')
  for (let layout = 0; layout < 3; layout++) {
    if (layout > 0) {
      await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowLeft')
      await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowLeft')
      await headerAction(page, 'Settings')
      await page.getByRole('button', { name: /^Layout\b/ }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).press('Enter')
      await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).press('Enter')
      await page.goBack()
    }
    for (let cue = 0; cue < 3; cue++) {
      if (cue > 0) await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
      await expect(page.getByTestId('current-cue')).toHaveText(text[cue]!)
      await expect(page.getByTestId('current-cue').locator('[data-truncated]')).toHaveAttribute('data-truncated', 'false')
      await expect.poll(() => page.getByTestId('current-cue').getByRole('heading').evaluate(element =>
        Number.parseFloat(getComputedStyle(element).fontSize),
      )).toBeGreaterThanOrEqual(24)
      await expect.poll(() => page.getByTestId('current-cue').evaluate(element => {
        const viewport = element.querySelector('.fitted-cue')!
        const content = element.querySelector('.fitted-cue-content')!
        const outer = viewport.getBoundingClientRect()
        const inner = content.getBoundingClientRect()
        return viewport.clientWidth > 0 && viewport.clientHeight > 0
          && content.scrollWidth <= viewport.clientWidth
          && inner.height <= viewport.clientHeight
          && inner.left >= outer.left && inner.right <= outer.right
          && inner.top >= outer.top && inner.bottom <= outer.bottom
      })).toBe(true)
      await noInternalScrolling(page)
      await capture(page, info.outputPath(`cue-fit-${layout}-${cue}.png`))
    }
  }
})

test('settings scroll within their menu and expose all twelve settings entries', async ({ page }, info) => {
  await openTiming(page)
  await headerAction(page, 'Settings')
  const menu = page.getByRole('region', { name: 'Display preferences' })
  const rows = menu.getByRole('button').or(menu.getByRole('switch'))
  await expect(rows).toHaveCount(12)
  await expect(page.getByRole('button', { name: /settings page$/ })).toHaveCount(0)
  for (const index of [0, 11]) {
    await rows.nth(index).focus()
    await expect(rows.nth(index)).toBeInViewport({ ratio: 1 })
    await noOverflow(page)
    await expect.poll(() => menu.evaluate(element => element.scrollWidth === element.clientWidth)).toBe(true)
    await capture(page, info.outputPath(`settings-scroll-${index}.png`))
  }
})

test('every Advanced page fits the Meta display and exposes unique fields and errors', async ({ page }, info) => {
  await openTiming(page)
  await openAdvanced(page)
  for (const label of ['Exact BPM', 'Beats per cue', 'Start offset in seconds', 'Count in amount']) {
    await advancedField(page, label)
    await expect(page.getByRole('textbox')).toHaveCount(1)
    await noInternalScrolling(page)
    await capture(page, info.outputPath(`advanced-compact-${label.replaceAll(' ', '-')}.png`))
  }
  const exact = await advancedField(page, 'Exact BPM')
  await exact.fill('301')
  await pressButton(page, 'Apply options')
  await expect(page.getByRole('status')).toContainText('BPM must be between 1 and 300.')
  await noInternalScrolling(page)
  await exact.fill('120')
  await pressButton(page, 'Apply options')
  await expect(page.getByRole('slider')).toBeFocused()
  await noInternalScrolling(page)
})

test('decimal and maximum durations fit the Meta display without scrolling', async ({ page }) => {
  await openTiming(page, 'time')
  for (const seconds of ['1.2345', '599.999', '600']) {
    await setExact(page, seconds)
    await noInternalScrolling(page)
  }
})
