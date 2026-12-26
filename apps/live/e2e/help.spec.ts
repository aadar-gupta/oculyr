import { toolAction } from './fixtures.js'
import { visitLive } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'
import { capture, expect, launch, noOverflow, openAdvanced, openTiming, pressButton, test } from './fixtures.js'
import type { Page } from '@playwright/test'

async function helpContent(page: Page) {
  const parts: string[] = []
  const next = page.getByRole('button', { name: 'Next help page', exact: true })
  for (;;) {
    parts.push(await page.getByRole('dialog').getByRole('paragraph').innerText())
    if (!await next.isVisible() || !await next.isEnabled()) return parts.join(' ')
    await next.click()
  }
}

for (const [route, title] of [
    ['/', 'Account library'], ['/settings', 'Display settings'],
    ['/scripts/11111111-1111-4111-8111-111111111111', 'Synchronization'], ['/scripts/11111111-1111-4111-8111-111111111111/bpm', 'Tempo setup'],
    ['/scripts/11111111-1111-4111-8111-111111111111/timing', 'Set BPM'], ['/scripts/22222222-2222-4222-8222-222222222222/timing', 'Set duration'],
    ['/scripts/11111111-1111-4111-8111-111111111111/timing?input=tap', 'Tap sync'], ['/not-a-route', 'Unavailable text'],
  ] as const) {
  test(`question-mark popup gives ${title} guidance and restores focus on close`, async ({ page }, info) => {
    await visitLive(page, route!)
    const help = page.getByRole('button', { name: 'Tools', exact: true })
    await toolAction(page, 'Help')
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
  })
}

test('timing help follows the local substep and the circular checkmark confirms the chosen BPM', async ({ page }, info) => {
  await openTiming(page)
  await page.getByRole('slider').press('ArrowRight')
  await expect(page.getByRole('heading', { name: '121 BPM', exact: true })).toBeVisible()
  const confirm = page.getByRole('button', { name: 'Confirm BPM', exact: true })
  await expect(confirm).toBeInViewport()
  await expect(page).toHaveURL('/scripts/11111111-1111-4111-8111-111111111111/timing')
  await expect(page.getByText(/Swipe or drag to adjust/)).toHaveCount(0)
  await openAdvanced(page)
  await toolAction(page, 'Help')
  await expect(page.getByRole('dialog', { name: 'Timing options help', exact: true })).toBeVisible()
  expect(await helpContent(page)).toContain('beats per cue may be fractional')
  await page.getByRole('button', { name: 'Close help', exact: true }).press('Enter')
  await pressButton(page, 'Apply options')
  await capture(page, info.outputPath('bpm-circular-confirm.png'))
  await confirm.press('Enter')
  await expect(page).toHaveURL('/scripts/11111111-1111-4111-8111-111111111111/perform')
  await expect(page.getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: /^Adjust BPM\b/ })).toContainText('121 BPM')
})

test('reading help pauses automatic playback and does not silently resume on dismissal', async ({ page }) => {
  await page.clock.install()
  await openTiming(page)
  await launch(page)
  await toolAction(page, 'Help')
  const dialog = page.getByRole('dialog', { name: 'Reading controls help', exact: true })
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('status', { includeHidden: true })).toHaveText('Paused')
  await page.clock.fastForward(20_000)
  await page.getByRole('button', { name: 'Close help', exact: true }).press('Enter')
  await expect(page.getByRole('status')).toHaveText('Paused')
  await expect(page.getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
  await pressButton(page, 'Resume')
  await expect(page.getByRole('status')).toHaveText('Playing')
})

test('directional navigation reaches Help and Escape dismisses only the popup', async ({ page }) => {
  await visitLive(page, '/receive')
  const header = page.getByRole('banner')
  await expect.poll(async () => {
    if (await header.evaluate(element => element.contains(document.activeElement))) return true
    await page.keyboard.press('ArrowUp')
    return header.evaluate(element => element.contains(document.activeElement))
  }).toBe(true)
  const help = page.getByRole('button', { name: 'Tools', exact: true })
  await expect.poll(async () => {
    if (await help.evaluate(element => element === document.activeElement)) return true
    const direction = await help.evaluate(element => {
      const focused = document.activeElement
      return focused && element.getBoundingClientRect().x < focused.getBoundingClientRect().x ? 'ArrowLeft' : 'ArrowRight'
    })
    await page.keyboard.press(direction)
    return help.evaluate(element => element === document.activeElement)
  }).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Help', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Session code help', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Close help', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Tools')
  await expect(help).toBeFocused()
  await expect(page).toHaveURL('/receive')
})

test('account help distinguishes remembered access from ending a performance', async ({ page }) => {
  await page.goto('/')
  const help = page.getByRole('button', { name: 'Tools', exact: true })
  await toolAction(page, 'Help')
  const body = await helpContent(page)
  expect(body).toContain('approve read-only access to all saved files and folders')
  expect(body).toContain('later visits need no new code')
  expect(body).toContain('Home and End performance close the project and keep your glasses connected')
  expect(body).toContain('downloaded offline text cannot be recalled')
  await page.getByRole('button', { name: 'Close help', exact: true }).press('Enter')
  await expect(help).toBeFocused()
  await expect(page.getByTestId('glasses-code')).toHaveCount(0)
})
