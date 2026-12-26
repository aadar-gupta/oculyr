import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import { FIRST_ID, SPEECH_ID, installSyntheticSessions, receiveSample } from './receive-fixtures.js'
import { installSyntheticGlasses } from './glasses-fixtures.js'

export { FIRST_ID, SPEECH_ID, LONG_ID, receiveSample, sampleScript } from './receive-fixtures.js'

export const test = base.extend<{ runtimeErrors: string[]; expectedSessionRateLimit: boolean; expectedGlassesRestoreFailure: boolean }>({
  expectedSessionRateLimit: [false, { option: true }],
  expectedGlassesRestoreFailure: [false, { option: true }],
  runtimeErrors: [async ({ page, expectedSessionRateLimit, expectedGlassesRestoreFailure }, use) => {
    await installSyntheticSessions(page)
    await installSyntheticGlasses(page)
    const errors: string[] = []
    let rateLimitErrors = 0
    let restoreFailures = 0
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() !== 'error') return
      const text = message.text()
      if (expectedGlassesRestoreFailure
        && text === 'Failed to load resource: the server responded with a status of 503 (Service Unavailable)'
        && message.location().url === 'http://127.0.0.1:55321/functions/v1/connect/glasses/device') {
        restoreFailures++
        return
      }
      if (expectedSessionRateLimit
        && text === 'Failed to load resource: the server responded with a status of 429 (Too Many Requests)'
        && message.location().url === 'http://127.0.0.1:55321/functions/v1/connect/handoffs') {
        rateLimitErrors++
        return
      }
      const expectedFontDenial = text.startsWith("Loading the stylesheet 'https://fonts.googleapis.com/css2?family=Noto+Sans:")
        && text.includes('violates the following Content Security Policy directive:')
        && text.includes('The action has been blocked.')
      if (!expectedFontDenial) errors.push(text)
    })
    await use(errors)
    if (expectedSessionRateLimit) expect(rateLimitErrors, 'Only the deliberate session 429 is expected').toBe(1)
    if (expectedGlassesRestoreFailure) expect(restoreFailures, 'Only the deliberate remembered-device 503 is expected').toBe(1)
    expect(errors, 'No browser runtime or console errors').toEqual([])
  }, { auto: true }],
})
export { expect }

export async function visitLive(page: Page, path: string) {
  const url = new URL(path, 'http://127.0.0.1:4174')
  const match = /^\/scripts\/([^/]+)(?:\/(bpm|timing|perform|controls))?$/.exec(url.pathname)
  if (!match || ![FIRST_ID, SPEECH_ID, '33333333-3333-4333-8333-333333333333'].includes(match[1]!)) {
    await page.goto(path)
    if (url.pathname === '/settings') await expect(page.getByRole('button', { name: /^Surroundings\b/ })).toBeFocused()
    return
  }
  const script = await receiveSample(page, match[1]!)
  const stage = match[2]
  if (!stage) return
  if (stage === 'bpm') {
    if (script.textType !== 'song') { await page.goto(path); return }
    await selectSyncMode(page, 'BPM'); return
  }
  if (stage === 'timing') {
    await selectSyncMode(page, script.textType === 'song' ? 'BPM' : 'Time')
    if (script.textType === 'song') await page.getByRole('button', {
      name: url.search.includes('input=tap') ? /^Tap sync\b/ : 'Set BPM', exact: !url.search.includes('input=tap'),
    }).click()
    else if (url.search.includes('input=tap')) await pressButton(page, 'Tap sync')
    await expect(page).toHaveURL(url.pathname + url.search)
    await expect(url.search.includes('input=tap')
      ? page.getByRole('button', { name: 'Tap', exact: true }) : page.getByRole('slider')).toBeFocused()
    return
  }
  await selectSyncMode(page, 'Manual')
  if (stage === 'controls') await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
}

export async function toolAction(page: Page, name: 'Help' | 'Settings' | 'Dark surroundings') {
  if (name === 'Dark surroundings') {
    const previous = page.url()
    await toolAction(page, 'Settings')
    await page.getByRole('button', { name: /^Surroundings/ }).press('Enter')
    await expect(page.locator('.live-display')).toHaveAttribute('data-surroundings', 'dark')
    await page.goBack()
    await expect(page).toHaveURL(previous)
    return
  }
  const tools = page.getByRole('button', { name: 'Tools', exact: true })
  await tools.press('Enter')
  const action = page.getByRole('menuitem', { name, exact: true })
  await expect(action).toBeVisible()
  await action.press('Enter')
  if (name === 'Settings') await expect(page).toHaveURL('/settings')
}

