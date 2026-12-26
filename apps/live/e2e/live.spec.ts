import { advancedField } from './fixtures.js'
import { receiveSample } from './fixtures.js'
import { visitLive } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'
import {
  test, expect, capture, headerAction, launch, noOverflow,
  openAdvanced, openTiming, pressButton, railAction, selectSyncMode, startManual,
} from './fixtures.js'

test('a received text selects synchronization and Home ends it', async ({ page }, info) => {
  await receiveSample(page)
  await expect(page.getByRole('main', { name: 'Synchronization, First Light' })).toBeVisible()
  await headerAction(page, 'Home')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open text', exact: true })).toHaveCount(0)
  await noOverflow(page)
  await capture(page, info.outputPath('session-ready.png'))
})

test('Manual opens read-only lyrics with directional navigation and no Previous/Next buttons', async ({ page }, info) => {
  await startManual(page)
  await expect(page.getByRole('main').getByRole('button')).toHaveAccessibleName('Go to beginning')
  await expect(page.getByRole('button', { name: /^(Previous|Next|Skip|Restart|Adjust sync|Exit)$/ })).toHaveCount(0)
  await expect(page.getByRole('banner').getByRole('img', { name: 'Oculyr', exact: true })).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveText('Find your rhythm.')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('main').getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('current-cue')).toHaveText('Pause')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('current-cue')).toHaveText('Keep your words in sight.')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('current-cue')).toHaveText('Pause')
  await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
  await capture(page, info.outputPath('manual-performance.png'))
})

test('two right inputs advance two cues and final-cue navigation does not wrap', async ({ page }) => {
  await startManual(page, '22222222-2222-4222-8222-222222222222')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 3', { exact: true })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 3 of 3', { exact: true })).toBeVisible()
  const text = page.locator('.live-action-dock [data-oculyr-primary]')
  await text.press('ArrowLeft')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 3', { exact: true })).toBeVisible()
  await text.press('ArrowRight')
  await text.press('ArrowRight')
  await expect(page.getByRole('status')).toHaveText('Finished')
  await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
  await text.press('ArrowRight')
  await expect(page.getByRole('status')).toHaveText('Finished')
  await text.press('ArrowLeft')
  await expect(page.getByRole('main').getByLabel('Cue 3 of 3', { exact: true })).toBeVisible()
  await text.press('ArrowRight')
  await pressButton(page, 'Restart')
  await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
  await expect(text).toBeFocused()
  await expect(page.getByRole('main').getByLabel('Cue 1 of 3', { exact: true })).toBeVisible()
})

test('BPM offers Set BPM and Tap sync and Continue directly opens automatic lyrics', async ({ page }) => {
  await page.clock.install()
  await visitLive(page, '/scripts/11111111-1111-4111-8111-111111111111')
  await selectSyncMode(page, 'BPM')
  await expect(page.getByRole('button', { name: 'Set BPM', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Tap sync\b/ })).toBeVisible()
  await page.getByRole('button', { name: 'Set BPM', exact: true }).click()
  await launch(page)
  const buttons = page.getByRole('main').getByRole('button')
  await expect(buttons).toHaveCount(2)
  await expect(buttons.nth(0)).toHaveAccessibleName('Go to beginning')
  await expect(buttons.nth(1)).toHaveAccessibleName('Pause playback')
  await pressButton(page, 'Pause')
  await expect(page.getByRole('button', { name: /^Resume\b/ })).toBeVisible()
})

