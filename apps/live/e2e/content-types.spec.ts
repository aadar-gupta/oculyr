import AxeBuilder from '@axe-core/playwright'
import { createDefaultPresets } from '@oculyr/shared-types'
import { capture, expect, launch, noOverflow, openAdvanced, pressButton, railAction, selectSyncMode, test } from './fixtures.js'

test('songs offer BPM/manual and speech offers manual/time with correct initial focus', async ({ page }) => {
  await page.goto('/scripts/first-light')
  await expect(page.getByRole('button', { name: /^BPM\b/ })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
  await expect(page.getByRole('button', { name: /^Time\b/ })).toHaveCount(0)
  for (const id of ['opening-notes', 'long-verse']) {
    await page.goto(`/scripts/${id}`)
    await expect(page.getByRole('button', { name: /^BPM\b/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('button', { name: /^Time\b/ })).toBeFocused()
  }
})

test('speech can switch manual to time without losing the current cue', async ({ page }) => {
  await page.goto('/scripts/opening-notes')
  await selectSyncMode(page, 'Manual')
  await page.getByRole('region', { name: 'Performance cues' }).press('ArrowRight')
  await railAction(page, 'Adjust sync')
  await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
  await expect(page.getByRole('button', { name: /^BPM\b/ })).toHaveCount(0)
  await selectSyncMode(page, 'Time')
  await expect(page.getByRole('slider', { name: 'Duration dial' })).toBeFocused()
  await launch(page)
  await expect(page.getByRole('main').getByLabel('Cue 2 of 3', { exact: true })).toBeVisible()
  await expect(page.getByTestId('performance-surface')).toBeVisible()
})

test('speech BPM links return to allowed methods and Back restores focus', async ({ page }) => {
  await page.goto('/scripts/opening-notes/bpm')
  await expect(page).toHaveURL('/scripts/opening-notes')
  await expect(page.getByRole('button', { name: 'Set BPM', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
  await selectSyncMode(page, 'Time')
  await expect(page.getByRole('slider', { name: 'Duration dial' })).toBeFocused()
  await page.goBack()
  await expect(page).toHaveURL('/scripts/opening-notes')
  await expect(page.getByRole('button', { name: /^Time\b/ })).toBeFocused()
})

for (const [id, staleMode, dial, field, selected, expected] of [
  ['first-light', 'time', 'BPM dial', 'Exact BPM', 'bpm', '120'],
  ['opening-notes', 'bpm', 'Duration dial', 'Exact seconds', 'time', '1.2345'],
] as const) {
  test(`stale ${id} defaults cannot expose a disallowed timer or discard inactive presets`, async ({ page }) => {
    const presets = createDefaultPresets()
    const stored = { version: 1, scripts: { [id]: {
      mode: staleMode, presets: { ...presets, time: { ...presets.time, durationMs: 1234.5 } },
    } } }
    await page.addInitScript(data => {
      if (!localStorage.getItem('oculyr.live.sample-presets.v1')) {
        localStorage.setItem('oculyr.live.sample-presets.v1', JSON.stringify(data))
      }
    }, stored)
    await page.goto(`/scripts/${id}/timing`)
    await expect(page.getByRole('slider', { name: dial })).toBeFocused()
    await openAdvanced(page)
    await expect(page.getByRole('textbox', { name: field, exact: true })).toHaveValue(expected)
    await pressButton(page, 'Save default')
    await expect(page).toHaveURL(`/scripts/${id}/perform`)
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('oculyr.live.sample-presets.v1')!))
    expect(saved.scripts[id].mode).toBe(selected)
    expect(saved.scripts[id].presets[staleMode]).toEqual(stored.scripts[id]!.presets[staleMode])
  })
}

test('music-note and speech-bubble icons remain accessible and fit', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /First Light.*Song/ })).toBeVisible()
  await expect(page.getByTestId('library-next')).toHaveText('Opening Notes')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('button', { name: /Opening Notes.*Speech/ })).toBeFocused()
  await noOverflow(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await capture(page, info.outputPath('track-type-icons.png'))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: /^Manual\b/ })).toBeFocused()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await noOverflow(page)
  await capture(page, info.outputPath('speech-methods.png'))
})
