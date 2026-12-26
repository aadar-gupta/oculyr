import { setting } from './fixtures.js'
import { advancedField } from './fixtures.js'
import { receiveSample } from './fixtures.js'
import AxeBuilder from '@axe-core/playwright'
import {
  capture, expect, headerAction, launch, noOverflow, openAdvanced, openTiming,
  pressButton, selectSyncMode, startManual, test,
} from './fixtures.js'

test('performance follows all three HUD layouts with persistent eye and global actions', async ({ page }, info) => {
  await startManual(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  const counter = page.getByLabel('Cue 3 of 5', { exact: true })
  await expect(counter).toHaveText('3 / 5')
  await expect(page.getByRole('banner').getByRole('img', { name: 'Oculyr', exact: true })).toBeVisible()
  for (const name of ['Performance menu', 'Tools']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  }
  for (const layout of ['current-next', 'three-cues', 'single-cue']) {
    await expect(page.getByTestId('current-cue')).toHaveText('Keep your words in sight.')
    await expect(page.getByTestId('previous-cue')).toHaveCount(layout === 'three-cues' ? 1 : 0)
    await expect(page.getByTestId('upcoming-cue')).toHaveCount(layout === 'single-cue' ? 0 : 1)
    const bounds = await page.getByTestId('current-cue').boundingBox()
    const viewport = await page.getByRole('region', { name: 'Performance cues' }).boundingBox()
    expect(bounds!.y + bounds!.height / 2).toBeGreaterThan(viewport!.y + viewport!.height / 4)
    expect(bounds!.y + bounds!.height / 2).toBeLessThan(viewport!.y + viewport!.height * 3 / 4)
    await noOverflow(page)
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await capture(page, info.outputPath(`hud-${layout}.png`))
    if (layout !== 'single-cue') {
      await headerAction(page, 'Settings')
      await page.getByRole('button', { name: /^Layout\b/ }).press('Enter')
      await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).press('Enter')
      await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).press('Enter')
      await page.goBack()
      await expect(counter).toBeVisible()
    }
  }
})

test('compact header keeps Tools and Menu in visual and directional order', async ({ page }) => {
  await startManual(page)
  for (const menuOpen of [false, true]) {
    if (menuOpen) await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
    await expect(page).toHaveURL(menuOpen ? /\/controls$/ : /\/perform$/)
    await expect(page.locator('[data-page-transition-active]')).toHaveAttribute('data-page-transition-active', 'false')
    const header = page.getByRole('banner')
    const names = ['Tools', 'Performance menu']
    await expect(header.getByRole('button')).toHaveCount(names.length)
    const buttons = header.getByRole('button')
    for (let index = 0; index < names.length; index++) {
      await expect(buttons.nth(index)).toHaveAccessibleName(names[index]!)
      await expect(buttons.nth(index)).toBeInViewport({ ratio: 1 })
      if (index > 0) {
        const previous = await buttons.nth(index - 1).boundingBox()
        const current = await buttons.nth(index).boundingBox()
        expect(current!.x).toBeGreaterThan(previous!.x + previous!.width)
      }
    }
    await buttons.nth(0).focus()
    for (let index = 1; index < names.length; index++) {
      await page.keyboard.press('ArrowRight')
      await expect(buttons.nth(index)).toBeFocused()
    }
  }
})