test('automatic progression supports pause and resume without manual navigation buttons', async ({ page }) => {
  await page.clock.install()
  await openTiming(page)
  await launch(page)
  await page.clock.fastForward(2100)
  await expect(page.getByRole('main').getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  await pressButton(page, 'Pause')
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('button', { name: /^Resume\b/ })).toContainText('Cue 2 of 5')
  await pressButton(page, 'Resume')
  await page.clock.fastForward(2100)
  await expect(page.getByRole('main').getByLabel('Cue 3 of 5', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Skip', exact: true })).toHaveCount(0)
})

test('Time opens its duration editor then directly opens lyrics', async ({ page }) => {
  await page.clock.install()
  await openTiming(page, 'time')
  await launch(page)
  await page.clock.fastForward(4100)
  await expect(page.getByRole('main').getByLabel('Cue 2 of 3', { exact: true })).toBeVisible()
})

test('Adjust sync allows changing method while preserving the current cue', async ({ page }) => {
  await startManual(page)
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await railAction(page, 'Adjust sync')
  await expect(page.getByRole('main', { name: 'Synchronization, First Light' })).toBeVisible()
  await selectSyncMode(page, 'BPM')
  await page.getByRole('button', { name: 'Set BPM', exact: true }).click()
  await launch(page)
  await expect(page.getByRole('main').getByLabel('Cue 3 of 5', { exact: true })).toBeVisible()
  await expect(page.getByTestId('performance-surface')).toBeVisible()
})

test('Settings preserve the cue while Home ends the current session', async ({ page }) => {
  await startManual(page)
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await headerAction(page, 'Settings')
  await expect(page).toHaveURL('/settings')
  await page.goBack()
  await expect(page.getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await headerAction(page, 'Home')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await receiveSample(page)
  await selectSyncMode(page, 'Manual')
  await expect(page.getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
})

test('Live settings apply the three-cue layout to the received text', async ({ page }) => {
  await receiveSample(page)
  await headerAction(page, 'Settings')
  await page.getByRole('button', { name: /^Layout\b/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).press('Enter')
  await page.goBack()
  await selectSyncMode(page, 'Manual')
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await expect(page.getByTestId('previous-cue')).toHaveText('Find your rhythm.')
  await expect(page.getByTestId('upcoming-cue')).toHaveText('Keep your words in sight.')
})

test('End session returns to idle receive without a text library', async ({ page }) => {
  await startManual(page)
  await railAction(page, 'End session')
  await expect(page).toHaveURL('/receive')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open text', exact: true })).toHaveCount(0)
})

test('directional navigation reaches global controls from receive', async ({ page }) => {
  await visitLive(page, '/receive')
  const header = page.getByRole('banner')
  await expect.poll(async () => {
    if (await header.evaluate(element => element.contains(document.activeElement))) return true
    await page.keyboard.press('ArrowUp')
    return header.evaluate(element => element.contains(document.activeElement))
  }).toBe(true)
  const settings = header.getByRole('button', { name: 'Tools', exact: true })
  await expect.poll(async () => {
    if (await settings.evaluate(element => element === document.activeElement)) return true
    await page.keyboard.press('ArrowRight')
    return settings.evaluate(element => element === document.activeElement)
  }).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/settings')
})

test('Back pauses playback while leaving the document clears the session', async ({ page }) => {
  await page.clock.install()
  await openTiming(page)
  await launch(page)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Set BPM', exact: true })).toBeVisible()
  await page.clock.fastForward(60_000)
  await page.goForward()
  await expect(page.getByRole('status')).toHaveText('Paused')
  await pressButton(page, 'Resume')
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await page.clock.fastForward(60_000)
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: 'New session' })).toHaveCount(0)
})

test('optional advanced count-in does not add a mandatory launch screen', async ({ page }) => {
  await page.clock.install()
  await openTiming(page)
  await openAdvanced(page)
  await (await advancedField(page, 'Count in amount')).fill('4')
  await pressButton(page, 'Apply options')
  await launch(page)
  await expect(page.getByRole('status')).toContainText('Count in')
  await page.clock.fastForward(2200)
  await expect(page.getByRole('status')).toHaveText('Playing')
})

test('long cues wrap and an already-loaded script keeps working offline', async ({ page, context }, info) => {
  await startManual(page, '33333333-3333-4333-8333-333333333333')
  await noOverflow(page)
  expect(await page.getByRole('region', { name: 'Performance cues' })
    .evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await noOverflow(page)
  await capture(page, info.outputPath('long-cue.png'))
})

for (const surface of ['receive', 'settings', 'method', 'lyrics'] as const) {
  test(`${surface} surface passes accessibility checks`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    if (surface === 'receive' || surface === 'settings') {
      await visitLive(page, '/receive')
      await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
      if (surface === 'settings') {
        await headerAction(page, 'Settings')
        await expect(page.getByRole('region', { name: 'Display preferences' })).toBeVisible()
      }
    } else {
      await receiveSample(page)
      await expect(page.getByRole('main', { name: /^Synchronization,/ })).toBeVisible()
      if (surface === 'lyrics') {
        await selectSyncMode(page, 'Manual')
        await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
      }
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  })
}
