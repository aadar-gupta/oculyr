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

test('Products uses one consistent caret and preserves native keyboard dropdown behavior', async ({ page, isMobile }) => {
  await page.goto('/')
  if (isMobile) {
    const menu = page.locator('.mobile-nav')
    await menu.locator('summary').click()
    await expect(menu.getByRole('link', { name: 'Oculyr Studio', exact: true })).toBeVisible()
    await menu.locator('summary').press('Escape')
    await expect(menu).not.toHaveAttribute('open', '')
    await expect(menu.locator('summary')).toBeFocused()
    return
  }
  const products = page.locator('.products-menu')
  const summary = products.locator('summary')
  await expect(summary).toHaveAccessibleName('Products')
  await expect(summary.locator('svg.menu-caret')).toHaveCount(1)
  await expect(summary).toHaveCSS('list-style-type', 'none')
  expect(await summary.evaluate(el => getComputedStyle(el, '::after').content)).toBe('none')
  await summary.focus(); await summary.press('Enter')
  await expect(products).toHaveAttribute('open', '')
  await expect(products.locator('.menu-caret')).toHaveCSS('transform', 'matrix(-1, 0, 0, -1, 0, 0)')
  await page.keyboard.press('Tab')
  await expect(products.getByRole('link', { name: /Oculyr Live/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(summary).toBeFocused()
  await expect(products).not.toHaveAttribute('open', '')
  await expect(products.locator('.menu-caret')).toHaveCSS('transform', 'none')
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

test.beforeEach(async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', async route => {
    await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Player fixture</title><body>Player fixture</body></html>' })
  })
})

test('square demo is local and only Getting started embeds YouTube', async ({ page }) => {
  const external: string[] = []
  page.on('request', request => {
    const hostname = new URL(request.url()).hostname
    if (/youtube|ytimg|googlevideo|google\.com/.test(hostname)) external.push(request.url())
  })
  await page.goto('/')
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(external).toEqual([])
  const video = page.locator('#how-it-works video')
  await expect(video).toBeVisible()
  await expect(video).toHaveJSProperty('controls', false)
  await expect(video).toHaveJSProperty('loop', true)
  await expect(video).toHaveJSProperty('defaultMuted', false)
  await page.getByRole('link', { name: 'Watch demo', exact: true }).first().click()
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveJSProperty('muted', false)
  const showFraction = async (fraction: number) => {
    await video.evaluate((element, ratio) => {
      const rect = element.getBoundingClientRect()
      window.scrollBy({ top: rect.top - innerHeight + rect.height * ratio, behavior: 'instant' })
    }, fraction)
  }
  await showFraction(0.55)
  await expect(video).toHaveJSProperty('paused', false)
  await showFraction(0.45)
  await expect(video).toHaveJSProperty('paused', true)
  await video.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await expect(video).toHaveJSProperty('paused', false)
  await page.getByRole('button', { name: 'Mute demo', exact: true }).click()
  await expect(video).toHaveJSProperty('muted', true)
  await page.getByRole('button', { name: 'Unmute demo' }).click()
  await expect(video).toHaveJSProperty('muted', false)
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0)
  await page.goto('/getting-started')
  await expect(page.getByRole('link', { name: 'Watch on YouTube', exact: true }))
    .toHaveAttribute('href', 'https://www.youtube.com/watch?v=4IFDHNcSiZo')
  const frame = page.getByTitle('Oculyr Demo on YouTube', { exact: true })
  await expect(frame).toHaveCount(1)
  await expect(frame).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/4IFDHNcSiZo?autoplay=0&playsinline=1&rel=0')
  await expect(frame).not.toHaveAttribute('allow', /autoplay|camera|microphone/)
  await expect.poll(() => external.length).toBe(1)
  await page.getByRole('contentinfo').getByRole('link', { name: 'Contact', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Contact', exact: true })).toBeVisible()
  await expect(frame).toHaveCount(0)
  await page.getByRole('contentinfo').getByRole('link', { name: 'Oculyr', exact: true }).click()
  await expect(video).toBeVisible()
  await expect(frame).toHaveCount(0)
  expect(external).toHaveLength(1)
})

test('product previews and changelogs link to contact and the third-party listing accessibly', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('[data-demo]')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'See what a cue feels like.', exact: true })).toHaveCount(0)
  await expect(page.locator('link[href="/styles.css"]')).toHaveCount(0)
  await expect(page.locator('.demo-feature')).toHaveCSS('display', 'grid')
  await expect(page.locator('.hero-lens')).toHaveCSS('position', 'absolute')
  for (const product of ['studio', 'live']) {
    const card = page.locator(`#${product}`)
    const width = await card.evaluate(element => element.clientWidth)
    expect(await card.locator('.product-art img').evaluate(image => image.clientWidth)).toBe(width)
  }
  await expect(page.locator('#studio img')).toHaveAttribute('src', '/images/studio/library.png')
  await expect(page.locator('#studio .studio-screen')).toHaveAttribute('href', '/images/studio/library.png')
  await expect(page.locator('#live img')).toHaveAttribute('src', '/images/live-finished.png')
  await expect(page.locator('.hero-frame')).toBeVisible()
  await expect(page.locator('.hero-lens')).toBeVisible()
  await expect(page.locator('.hero-lens')).toHaveAttribute('src', '/images/live-song.webp')
  await page.locator('#studio').getByRole('link', { name: /What’s new in Studio/ }).click()
  await expect(page.locator('#studio .change-list>li')).toHaveCount(5)
  await expect(page.locator('#live .change-list>li')).toHaveCount(5)
  await expect(page.locator('#studio')).toContainText('8679b08')
  await expect(page.locator('#live')).toContainText('e6cfdc1')
  await page.getByRole('navigation', { name: 'Product changelogs' }).getByRole('link', { name: 'Live updates', exact: true }).click()
  await expect(page).toHaveURL(/\/changelog#live$/)
  for (const path of ['/changelog', '/contact', '/studio', '/live']) {
    await page.goto(path)
    for (const theme of ['dark', 'light']) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.getByRole('button', { name: 'Switch color theme' }).click()
    }
  }
  await expect(page.getByRole('link', { name: 'View on MetaGlassApps', exact: true }))
    .toHaveAttribute('href', 'https://metaglassapps.com/app/oculyr-live')
  await page.goto('/contact')
  await expect(page.getByRole('link', { name: 'oculyr.app@gmail.com', exact: true }))
    .toHaveAttribute('href', 'mailto:oculyr.app@gmail.com')
})

