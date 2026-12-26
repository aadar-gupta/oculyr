import { expect, launch, openTiming, startManual, test } from './fixtures.js'

test('held directions advance once and modified keys do not navigate cues', async ({ page }) => {
  await startManual(page)
  await page.keyboard.down('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  await page.keyboard.up('ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 3 of 5', { exact: true })).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
})

test('up leaves playback controls for branded navigation and header directions do not change a cue', async ({ page }) => {
  await startManual(page, '22222222-2222-4222-8222-222222222222')
  const header = page.getByRole('banner')
  await expect.poll(async () => {
    const onHeader = await header.evaluate(element => element.contains(document.activeElement))
    if (!onHeader) await page.keyboard.press('ArrowUp')
    return header.evaluate(element => element.contains(document.activeElement))
  }).toBe(true)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 1 of 3', { exact: true })).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('main').getByLabel('Cue 1 of 3', { exact: true })).toBeVisible()
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 3', { exact: true })).toBeVisible()
})

test('hidden manual text ignores direction input and resumes only on a later explicit action', async ({ page }) => {
  await startManual(page)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('status')).toHaveText('Paused')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
  await page.evaluate(() => {
    delete (document as unknown as { hidden?: boolean }).hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('status')).toHaveText('Paused')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('status')).toHaveText('Paused')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Playing')
})

for (const mode of ['bpm', 'time'] as const) {
  test(`${mode} text directions do not manually change the current cue`, async ({ page }) => {
    await page.clock.install()
    await openTiming(page, mode)
    await launch(page)
    const text = page.locator('.live-action-dock [data-oculyr-primary]')
    await text.press('ArrowRight')
    await text.press('ArrowLeft')
    await expect(page.getByTestId('current-cue')).toHaveText(mode === 'bpm'
      ? 'Find your rhythm.' : 'Every performance starts with a moment of courage.')
    await expect(page.getByRole('button', { name: /^(Previous|Next|Skip)$/ })).toHaveCount(0)
  })
}