export async function advancedField(page: Page, label: string) {
  const field = page.getByRole('textbox', { name: label, exact: true })
  for (let index = 0; index < 4 && !await field.isVisible(); index++) {
    const next = page.getByRole('button', { name: 'Next timing fields page', exact: true })
    if (await next.isEnabled()) await next.click()
    else {
      const previous = page.getByRole('button', { name: 'Previous timing fields page', exact: true })
      while (await previous.isEnabled()) await previous.click()
    }
  }
  await expect(field).toBeVisible()
  return field
}

export async function setting(page: Page, name: string) {
  const field = page.getByRole('button', { name: new RegExp(`^${name}\\b`) })
    .or(page.getByRole('switch', { name, exact: true }))
  await expect(field).toBeVisible()
  await field.focus()
  return field
}

export async function selectSyncMode(page: Page, mode: 'BPM' | 'Manual' | 'Time') {
  const current = page.getByRole('main').locator('[data-oculyr-primary]')
  await expect(current).toHaveAttribute('data-sync-mode', /^(BPM|Manual|Time)$/)
  const selected = await current.getAttribute('data-sync-mode')
  if (selected !== mode) {
    const order = new URL(page.url()).pathname.includes(FIRST_ID) ? ['BPM', 'Manual'] : ['Manual', 'Time']
    expect(order).toContain(mode)
    await current.press(order.indexOf(mode) > order.indexOf(selected!) ? 'ArrowRight' : 'ArrowLeft')
  }
  const target = page.getByRole('button', { name: new RegExp(`^${mode}\\b`) })
  await expect(target).toBeFocused()
  await target.press('Enter')
  await expect(page).toHaveURL(mode === 'Manual' ? /\/perform$/ : mode === 'BPM' ? /\/bpm$/ : /\/timing$/)
  if (mode === 'Manual') await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
  else if (mode === 'BPM') await expect(page.getByRole('button', { name: 'Set BPM', exact: true })).toBeFocused()
  else await expect(page.getByRole('slider', { name: 'Duration dial' })).toBeFocused()
}

export async function pressButton(page: Page, name: string) {
  let target = name
  if (new URL(page.url()).pathname.endsWith('/perform') && ['Pause', 'Resume', 'Restart', 'Adjust sync', 'End session'].includes(name)) {
    await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
    await expect(page).toHaveURL(/\/controls$/)
    if (name === 'Pause') return
  }
  if (new URL(page.url()).pathname.endsWith('/controls')) {
    target = name === 'Adjust sync'
      ? (await page.getByRole('button', { name: /^Use (BPM|Time|Manual)$/ }).innerText()).trim() : name
  }
  if (new URL(page.url()).pathname.endsWith('/timing') && ['Advanced', 'Tap sync', 'Continue', 'Done'].includes(target)) {
    const requested = page.getByRole('button', { name: target, exact: true })
    const options = page.getByRole('button', { name: 'Options', exact: true })
    await expect.poll(async () => await requested.isVisible() || await options.isVisible()).toBe(true)
    if (new URL(page.url()).searchParams.get('view') !== 'options') {
      await expect(options).toBeVisible()
      await options.focus()
      await options.press('Enter')
    }
    await expect(requested).toBeVisible()
  }
  const stateAction = /^(Resume|Restart|Adjust BPM|Adjust time)$/.test(target)
  const button = page.getByRole('button', {
    name: stateAction ? new RegExp(`^${target}\\b`) : target, exact: !stateAction,
  })
  await expect(button).toBeVisible()
  await expect.poll(() => button.evaluate(element => !element.closest('[inert]'))).toBe(true)
  await button.focus()
  await button.press('Enter')
  if (target === 'Advanced') await page.getByRole('button', { name: /^Exact / }).press('Enter')
  if (target === 'End session' && new URL(page.url()).pathname.endsWith('/controls')) {
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).press('Enter')
  }
  if (target === 'Options') await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible()
  if (target === 'Done') await expect(page.getByRole('slider')).toBeFocused()
  if (['Resume', 'Restart'].includes(target) && new URL(page.url()).pathname.includes('/scripts/')) {
    await expect(page).toHaveURL(/\/perform$/)
    await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
  }
}

