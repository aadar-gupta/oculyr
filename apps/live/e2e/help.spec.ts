import AxeBuilder from '@axe-core/playwright'
import { capture, expect, launch, noOverflow, openAdvanced, openTiming, pressButton, test } from './fixtures.js'

test('question-mark popup gives screen-specific guidance and restores focus on close', async ({ page }, info) => {
  for (const [route, title] of [
    ['/', 'Track library'], ['/settings', 'Display settings'],
    ['/scripts/first-light', 'Synchronization'], ['/scripts/first-light/bpm', 'Tempo setup'],
    ['/scripts/first-light/timing', 'Set BPM'], ['/scripts/opening-notes/timing', 'Set duration'],
    ['/scripts/first-light/timing?input=tap', 'Tap sync'], ['/not-a-route', 'Unavailable track'],
  ]) {
    await page.goto(route!)
    const help = page.getByRole('button', { name: 'Help', exact: true, includeHidden: true })
    await help.press('Enter')
    const dialog = page.getByRole('dialog', { name: `${title} help`, exact: true })
    await expect(dialog).toBeVisible()
    await expect(help).toHaveAttribute('aria-expanded', 'true')
    await expect(dialog).toBeInViewport({ ratio: 1 })
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await capture(page, info.outputPath(`help-${title!.toLowerCase().replaceAll(' ', '-')}.png`))
    await page.getByRole('button', { name: 'Close help', exact: true }).press('Enter')
    await expect(dialog).not.toBeVisible()
    await expect(help).toBeFocused()
    await expect(help).toHaveAttribute('aria-expanded', 'false')
    await noOverflow(page)
  }
})

test('timing help follows the local substep and the circular checkmark confirms the chosen BPM', async ({ page }, info) => {
  await openTiming(page)
  await page.getByRole('slider').press('ArrowRight')
  await expect(page.getByRole('heading', { name: '121 BPM', exact: true })).toBeVisible()
  const confirm = page.getByRole('button', { name: 'Confirm BPM', exact: true })
  await expect(confirm).toBeInViewport()
  await expect(page).toHaveURL('/scripts/first-light/timing')
  await expect(page.getByText(/Swipe or drag to adjust/)).toHaveCount(0)
  await openAdvanced(page)
  await page.getByRole('button', { name: 'Help', exact: true }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Timing options help', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('beats per cue may be fractional')
  await page.getByRole('button', { name: 'Close help', exact: true }).press('Enter')
  await pressButton(page, 'Apply options')
  await capture(page, info.outputPath('bpm-circular-confirm.png'))
  await confirm.press('Enter')
  await expect(page).toHaveURL('/scripts/first-light/perform')
  await expect(page.getByText('Cue 1 of 5', { exact: true })).toBeVisible()
  await page.getByRole('region', { name: 'Performance cues' }).press('Enter')
  await expect(page.getByRole('button', { name: /^Adjust tempo\b/ })).toContainText('121 BPM')
})

test('reading help pauses automatic playback and does not silently resume on dismissal', async ({ page }) => {
  await page.clock.install()
  await openTiming(page)
  await launch(page)
  await page.getByRole('button', { name: 'Help', exact: true }).press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Reading controls help', exact: true })
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('status', { includeHidden: true })).toHaveText('Paused')
  await page.clock.fastForward(20_000)
  await page.getByRole('button', { name: 'Close help', exact: true }).press('Enter')
  await expect(page.getByRole('status')).toHaveText('Paused')
  await expect(page.getByText('Cue 1 of 5', { exact: true })).toBeVisible()
  await pressButton(page, 'Resume')
  await expect(page.getByRole('status')).toHaveText('Playing')
})

test('directional navigation reaches Help and Escape dismisses only the popup', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('selected-track')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  const help = page.getByRole('button', { name: 'Help', exact: true })
  await expect(help).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Track library help', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Close help', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(help).toBeFocused()
  await expect(page).toHaveURL('/')
})
