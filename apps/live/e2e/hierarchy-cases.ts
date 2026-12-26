import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { capture, expect, headerAction, noOverflow, selectSyncMode, test, toolAction } from './fixtures.js'
import { approveSyntheticGlasses, syntheticFolder, syntheticLibrary } from './glasses-fixtures.js'
import { claimEnvelope, FIRST_ID, sampleScript, SPEECH_ID } from './receive-fixtures.js'

const folderId = (index: number) => `66666666-6666-4666-8666-${String(index).padStart(12, '0')}`
const folders = Array.from({ length: 7 }, (_, index) =>
  syntheticFolder(folderId(index + 1), `Level ${index + 1}`, index ? folderId(index) : null))
const extra = syntheticFolder(folderId(100), 'Encore', folderId(1))
const headers = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4174' }
const bundle = (id: string, title: string, folder: string | null) =>
  claimEnvelope(sampleScript(id, { title, folderId: folder }), id)

async function hierarchy(page: Page, paging = false) {
  await page.route('**/connect/glasses/library', async route => {
    if (route.request().method() !== 'POST') { await route.fallback(); return }
    const query = route.request().postDataJSON() as { folderId: string | null; foldersCursor: string | null; textsCursor: string | null }
    const index = folders.findIndex(folder => folder.id === query.folderId)
    if (query.folderId === null) {
      await route.fulfill({ headers, json: syntheticLibrary(null, null, [folders[0]!],
        [bundle(SPEECH_ID, 'Root only', null).script]) })
      return
    }
    if (query.folderId === extra.id) {
      await route.fulfill({ headers, json: syntheticLibrary(extra, folders[0]!, [], []) })
      return
    }
    const current = folders[index]!
    const children = paging && index === 0 && query.foldersCursor ? [extra] : folders[index + 1] ? [folders[index + 1]!] : []
    const texts = index === 0 ? [bundle(query.textsCursor ? SPEECH_ID : FIRST_ID,
      query.textsCursor ? 'Later parent text' : 'Parent only', current.id).script] : []
    const result = syntheticLibrary(current, index ? folders[index - 1]! : null, children, texts)
    if (paging && index === 0) {
      result.folders.nextCursor = query.foldersCursor ? null : folders[1]!.id
      result.texts.nextCursor = query.textsCursor ? null : FIRST_ID
    }
    await route.fulfill({ headers, json: result })
  })
}
async function connect(page: Page) {
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).press('Enter')
  approveSyntheticGlasses(page)
  await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
}
export function hierarchyCases() {
  for (const surroundings of ['light', 'dark'] as const) {
    test(`${surroundings} nested library browses seven levels with bounded Back and explicit parents`, async ({ page }, info) => {
      await hierarchy(page)
      await page.goto('/')
      if (surroundings === 'dark') await toolAction(page, 'Dark surroundings')
      await connect(page)
      const initialHistory = await page.evaluate(() => history.length)
      for (let index = 0; index < folders.length; index++) {
        const row = page.getByRole('button', { name: `Level ${index + 1} Folder`, exact: true })
        await row.focus(); await row.press('Enter')
        await expect(page).toHaveURL('/folders/' + folders[index]!.id)
        await expect(page.getByRole('main').getByRole('heading')).toHaveText(`Level ${index + 1}`)
        await expect(page.getByRole('button', { name: 'Root only Speech', exact: true })).toHaveCount(0)
        if (index > 0) await expect(page.getByRole('button', { name: 'Parent only Song', exact: true })).toHaveCount(0)
        expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(initialHistory + 4)
        expect(await page.evaluate(() => history.state.oculyrLiveDepth)).toBeLessThanOrEqual(4)
      }
      await expect(page.getByText('This folder has no saved texts or subfolders.', { exact: true })).toBeVisible()
      await capture(page, info.outputPath(`nested-${surroundings}-leaf.png`))
      await page.goBack()
      await expect(page).toHaveURL('/folders/' + folders[2]!.id)
      await expect(page.getByRole('button', { name: 'Level 4 Folder', exact: true })).toBeFocused()
      await page.goForward()
      await expect(page).toHaveURL('/folders/' + folders[6]!.id)
      for (let index = 5; index >= 0; index--) {
        const parent = page.getByRole('button', { name: `Parent folder Level ${index + 1}`, exact: true })
        await parent.focus(); await parent.press('Enter')
        await expect(page).toHaveURL('/folders/' + folders[index]!.id)
      }
      await page.getByRole('button', { name: 'Library root', exact: true }).press('Enter')
      await expect(page).toHaveURL('/')
      await expect(page.getByRole('button', { name: 'Root only Speech', exact: true })).toBeVisible()
      await noOverflow(page)
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    })
  }

  test('nested pagination restores both collections and the exact child after Back', async ({ page }) => {
    await hierarchy(page, true); await page.goto('/'); await connect(page)
    await page.getByRole('button', { name: 'Level 1 Folder', exact: true }).press('Enter')
    const list = page.getByRole('region', { name: 'Folder contents', exact: true })
    const more = page.getByRole('button', { name: 'More items', exact: true })
    await more.press('Enter')
    await expect(list.getByRole('button', { name: 'Encore Folder', exact: true })).toBeVisible()
    await more.press('Enter')
    await expect(more).toHaveCount(0)
    await expect(list.getByRole('button')).toHaveCount(4)
    const child = list.getByRole('button', { name: 'Encore Folder', exact: true })
    await child.press('Enter')
    await expect(page.getByText('This folder has no saved texts or subfolders.', { exact: true })).toBeVisible()
    await page.goBack()
    await expect(child).toBeFocused()
    await expect(list.getByRole('button')).toHaveCount(4)
    await expect(more).toHaveCount(0)
    await page.getByRole('button', { name: 'Refresh library', exact: true }).press('Enter')
    await expect(more).toBeVisible()
    await expect(list.getByRole('button')).toHaveCount(2)
  })

  test('long saved cues keep full current text with smaller type and 80-code-point neighbor previews offline', async ({ page, context }, info) => {
    const text = 'A saved line with spaces and Unicode 界😀. '.repeat(5)
    const source = sampleScript()
    const script = sampleScript(FIRST_ID, { cues: source.cues.slice(0, 3).map((cue, index) =>
      ({ ...cue, text: index ? text : 'Short opening' })) })
    const snapshot = claimEnvelope(script, FIRST_ID)
    await page.route('**/connect/glasses/texts/' + FIRST_ID, async route => {
      if (route.request().method() !== 'POST') { await route.fallback(); return }
      await route.fulfill({ headers, json: { script: snapshot.script, cues: snapshot.cues } })
    })
    await page.goto('/'); await connect(page)
    await page.getByRole('button', { name: 'First Light Song', exact: true }).press('Enter')
    await expect(page).toHaveURL('/scripts/' + FIRST_ID)
    await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', /BPM|Manual/)
    await headerAction(page, 'Settings')
    await page.getByRole('button', { name: /^Layout\b/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).press('Enter')
    await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).press('Enter')
    await page.goBack(); await selectSyncMode(page, 'Manual')
    const current = page.getByTestId('current-cue')
    const size = await current.getByRole('heading').evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize))
    const preview = Array.from(text).slice(0, 80).join('') + '…'
    await expect(page.getByTestId('upcoming-cue').getByText(preview, { exact: true })).toBeVisible()
    await expect(page.getByTestId('upcoming-cue').locator('.cue-full-text')).toHaveText(text)
    await page.waitForLoadState('networkidle')
    await context.setOffline(true)
    await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
    await expect(current).toHaveText(text)
    await expect.poll(() => current.getByRole('heading').evaluate(element =>
      Number.parseFloat(getComputedStyle(element).fontSize))).toBeLessThan(size)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('status')).toHaveText('Playing')
    await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
    await expect(page.getByTestId('previous-cue').getByText(preview, { exact: true })).toBeVisible()
    await expect(current).toHaveText(text)
    expect(await page.evaluate(() => Object.values(localStorage).some(value => value.includes('saved line')))).toBe(false)
    await noOverflow(page)
    await capture(page, info.outputPath('long-saved-cue.png'))
  })

  test('Tools is the sole normal header control and Escape dismisses its menu before route Back', async ({ page }, info) => {
    await page.goto('/receive')
    const tools = page.getByRole('button', { name: 'Tools', exact: true })
    await expect(page.getByRole('banner').getByRole('button')).toHaveCount(1)
    const history = await page.evaluate(() => ({ length: window.history.length, index: window.history.state.idx }))
    for (let index = 0; index < 3; index++) {
      await tools.press('Enter')
      const menu = page.getByRole('menu', { name: 'Live tools', exact: true })
      await expect(menu.getByRole('menuitem')).toHaveCount(2)
      await expect(menu.getByRole('menuitem', { name: 'Settings', exact: true })).toBeFocused()
      await noOverflow(page)
      if (!index) {
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
        await capture(page, info.outputPath('compact-tools.png'))
      }
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(tools).toBeFocused()
      await expect(page).toHaveURL('/receive')
    }
    // Toolkit owns one reusable transient entry; a dismissed forward entry is
    // not another route/current position and is removed by the next route push.
    expect(await page.evaluate(() => window.history.length)).toBeLessThanOrEqual(history.length + 1)
    expect(await page.evaluate(() => window.history.state.idx)).toBe(history.index)
  })
}
