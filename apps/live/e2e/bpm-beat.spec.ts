import { expect, receiveSample, sampleScript, selectSyncMode, test } from './fixtures.js'

test('BPM counts in four beats and shows four beat dots during text without a second clock', async ({ page }) => {
  await page.clock.install()
  const source = sampleScript()
  await receiveSample(page, source.id, { presets: { ...source.presets,
    bpm: { ...source.presets.bpm, bpm: 120, countdownBeats: 4 } } })
  await selectSyncMode(page, 'BPM')
  await page.getByRole('button', { name: 'Set BPM', exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: 'Confirm BPM', exact: true })).toBeVisible()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.getByRole('button', { name: 'Confirm BPM', exact: true }).press('Enter')
  await expect.poll(async () => {
    await page.clock.runFor(100)
    return page.locator('[aria-label$="remaining"]').evaluateAll(elements => elements.map(element => element.getAttribute('aria-label')))
  })
    .toEqual(['4 beats remaining'])
  for (const beats of [4, 3, 2, 1]) {
    await expect(page.getByLabel(`${beats} beats remaining`, { exact: true })).toHaveText(String(beats))
    await expect(page.getByTestId('bpm-beat-indicator')).toHaveCount(0)
    await page.clock.runFor(500)
  }
  const indicator = page.getByTestId('bpm-beat-indicator')
  for (const beat of [1, 2, 3, 4]) {
    await expect(indicator).toHaveAttribute('aria-label', `Beat ${beat} of 4`)
    await expect(page.getByTestId('current-cue')).toBeVisible()
    await page.clock.runFor(500)
  }
  await page.getByRole('button', { name: 'Pause playback', exact: true }).press('Enter')
  const pausedBeat = await indicator.getAttribute('aria-label')
  await page.clock.fastForward(3000)
  await expect(indicator).toHaveAttribute('aria-label', pausedBeat!)
  await page.getByRole('button', { name: 'Go to beginning', exact: true }).press('Enter')
  await expect(indicator).toHaveAttribute('aria-label', 'Beat 1 of 4')
  await expect(page.getByRole('status')).toHaveText('Paused')
})
