import AxeBuilder from '@axe-core/playwright'
import { createDefaultPresets } from '@oculyr/shared-types'
import { capture, expect, FIRST_ID, launch, LONG_ID, noOverflow, openAdvanced, pressButton,
  railAction, receiveSample, selectSyncMode, SPEECH_ID, test } from './fixtures.js'

test('received songs offer BPM/manual and speeches offer manual/time with correct focus', async ({ page }) => {
  await receiveSample(page, FIRST_ID)
  await expect(page.getByRole('button', { name: /^BPM\b/ })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
  await expect(page.getByRole('button', { name: /^Time\b/ })).toHaveCount(0)
  for (const id of [SPEECH_ID, LONG_ID]) {
    await receiveSample(page, id)
    await expect(page.getByRole('button', { name: /^BPM\b/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('button', { name: /^Time\b/ })).toBeFocused()
  }
})

test('received speech switches manual to time without losing the current cue', async ({ page }) => {
  await receiveSample(page, SPEECH_ID)
  await selectSyncMode(page, 'Manual')
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await railAction(page, 'Adjust sync')
  await expect(page.getByRole('button', { name: /^Time\b/ })).toBeFocused()
  await expect(page.getByRole('button', { name: /^BPM\b/ })).toHaveCount(0)
  await selectSyncMode(page, 'Time'); await launch(page)
  await expect(page.getByLabel('Cue 2 of 3', { exact: true })).toBeVisible()
})

test('direct text URLs without a received session cannot reveal content or a disallowed mode', async ({ page }) => {
  await page.goto(`/scripts/${SPEECH_ID}/bpm`)
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: 'New session' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Set BPM', exact: true })).toHaveCount(0)
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await receiveSample(page, SPEECH_ID)
  await expect(page.getByRole('button', { name: /^BPM\b/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
})

for (const [id, staleMode, dial, field, selected, expected] of [
  [FIRST_ID, 'time', 'BPM dial', 'Exact BPM', 'bpm', '120'],
  [SPEECH_ID, 'bpm', 'Duration dial', 'Exact seconds', 'time', '1.2345'],
] as const) {
  test(`legacy browser defaults cannot replace the received ${selected} preset`, async ({ page }) => {
    const presets = createDefaultPresets()
    const stored = { version: 1, scripts: { [id]: { mode: staleMode, presets } } }
    await page.addInitScript(data => {
      localStorage.setItem('oculyr.live.sample-presets.v1', JSON.stringify(data))
    }, stored)
    await receiveSample(page, id, {
      defaultMode: selected,
      presets: { ...presets, time: { ...presets.time, durationMs: 1234.5 } },
    })
    await selectSyncMode(page, selected === 'bpm' ? 'BPM' : 'Time')
    if (selected === 'bpm') await page.getByRole('button', { name: 'Set BPM', exact: true }).click()
    await expect(page.getByRole('slider', { name: dial })).toBeFocused()
    await openAdvanced(page)
    await expect(page.getByRole('textbox', { name: field, exact: true })).toHaveValue(expected)
    await expect(page.getByRole('button', { name: 'Save default', exact: true })).toHaveCount(0)
    await pressButton(page, 'Apply options')
    await launch(page)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('oculyr.live.sample-presets.v1')!))).toEqual(stored)
  })
}

test('received synchronization icons, labels and type policy remain accessible and fit', async ({ page }, info) => {
  for (const [id, mode] of [[FIRST_ID, 'BPM'], [SPEECH_ID, 'Manual']] as const) {
    await receiveSample(page, id)
    await expect(page.getByRole('button', { name: new RegExp(`^${mode}\\b`) })).toBeFocused()
    await expect(page.locator('.sync-mode-icon').first()).toBeVisible()
    await noOverflow(page)
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await capture(page, info.outputPath(`received-type-${mode}.png`))
  }
})
