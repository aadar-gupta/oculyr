import { visitLive } from './fixtures.js'
import { capture, expect, headerAction, noOverflow, receiveSample, selectSyncMode, test } from './fixtures.js'

test('synthetic receive contacts only its shell and configured claim origin', async ({ page }) => {
  const origins = new Set<string>()
  await page.route('**/*', async route => {
    origins.add(new URL(route.request().url()).origin)
    await route.fallback()
  })
  await receiveSample(page)
  await page.waitForLoadState('networkidle')
  const unexpected = [...origins].filter(origin => !['http://127.0.0.1:4174', 'http://127.0.0.1:55321'].includes(origin))
  expect(unexpected).toEqual([])
})

test('receive Home has a square camera surface, no library and an explicit local input path', async ({ page }, info) => {
  await visitLive(page, '/')
  await expect(page.getByRole('main', { name: 'Receive text', exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: 'QR scanner view' })).toBeVisible()
  const camera = page.getByRole('button', { name: 'Start camera', exact: true })
  if (await camera.isEnabled()) await expect(camera).toBeFocused()
  else await expect(page.getByRole('button', { name: 'Paste QR', exact: true })).toBeFocused()
  await expect(page.getByText('First Light', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Track browser' })).toHaveCount(0)
  await noOverflow(page)
  await capture(page, info.outputPath('receive-idle.png'))
})

test('received text opens synchronization and Home preserves the current session', async ({ page }) => {
  await receiveSample(page)
  await selectSyncMode(page, 'Manual')
  await page.getByRole('region', { name: 'Performance cues' }).press('ArrowRight')
  await headerAction(page, 'Home')
  await expect(page.getByRole('main', { name: 'Session ready', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open text', exact: true }).click()
  await selectSyncMode(page, 'Manual')
  await expect(page.getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
})

test('End session drops the text and Back does not restore a performance', async ({ page }) => {
  await receiveSample(page)
  await selectSyncMode(page, 'Manual')
  await page.getByRole('region', { name: 'Performance cues' }).press('Enter')
  await page.getByRole('button', { name: 'End session', exact: true }).click()
  await expect(page.getByRole('main', { name: 'Receive text', exact: true })).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
})