export async function adjustDial(page: Page, steps: number) {
  const dial = page.getByRole('slider')
  for (let index = 0; index < Math.abs(steps); index++) await dial.press(steps > 0 ? 'ArrowRight' : 'ArrowLeft')
}

export async function headerAction(page: Page, name: 'Home' | 'Settings') {
  const header = page.getByRole('banner')
  if (name === 'Settings') { await toolAction(page, 'Settings'); return }
  const button = header.getByRole('link', { name: 'Oculyr Live Home', exact: true })
  await button.focus()
  await button.press('Enter')
}

export async function startManual(page: Page, id = FIRST_ID) {
  await receiveSample(page, id)
  await selectSyncMode(page, 'Manual')
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText('Playing')
  await expect(page.locator('.live-action-dock [data-oculyr-primary]')).toBeFocused()
}

export async function openTiming(page: Page, mode: 'bpm' | 'time' = 'bpm', tap = false) {
  await receiveSample(page, mode === 'time' ? SPEECH_ID : FIRST_ID)
  if (mode === 'time') {
    await selectSyncMode(page, 'Time')
    if (tap) await pressButton(page, 'Tap sync')
  } else {
    await selectSyncMode(page, 'BPM')
    await page.getByRole('button', { name: tap ? /^Tap sync\b/ : /^Set BPM$/ }).click()
  }
  await expect(tap ? page.getByRole('button', { name: 'Tap', exact: true }) : page.getByRole('slider')).toBeFocused()
}

export async function openAdvanced(page: Page) {
  await pressButton(page, 'Advanced')
  await expect(page.getByRole('textbox', { name: /^Exact/ })).toBeFocused()
}

export async function setExact(page: Page, value: string) {
  await openAdvanced(page)
  const input = page.getByRole('textbox', { name: /^Exact/ })
  await input.fill(value)
  await input.press('Enter')
  await pressButton(page, 'Apply options')
  await expect(page.getByRole('slider')).toBeFocused()
}

export async function launch(page: Page) {
  const dial = page.getByRole('slider')
  const confirm = page.getByRole('button', { name: 'Continue', exact: true })
  const options = page.getByRole('button', { name: 'Options', exact: true })
  await expect.poll(async () => await dial.isVisible() || await confirm.isVisible() || await options.isVisible()).toBe(true)
  if (await dial.isVisible()) await dial.press('Enter')
  else await pressButton(page, 'Continue')
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText(/^(Playing|Count in)/)
}

export async function railAction(page: Page, name: string, direction: 'ArrowLeft' | 'ArrowRight' = 'ArrowRight') {
  if (/(\/perform|\/controls)$/.test(new URL(page.url()).pathname)) return pressButton(page, name)
  const action = page.getByRole('main').getByRole('button', { name, exact: true })
  await expect.poll(async () => {
    if (await action.evaluate(element => element === document.activeElement)) return true
    const horizontal = await action.evaluate((element, fallback) => {
      const focused = document.activeElement
      if (!focused) return fallback
      const target = element.getBoundingClientRect()
      const current = focused.getBoundingClientRect()
      const dy = target.y + target.height / 2 - current.y - current.height / 2
      if (Math.abs(dy) > Math.min(target.height, current.height) / 2) return dy < 0 ? 'ArrowUp' : 'ArrowDown'
      return target.x < current.x ? 'ArrowLeft' : 'ArrowRight'
    }, direction)
    await page.keyboard.press(horizontal)
    return action.evaluate(element => element === document.activeElement)
  }).toBe(true)
  await expect(action).toBeFocused()
  await page.keyboard.press('Enter')
}

export async function noOverflow(page: Page) {
  const viewport = page.viewportSize()!
  const displaySize = Math.min(600, viewport.width, viewport.height)
  await expect.poll(() => page.evaluate(() => ({
    width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
    height: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight,
  }))).toEqual({
    width: page.viewportSize()!.width, scrollWidth: page.viewportSize()!.width,
    height: page.viewportSize()!.height, scrollHeight: page.viewportSize()!.height,
  })
  await expect.poll(() => page.locator('.live-frame').evaluate(element => {
    const bounds = element.getBoundingClientRect()
    return { width: bounds.width, height: bounds.height }
  })).toEqual({ width: displaySize, height: displaySize })
}

export async function capture(page: Page, path: string) {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations()
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => undefined)))
  })
  await page.screenshot({ path, animations: 'disabled' })
}
