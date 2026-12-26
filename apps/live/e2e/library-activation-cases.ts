import { toolAction } from './fixtures.js'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.js'
import { approveSyntheticGlasses, syntheticLibrary } from './glasses-fixtures.js'
import { claimEnvelope, sampleScript } from './receive-fixtures.js'

const textId = (index: number) => `55555555-5555-4555-8555-${String(index + 1).padStart(12, '0')}`
const textName = (index: number) => `Selection test ${String(index + 1).padStart(2, '0')}`
async function directionalFocus(page: Page, target: ReturnType<Page['getByRole']>, direction: 'ArrowDown' | 'ArrowUp' | 'ArrowRight') {
  const geometry = await target.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return { target: element.getAttribute('aria-label'), x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
      pointerEvents: style.pointerEvents, opacity: style.opacity, inert: Boolean(element.closest('[inert]')) }
  })
  await expect.poll(async () => {
    if (await target.evaluate(element => element === document.activeElement)) return true
    await page.keyboard.press(direction)
    return target.evaluate(element => element === document.activeElement)
  }, { message: JSON.stringify(geometry) }).toBe(true)
}
async function consumeFollowupClick(page: Page) {
  await page.evaluate(() => document.addEventListener('click', event => {
    // Model a host consuming the secondary click, not the originating Select.
    if (!event.isTrusted && event.detail === 0) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }, true))
}
async function library(page: Page, surroundings: 'light' | 'dark') {
  const headers = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4174' }
  const bundle = (index: number) => claimEnvelope(sampleScript(undefined, {
    id: textId(index), title: textName(index), textType: 'speech', defaultMode: 'manual', folderId: null,
  }), textId(index))
  await page.route('http://127.0.0.1:55321/functions/v1/connect/glasses/**', async route => {
    if (route.request().method() !== 'POST') { await route.fallback(); return }
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/library')) {
      await route.fulfill({ headers, json: syntheticLibrary(null, null, [],
        Array.from({ length: 12 }, (_, index) => bundle(index).script)) }); return
    }
    const index = Array.from({ length: 12 }, (_, i) => i).find(i => path.endsWith('/texts/' + textId(i)))
    if (index !== undefined) {
      const snapshot = bundle(index)
      await route.fulfill({ headers, json: { script: snapshot.script, cues: snapshot.cues } }); return
    }
    await route.fallback()
  })
  await page.goto('/')
  if (surroundings === 'dark') await toolAction(page, 'Dark surroundings')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).press('Enter')
  approveSyntheticGlasses(page)
  const region = page.getByRole('region', { name: 'Saved library', exact: true })
  await expect(region.getByRole('button')).toHaveCount(12)
  await expect(region.getByRole('button').first()).toBeFocused()
  await expect(page.locator('body')).toHaveCSS('touch-action', 'auto')
  await consumeFollowupClick(page)
  return region
}

