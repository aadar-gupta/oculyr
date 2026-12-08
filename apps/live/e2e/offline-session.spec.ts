import { expect, receiveSample, selectSyncMode, SPEECH_ID, test } from './fixtures.js'

test.use({ serviceWorkers: 'block' })

test('a first-visit session can open unvisited playback controls and timing screens offline', async ({ page, context }) => {
  await receiveSample(page, SPEECH_ID)
  await selectSyncMode(page, 'Manual')
  await page.waitForLoadState('networkidle')
  expect(await page.evaluate(() => navigator.serviceWorker.controller === null)).toBe(true)
  await context.setOffline(true)
  await page.getByRole('region', { name: 'Performance cues' }).press('Enter')
  await expect(page.getByRole('button', { name: /^Resume\b/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Resume\b/ })).toBeFocused()
  await page.getByRole('button', { name: 'Next performance actions page', exact: true }).click()
  await page.getByRole('button', { name: 'Use Time', exact: true }).click()
  await selectSyncMode(page, 'Time')
  await expect(page.getByRole('slider', { name: 'Duration dial' })).toBeFocused()
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  await page.getByRole('button', { name: 'Next timing actions page', exact: true }).click()
  await page.getByRole('button', { name: 'Advanced', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Exact seconds', exact: true })).toBeFocused()
})
