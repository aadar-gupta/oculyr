import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'

export const test = base.extend<{ runtimeErrors: string[] }>({
  runtimeErrors: [async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await use(errors)
    expect(errors, 'No browser runtime or console errors').toEqual([])
  }, { auto: true }],
})
export { expect }

export async function selectSyncMode(page: Page, mode: 'BPM' | 'Manual' | 'Time') {
  const current = page.getByRole('main').locator('[data-oculyr-primary]')
  await expect(current).toHaveAttribute('data-sync-mode', /^(BPM|Manual|Time)$/)
  const selected = await current.getAttribute('data-sync-mode')
  if (selected !== mode) {
    const order = new URL(page.url()).pathname.includes('first-light') ? ['BPM', 'Manual'] : ['Manual', 'Time']
    expect(order).toContain(mode)
    await current.press(order.indexOf(mode) > order.indexOf(selected!) ? 'ArrowRight' : 'ArrowLeft')
  }
  const target = page.getByRole('button', { name: new RegExp(`^${mode}\\b`) })
  await expect(target).toBeFocused()
  await target.press('Enter')
}

export async function pressButton(page: Page, name: string) {
  let target = name
  if (new URL(page.url()).pathname.endsWith('/perform') && ['Pause', 'Resume', 'Restart', 'Adjust sync', 'Exit'].includes(name)) {
    await page.getByRole('region', { name: 'Performance cues' }).press('Enter')
    await expect(page).toHaveURL(/\/controls$/)
    await expect(page.getByRole('region', { name: 'Performance controls', exact: true })).toBeVisible()
    if (name === 'Pause') return
  }
  if (new URL(page.url()).pathname.endsWith('/controls')) {
    target = name === 'Adjust sync'
      ? (await page.getByRole('button', { name: /^Use (BPM|Time|Manual)$/ }).innerText()).trim() : name
  }
  if (new URL(page.url()).pathname.endsWith('/timing')
    && ['Advanced', 'Tap sync', 'Continue'].includes(target)) {
    const requested = page.getByRole('button', { name: target, exact: true })
    const options = page.getByRole('button', { name: 'Options', exact: true })
    await expect(requested.or(options)).toBeVisible()
    if (!await requested.isVisible()) {
      await options.press('Enter')
      await expect(requested).toBeVisible()
    }
  }
  const stateAction = target === 'Resume' || target === 'Restart'
  const button = page.getByRole('button', {
    name: stateAction ? new RegExp(`^${target}\\b`) : target, exact: !stateAction,
  })
  await button.focus()
  await button.press('Enter')
  if (target === 'Done') await expect(page.getByRole('slider')).toBeFocused()
  if (['Resume', 'Restart'].includes(target) && new URL(page.url()).pathname.includes('/scripts/')) {
    await expect(page).toHaveURL(/\/perform$/)
    await expect(page.getByRole('region', { name: 'Performance cues' })).toBeFocused()
  }
}

export async function adjustDial(page: Page, steps: number) {
  const dial = page.getByRole('slider')
  for (let index = 0; index < Math.abs(steps); index++) await dial.press(steps > 0 ? 'ArrowRight' : 'ArrowLeft')
}

export async function headerAction(page: Page, name: 'Home' | 'Settings') {
  const header = page.getByRole('banner')
  const button = name === 'Home' ? header.getByRole('link', { name: 'Oculyr Live Home', exact: true })
    : header.getByRole('button', { name: 'Settings', exact: true })
  await button.focus()
  await button.press('Enter')
}

export async function startManual(page: Page, id = 'first-light') {
  await page.goto(`/scripts/${id}`)
  await selectSyncMode(page, 'Manual')
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText('Playing')
  await expect(page.getByRole('region', { name: 'Performance cues' })).toBeFocused()
}

export async function openTiming(page: Page, mode: 'bpm' | 'time' = 'bpm', tap = false) {
  await page.goto(mode === 'time' ? '/scripts/opening-notes' : '/scripts/first-light')
  if (mode === 'time') {
    await selectSyncMode(page, 'Time')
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
  if (await page.getByRole('slider').isVisible()) await page.getByRole('slider').press('Enter')
  else await pressButton(page, 'Continue')
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText(/^(Playing|Count in)/)
}

export async function railAction(page: Page, name: string, direction: 'ArrowLeft' | 'ArrowRight' = 'ArrowRight') {
  if (new URL(page.url()).pathname.endsWith('/perform')) return pressButton(page, name)
  const action = page.getByRole('main').getByRole('button', { name, exact: true })
  await expect.poll(async () => {
    if (await action.evaluate(element => element === document.activeElement)) return true
    const onText = await page.getByRole('region', { name: 'Performance cues' })
      .evaluateAll(elements => elements.some(element => element === document.activeElement))
    const horizontal = onText ? direction : await action.evaluate((element, fallback) => {
      const focused = document.activeElement
      if (!focused) return fallback
      return element.getBoundingClientRect().x < focused.getBoundingClientRect().x ? 'ArrowLeft' : 'ArrowRight'
    }, direction)
    await page.keyboard.press(onText ? 'ArrowDown' : horizontal)
    return action.evaluate(element => element === document.activeElement)
  }).toBe(true)
  await expect(action).toBeFocused()
  await page.keyboard.press('Enter')
}

export async function noOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => ({
    width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
    height: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight,
  }))).toEqual({
    width: page.viewportSize()!.width, scrollWidth: page.viewportSize()!.width,
    height: page.viewportSize()!.height, scrollHeight: page.viewportSize()!.height,
  })
}

export async function capture(page: Page, path: string) {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations()
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => undefined)))
  })
  await page.screenshot({ path, animations: 'disabled' })
}
