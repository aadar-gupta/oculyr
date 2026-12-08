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
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeFocused()
  await noInternalScrolling(page)
  const frame = (await page.locator('.live-frame').boundingBox())!
  expect(frame).toEqual({ x: 0, y: 0, width: 600, height: 600 })
  await capture(page, info.outputPath('session-meta-600.png'))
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
      await page.getByRole('region', { name: 'Performance cues' }).press('ArrowLeft')
      await page.getByRole('region', { name: 'Performance cues' }).press('ArrowLeft')
      await headerAction(page, 'Settings')
      await page.getByRole('button', { name: /^Layout\b/ }).click()
      await page.goBack()
    }
    for (let cue = 0; cue < 3; cue++) {
      if (cue > 0) await page.getByRole('region', { name: 'Performance cues' }).press('ArrowRight')
      await expect(page.getByTestId('current-cue')).toHaveText(text[cue]!)
      await expect(page.getByTestId('current-cue').locator('[data-fit-failed]')).toHaveAttribute('data-fit-failed', 'false')
      expect(await page.getByTestId('current-cue').getByRole('heading').evaluate(element =>
        Number.parseFloat(getComputedStyle(element).fontSize),
      )).toBeGreaterThanOrEqual(24)
      await noInternalScrolling(page)
      await capture(page, info.outputPath(`cue-fit-${layout}-${cue}.png`))
    }
  }
})

test('a maximum emoji cue refits below body size when the reading width shrinks', async ({ page }) => {
  const text = '🙂'.repeat(80)
  const source = sampleScript(LONG_ID)
  await receiveSample(page, LONG_ID, { cues: source.cues.map(cue => ({ ...cue, text })) })
  await selectSyncMode(page, 'Manual')
  const cue = page.getByTestId('current-cue')
  await expect(cue).toHaveText(text)
  // Exercise wider fallback glyphs without depending on the host's emoji font.
  await cue.evaluate(element => { element.style.inlineSize = '60%' })
  await expect(cue.locator('[data-fit-failed]')).toHaveAttribute('data-fit-failed', 'false')
  await expect(cue).toHaveText(text)
  await expect.poll(() => cue.getByRole('heading').evaluate(element =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  )).toBe(24)
  await expect.poll(() => cue.evaluate(element => {
    const viewport = element.querySelector('.fitted-cue')!
    const content = element.querySelector('.fitted-cue-content')!
    return content.scrollWidth <= viewport.clientWidth
      && content.getBoundingClientRect().height <= viewport.clientHeight
  })).toBe(true)
  await noInternalScrolling(page)
})

test('every settings and Advanced page fits the Meta display and exposes unique controls', async ({ page }, info) => {
  await openTiming(page)
  await headerAction(page, 'Settings')
  for (let index = 0; index < 4; index++) {
    const rows = page.getByRole('region', { name: 'Display preferences' })
    await expect(rows.getByRole('button').or(rows.getByRole('switch'))).toHaveCount(2)
    await noInternalScrolling(page)
    await capture(page, info.outputPath(`settings-compact-${index}.png`))
    if (index < 3) await page.getByRole('button', { name: 'Next settings page', exact: true }).press('Enter')
  }
  await page.goBack()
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
  await openTiming(page, 'time')
  for (const seconds of ['1.2345', '599.999', '600']) {
    await setExact(page, seconds)
    await noInternalScrolling(page)
  }
})