test('synchronization guide retains the timing calculator without the retired cue demo', async ({ page }) => {
  await page.goto('/guides/synchronization')
  await page.getByLabel('Tempo (BPM)', { exact: true }).fill('120')
  await page.getByLabel('Beats per cue', { exact: true }).fill('1.5')
  await expect(page.locator('output')).toHaveText('0.75 seconds per cue')
  await page.getByLabel('Tempo (BPM)', { exact: true }).fill('0')
  await expect(page.locator('output')).toHaveText('Enter BPM from 1 to 300 and positive beats.')
  await expect(page.locator('[data-demo]')).toHaveCount(0)
})

test('old guide bookmarks reach support and installation returns to the connection step', async ({ page }) => {
  await page.goto('/guides')
  await expect(page).toHaveURL(/\/support\/?$/)
  await expect(page.locator('main .guide-card')).toHaveCount(5)
  await page.goto('/getting-started')
  await page.getByRole('link', { name: 'installation steps', exact: true }).click()
  await page.getByRole('link', { name: 'Connect your glasses', exact: true }).click()
  await expect(page.locator('#connect-your-glasses')).toBeInViewport()
})

test('compatibility is available from the banner on every page', async ({ page }) => {
  for (const path of ['/', '/install']) {
    await page.goto(path)
    const button = page.getByRole('button', { name: /Compatibility/ })
    await button.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Glasses compatibility' })
    await expect(dialog).toContainText('Meta Neural Band is optional')
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(button).toBeFocused()
    await expect(page.getByText('Check compatibility', { exact: true })).toHaveCount(0)
  }
})

test('demo retries muted only when the browser blocks audible autoplay', async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      if (!this.muted && !this.dataset.blocked) {
        this.dataset.blocked = 'true'
        return Promise.reject(new DOMException('Gesture required', 'NotAllowedError'))
      }
      return play.call(this)
    }
  })
  await page.goto('/')
  const video = page.locator('#watch-demo video')
  await video.scrollIntoViewIfNeeded()
  await expect(video).toHaveAttribute('data-blocked', 'true')
  await expect(video).toHaveJSProperty('muted', true)
  await expect(video).toHaveJSProperty('paused', false)
  await page.getByRole('button', { name: 'Unmute demo' }).click()
  await expect(video).toHaveJSProperty('muted', false)
})
