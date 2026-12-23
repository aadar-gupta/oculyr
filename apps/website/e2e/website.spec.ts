import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { routes } from '../src/render'

test('reduced motion applies theme colors atomically without inherited transitions', async ({ page }) => {
  await page.goto('/')
  const button = page.getByRole('button', { name: 'Switch color theme' })
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await button.focus()
  for (const theme of ['light', 'dark']) {
    // Read in the same task as activation: waiting for settled colors would
    // conceal an inherited color transition that briefly loses contrast.
    const state = await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>('.theme')!
      button.click()
      const elements = [document.body, ...document.querySelectorAll('.journey h3')]
      return {
        theme: document.documentElement.dataset.theme,
        pressed: button.getAttribute('aria-pressed'),
        background: getComputedStyle(document.body).backgroundColor,
        colors: elements.map(element => getComputedStyle(element).color),
        transitions: elements.map(element => getComputedStyle(element).transitionProperty),
      }
    })
    const ink = theme === 'light' ? 'rgb(8, 11, 16)' : 'rgb(245, 247, 250)'
    expect(state).toEqual({
      theme, pressed: String(theme === 'light'),
      background: theme === 'light' ? 'rgb(245, 247, 250)' : 'rgb(8, 11, 16)',
      colors: Array(5).fill(ink), transitions: Array(5).fill('none'),
    })
    await expect(button).toBeFocused()
  }
})

test('public routes, loaded assets, accessible navigation and responsive layout', async ({ page }, info) => {
  const badAssets: string[] = []
  page.on('response', response => {
    const { pathname } = new URL(response.url())
    if (response.status() >= 400 && /^\/(images|scripts|_astro)\//.test(pathname)) badAssets.push(pathname)
  })
  for (const path of Object.keys(routes)) {
    const response = await page.goto('/' + path)
    expect(response?.ok(), path).toBeTruthy()
    await expect(page.locator('h1')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true)
    expect(await page.evaluate(() => [...document.images].every(img => !img.complete || img.naturalWidth > 0))).toBe(true)
  }
  expect(badAssets).toEqual([])
  await page.goto('/')
  await page.locator('main img').evaluateAll(images => {
    for (const image of images) (image as HTMLImageElement).loading = 'eager'
  })
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(image => image.decode()))
  })
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  await page.screenshot({ path: info.outputPath('home.png'), fullPage: true })
  await page.getByRole('button', { name: 'Switch color theme' }).click()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
})

test('600px canvas with manual, time and BPM playback', async ({ page }) => {
  await page.goto('/#demo')
  const canvas = page.locator('[data-canvas]')
  expect(await canvas.evaluate(el => [getComputedStyle(el).width, getComputedStyle(el).height])).toEqual(['600px', '600px'])
  await page.getByRole('button', { name: 'Start playback' }).click()
  await page.getByRole('button', { name: 'Next cue' }).click()
  await expect(page.locator('[data-cue]')).toHaveText('Find your rhythm.')
  await page.getByRole('button', { name: 'Previous cue' }).click()
  await expect(page.locator('[data-cue]')).toHaveText('Take a breath.')
  await page.getByLabel('Cue layout').selectOption('single')
  await expect(page.locator('[data-next]')).toBeEmpty()

  const synchronization = page.getByRole('combobox', { name: 'Synchronization', exact: true })
  await synchronization.selectOption('time')
  await page.getByLabel('Seconds per cue').fill('1')
  await page.getByRole('button', { name: 'Start playback' }).click()
  await expect(page.locator('[data-count]')).toHaveText('2 / 4', { timeout: 3000 })
  await page.getByRole('button', { name: 'Simulate select' }).click()
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()

  await synchronization.selectOption('bpm')
  await page.getByLabel('BPM', { exact: true }).fill('300')
  await page.getByLabel('Beats per cue').fill('4')
  await page.getByRole('button', { name: 'Start playback' }).click()
  await expect(page.locator('[data-count]')).toHaveText('2 / 4', { timeout: 3000 })
  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(page.locator('[data-count]')).toHaveText('1 / 4')
})