export function libraryActivationCases() {
  for (const surroundings of ['light', 'dark'] as const) {
  test.describe(`${surroundings} row and action activation`, () => {
    test('default input mode preserves folder Select, Tools Select and system Back', async ({ page }) => {
      await page.goto('/')
      if (surroundings === 'dark') await toolAction(page, 'Dark surroundings')
      await page.getByRole('button', { name: 'Connect glasses', exact: true }).press('Enter')
      approveSyntheticGlasses(page)
      const list = page.getByRole('region', { name: 'Saved library', exact: true })
      const folder = list.getByRole('button', { name: 'Speeches Folder', exact: true })
      await expect(folder).toBeVisible()
      await expect(page.locator('body')).toHaveCSS('touch-action', 'auto')
      await folder.focus()
      await page.keyboard.down('Enter')
      await expect(list).toBeVisible()
      await page.keyboard.up('Enter')
      await expect(page.getByRole('region', { name: 'Folder contents', exact: true })).toBeVisible()
      await expect(page.locator('body')).toHaveCSS('touch-action', 'auto')
      await page.goBack()
      await expect(folder).toBeFocused()
      const tools = page.getByRole('button', { name: 'Tools', exact: true })
      await tools.focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeFocused()
      await expect(page.locator('body')).toHaveCSS('touch-action', 'auto')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
      await expect(tools).toBeFocused()
      await expect(list).toBeVisible()
      await expect(page).toHaveURL('/')
    })

    for (const index of [0, 5, 11]) {
      test(`Select opens precisely text ${index + 1}, not its neighbor`, async ({ page }) => {
        const list = await library(page, surroundings)
        const rows = list.getByRole('button')
        for (let position = 1; position <= index; position++) await directionalFocus(page, rows.nth(position), 'ArrowDown')
        const requested: string[] = []
        page.on('request', request => {
          const match = /\/functions\/v1\/connect\/glasses\/texts\/([^/]+)$/.exec(new URL(request.url()).pathname)
          if (match && request.method() === 'POST') requested.push(match[1]!)
        })
        await page.keyboard.press('Enter')
        await expect.poll(() => requested.length).toBe(1)
        expect(requested).toEqual([textId(index)])
        await expect(page).toHaveURL('/scripts/' + textId(index))
        await expect(page.getByText(textName(index).toUpperCase(), { exact: true })).toBeVisible()
      })
    }
    test('directional input reaches and selects top Settings and the final settings row', async ({ page }) => {
      await library(page, surroundings)
      const banner = page.getByRole('banner')
      await expect.poll(async () => {
        if (await banner.evaluate(element => element.contains(document.activeElement))) return true
        await page.keyboard.press('ArrowUp')
        return banner.evaluate(element => element.contains(document.activeElement))
      }).toBe(true)
      const settings = banner.getByRole('button', { name: 'Tools', exact: true })
      await expect.poll(async () => {
        if (await settings.evaluate(element => element === document.activeElement)) return true
        await page.keyboard.press('ArrowRight')
        return settings.evaluate(element => element === document.activeElement)
      }).toBe(true)
      await page.keyboard.press('Enter')
      await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL('/settings')
      const menu = page.getByRole('region', { name: 'Display preferences' })
      const rows = menu.getByRole('button').or(menu.getByRole('switch'))
      await expect(rows.first()).toBeFocused()
      for (let index = 1; index < 9; index++) {
        await directionalFocus(page, rows.nth(index), 'ArrowDown')
      }
      const last = page.getByRole('switch', { name: 'Playback status', exact: true })
      const checked = await last.getAttribute('aria-checked')
      await page.keyboard.press('Enter')
      await expect(last).toHaveAttribute('aria-checked', checked === 'true' ? 'false' : 'true')
      for (let index = 7; index >= 0; index--) await directionalFocus(page, rows.nth(index), 'ArrowUp')
      await expect.poll(async () => {
        if (await banner.evaluate(element => element.contains(document.activeElement))) return true
        await page.keyboard.press('ArrowUp')
        return banner.evaluate(element => element.contains(document.activeElement))
      }).toBe(true)
      const home = banner.getByRole('link', { name: 'Oculyr Live Home', exact: true })
      await expect.poll(async () => {
        if (await home.evaluate(element => element === document.activeElement)) return true
        await page.keyboard.press('ArrowLeft')
        return home.evaluate(element => element === document.activeElement)
      }).toBe(true)
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL('/')
      await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
    })
    test('directional input reaches bottom Refresh and Disconnect without opening a neighboring text', async ({ page }) => {
      const list = await library(page, surroundings)
      for (let index = 1; index < 12; index++) await directionalFocus(page, list.getByRole('button').nth(index), 'ArrowDown')
      await expect(list.getByRole('button').last()).toBeFocused()
      const refresh = page.getByRole('button', { name: 'Refresh library', exact: true })
      const disconnect = page.getByRole('button', { name: 'Disconnect glasses', exact: true })
      await expect.poll(async () => {
        if (await refresh.evaluate(element => element === document.activeElement) ||
          await disconnect.evaluate(element => element === document.activeElement)) return true
        await page.keyboard.press('ArrowDown')
        return await refresh.evaluate(element => element === document.activeElement) ||
          await disconnect.evaluate(element => element === document.activeElement)
      }).toBe(true)
      if (await disconnect.evaluate(element => element === document.activeElement)) await page.keyboard.press('ArrowLeft')
      await expect(refresh).toBeFocused()
      const reply = page.waitForResponse(response => new URL(response.url()).pathname === '/functions/v1/connect/glasses/library')
      await page.keyboard.press('Enter')
      expect((await reply).status()).toBe(200)
      await expect(refresh).toBeEnabled()
      await expect(page).toHaveURL('/')
      await page.keyboard.press('ArrowRight')
      await expect(page.getByRole('button', { name: 'Disconnect glasses', exact: true })).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('button', { name: 'Connect glasses', exact: true })).toBeVisible()
    })
  })
  }
}