for (const mode of ['manual', 'bpm', 'time'] as const) {
  if (mode !== 'manual') {
    test(`${mode} controls pause, rewind and resume on the cue screen`, async ({ page }) => {
      await page.clock.install()
      await openTiming(page, mode)
      await launch(page)
      const duration = mode === 'bpm' ? 2000 : 4000
      const cueCount = mode === 'bpm' ? 5 : 3
      const cue = (index: number) => page.getByLabel(`Cue ${index} of ${cueCount}`, { exact: true })
      const home = page.getByRole('button', { name: 'Go to beginning', exact: true })
      const url = page.url()

      await page.clock.fastForward(duration + 100)
      await expect(cue(2)).toBeVisible()
      await page.getByRole('button', { name: 'Pause playback', exact: true }).press('Enter')
      await expect(page.getByRole('status')).toHaveText('Paused')
      await page.clock.fastForward(duration * 2)
      await expect(cue(2)).toBeVisible()

      await home.press('Enter')
      await expect(cue(1)).toBeVisible()
      await expect(page.getByRole('status')).toHaveText('Paused')
      await page.getByRole('button', { name: 'Resume playback', exact: true }).press('Enter')
      await page.clock.fastForward(duration + 100)
      await expect(cue(2)).toBeVisible()

      await home.press('Enter')
      await expect(cue(1)).toBeVisible()
      await expect(page.getByRole('status')).toHaveText('Playing')
      await expect(page).toHaveURL(url)
    })
  }

  test(`${mode} completion shows an on-screen Restart which starts once without navigation`, async ({ page }, info) => {
    await page.clock.install()
    if (mode === 'manual') await startManual(page)
    else { await openTiming(page, mode); await launch(page) }
    const restart = page.getByRole('main').getByRole('button', { name: 'Restart', exact: true })
    await expect(restart).toHaveCount(0)
    if (mode === 'manual') {
      for (let index = 0; index < 5; index++) {
        await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
      }
    } else await page.clock.fastForward(60_000)
    await expect(page.getByRole('status')).toHaveText('Finished')
    await expect(restart).toBeInViewport()
    const assertRestartBounds = async () => {
      await expect.poll(async () => {
        const bounds = await restart.boundingBox()
        const viewport = page.viewportSize()!
        return bounds !== null && bounds.x >= -0.01 && bounds.y >= -0.01
          && bounds.x + bounds.width <= viewport.width + 0.01
          && bounds.y + bounds.height <= viewport.height + 0.01
      }).toBe(true)
    }
    await assertRestartBounds()
    await expect(restart).toBeEnabled()
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await capture(page, info.outputPath(`finished-${mode}-restart.png`))
    const url = page.url()
    const historyLength = await page.evaluate(() => history.length)
    await restart.focus()
    await assertRestartBounds()
    await page.keyboard.press('Enter')
    await expect(restart).toHaveCount(0)
    await expect(page).toHaveURL(url)
    expect(await page.evaluate(() => history.length)).toBe(historyLength)
    await expect(page.getByRole('status')).toHaveText('Playing')
    await expect(page.getByLabel(mode === 'time' ? 'Cue 1 of 3' : 'Cue 1 of 5', { exact: true })).toBeVisible()
    await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
    if (mode === 'manual') {
      await page.keyboard.press('ArrowRight')
      await expect(page.getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
    } else {
      await page.clock.fastForward(mode === 'bpm' ? 2100 : 4100)
      await expect(page.getByLabel(mode === 'bpm' ? 'Cue 2 of 5' : 'Cue 2 of 3', { exact: true })).toBeVisible()
    }
  })
}

test('hamburger pauses once and Resume preserves cue and bounded history', async ({ page }, info) => {
  await page.clock.install()
  await openTiming(page)
  await launch(page)
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.clock.fastForward(2100)
  const historyLength = await page.evaluate(() => history.length)
  for (let index = 0; index < 3; index++) {
    await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
    await expect(page).toHaveURL('/scripts/11111111-1111-4111-8111-111111111111/controls')
    await expect.poll(async () => {
      await page.clock.runFor(100)
      return page.getByRole('button', { name: /^Resume\b/ }).isVisible()
    }).toBe(true)
    await expect(page.getByRole('button', { name: /^Resume\b/ })).toBeFocused()
    await expect(page.getByRole('button', { name: /^Resume\b/ })).toContainText('Cue 2 of 5')
    const menu = page.getByRole('main')
    await expect(menu.getByRole('button')).toHaveCount(4)
    await expect(menu.getByRole('button', { name: 'End session', exact: true })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Use Manual', exact: true })).toBeVisible()
    await expect(menu.getByRole('button', { name: /^Adjust BPM\b/ })).toBeVisible()
    await expect(menu.getByRole('button', { name: /^Use (BPM|Time)$/ })).toHaveCount(0)
    await page.clock.fastForward(20_000)
    if (index === 0) await capture(page, info.outputPath('hud-menu-bpm.png'))
    await pressButton(page, 'Resume')
    await expect(page.getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  }
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(historyLength + 1)
})

test('manual menus offer only the content-appropriate inactive automatic mode', async ({ page }) => {
  for (const [id, automatic] of [['11111111-1111-4111-8111-111111111111', 'BPM'], ['22222222-2222-4222-8222-222222222222', 'Time']] as const) {
    await startManual(page, id)
    await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
    await expect(page).toHaveURL(`/scripts/${id}/controls`)
    await expect(page.locator('[data-page-transition-active]')).toHaveAttribute('data-page-transition-active', 'false')
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(3)
    await expect(page.getByRole('button', { name: /^Adjust\b/ })).toHaveCount(0)
    await pressButton(page, `Use ${automatic}`)
    await expect(page).toHaveURL(`/scripts/${id}`)
    await expect(page.locator('[data-page-transition-active]')).toHaveAttribute('data-page-transition-active', 'false')
    await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', automatic)
    await expect(page.getByRole('button', { name: new RegExp(`^${automatic}\\b`) })).toBeFocused()
    await selectSyncMode(page, automatic)
    await expect(page).toHaveURL(`/scripts/${id}/${automatic === 'BPM' ? 'bpm' : 'timing'}`)
  }
})

test('active BPM and time can be adjusted from the menu without resetting the cue', async ({ page }) => {
  await page.clock.install()
  for (const mode of ['bpm', 'time'] as const) {
    await openTiming(page, mode)
    await launch(page)
    await page.clock.fastForward(mode === 'bpm' ? 2100 : 4100)
    const count = mode === 'bpm' ? 'Cue 2 of 5' : 'Cue 2 of 3'
    await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
    await pressButton(page, mode === 'bpm' ? 'Adjust BPM' : 'Adjust time')
    await page.getByRole('slider').press('ArrowRight')
    await launch(page)
    await expect(page.getByLabel(count, { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
    await expect(page.getByRole('button', { name: mode === 'bpm' ? /^Adjust BPM\b/ : /^Adjust time\b/ }))
      .toContainText(mode === 'bpm' ? '121 BPM' : '5 seconds')
    await page.getByRole('button', { name: 'Use Manual', exact: true }).press('Enter')
    await selectSyncMode(page, 'Manual')
    await expect(page.getByLabel(count, { exact: true })).toBeVisible()
  }
})

test('End session stops and clears the old text before receiving a new one', async ({ page }) => {
  await startManual(page)
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
  await expect(page).toHaveURL(/\/controls$/)
  await expect(page.locator('[data-page-transition-active]')).toHaveAttribute('data-page-transition-active', 'false')
  await expect(page.getByRole('button', { name: /^Resume\b/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('button', { name: 'End session', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).press('Enter')
  await expect(page).toHaveURL('/receive')
  await expect(page.getByRole('main', { name: 'Session', exact: true })).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await receiveSample(page)
  await selectSyncMode(page, 'Manual')
  await expect(page.getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
})

test('HUD metadata is optional while status remains available to assistive technology', async ({ page }, info) => {
  await startManual(page)
  await headerAction(page, 'Settings')
  for (const name of ['Progress', 'Cue counter', 'Playback status']) {
    await (await setting(page, name)).press('Enter')
  }
  await page.goBack()
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  await expect(page.getByLabel('Cue 1 of 5', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('main').getByText('Manual', { exact: true })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Paused')
  await headerAction(page, 'Settings')
  for (const name of ['Timing indicator', 'Playback status']) {
    await (await setting(page, name)).press('Enter')
  }
  await page.goBack()
  await expect(page.getByRole('main').getByText('Manual', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveCSS('clip-path', 'inset(50%)')
  await expect(page.getByTestId('current-cue')).toBeVisible()
  await capture(page, info.outputPath('hud-no-metadata.png'))
})

test('optional BPM countdown presents Get ready and beats before showing cues', async ({ page }, info) => {
  await page.clock.install()
  await openTiming(page)
  await openAdvanced(page)
  await (await advancedField(page, 'Count in amount')).fill('6')
  await pressButton(page, 'Apply options')
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.getByRole('button', { name: 'Confirm BPM', exact: true }).press('Enter')
  await expect.poll(async () => {
    await page.clock.runFor(100)
    return page.locator('[aria-label$="remaining"]').evaluateAll(elements => elements.map(element => element.getAttribute('aria-label')))
  })
    .toEqual(['6 beats remaining'])
  await expect(page.getByText('GET READY', { exact: true })).toBeVisible()
  await expect(page.getByLabel('6 beats remaining', { exact: true })).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await page.clock.runFor(1000)
  await capture(page, info.outputPath('hud-countdown.png'))
  await page.clock.fastForward(3100)
  await expect(page.getByText('GET READY', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
  await expect(page.getByTestId('current-cue')).toBeVisible()
})
