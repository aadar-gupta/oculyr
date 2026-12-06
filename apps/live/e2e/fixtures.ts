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

export async function pressButton(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true })
  await button.focus()
  await button.press('Enter')
}

export async function headerAction(page: Page, name: 'Home' | 'Settings') {
  const button = page.getByRole('banner').getByRole('button', { name, exact: true })
  await button.focus()
  await button.press('Enter')
}

export async function startManual(page: Page, id = 'first-light') {
  await page.goto(`/scripts/${id}`)
  await page.getByRole('button', { name: /^Manual\b/ }).click()
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText('Playing')
  await expect(page.getByRole('region', { name: 'Performance cues' })).toBeFocused()
}

export async function openTiming(page: Page, mode: 'bpm' | 'time' = 'bpm', tap = false) {
  await page.goto(mode === 'time' ? '/scripts/opening-notes' : '/scripts/first-light')
  if (mode === 'time') {
    await page.getByRole('button', { name: /^Time\b/ }).click()
  } else {
    await page.getByRole('button', { name: /^BPM\b/ }).click()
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
  await pressButton(page, 'Continue')
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText(/^(Playing|Count in)/)
}

export async function railAction(page: Page, name: string, direction: 'ArrowLeft' | 'ArrowRight' = 'ArrowRight') {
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
  expect(await page.evaluate(() => ({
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
