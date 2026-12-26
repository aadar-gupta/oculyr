import { toolAction } from './fixtures.js'
import type { Page } from '@playwright/test'
import { capture, expect, headerAction, noOverflow, receiveSample, selectSyncMode, test } from './fixtures.js'

async function centeredDisplay(page: Page) {
  const viewport = page.viewportSize()!
  const side = Math.min(600, viewport.width, viewport.height)
  await expect.poll(() => page.locator('.live-frame').boundingBox()).toEqual({
    x: (viewport.width - side) / 2, y: (viewport.height - side) / 2,
    width: side, height: side,
  })
  await noOverflow(page)
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 1000 }]) {
  test(`browser ${viewport.width} by ${viewport.height} starts a centered capped session without recreating it on resize`, async ({ page }, info) => {
    let starts = 0
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/connect/handoffs')) starts++
    })
    await page.setViewportSize(viewport)
    await page.goto('/receive')
    const start = page.getByRole('button', { name: 'Start session', exact: true })
    await expect(start).toBeFocused()
    await centeredDisplay(page)
    expect(starts).toBe(0)
    await start.press('Enter')
    await expect(page.getByTestId('session-code')).toHaveText(/^[A-Z2-9]{3} [A-Z2-9]{3} [A-Z2-9]{3}$/)
    const code = await page.getByTestId('session-code').innerText()
    await capture(page, info.outputPath('browser-session.png'))
    for (const size of [{ width: 600, height: 600 }, { width: 1000, height: 800 }, { width: 900, height: 560 }]) {
      await page.setViewportSize(size)
      await centeredDisplay(page)
      await expect(page.getByTestId('session-code')).toHaveText(code)
      expect(starts).toBe(1)
    }
    await page.getByRole('button', { name: 'End session', exact: true }).press('Enter')
    await expect(start).toBeFocused()
    await expect(page.getByTestId('session-code')).toHaveCount(0)
  })
}

test('desktop playback and help remain inside the capped display across resize and Settings', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await receiveSample(page)
  await selectSyncMode(page, 'Manual')
  const reader = page.locator('.live-action-dock [data-oculyr-primary]')
  await reader.press('ArrowRight')
  await expect(page.getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  const text = await page.getByTestId('current-cue').innerText()
  await page.setViewportSize({ width: 600, height: 600 })
  await centeredDisplay(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await centeredDisplay(page)
  await expect(page.getByTestId('current-cue')).toHaveText(text)
  await expect(page.getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  await toolAction(page, 'Help')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const frame = (await page.locator('.live-frame').boundingBox())!
  const help = (await dialog.boundingBox())!
  expect(help.x).toBeGreaterThanOrEqual(frame.x)
  expect(help.y).toBeGreaterThanOrEqual(frame.y)
  expect(help.x + help.width).toBeLessThanOrEqual(frame.x + frame.width)
  expect(help.y + help.height).toBeLessThanOrEqual(frame.y + frame.height)
  await page.getByRole('button', { name: 'Close help', exact: true }).press('Enter')
  await headerAction(page, 'Settings')
  await centeredDisplay(page)
  await page.goBack()
  await expect(reader).toBeFocused()
  await expect(page.getByTestId('current-cue')).toHaveText(text)
  await expect(page.getByRole('status')).toHaveText('Paused')
  await headerAction(page, 'Home')
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeFocused()
})
