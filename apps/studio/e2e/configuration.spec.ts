import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error })
})

test('developer footer opens one isolated website tab without sending a referrer', async ({ page, context }, info) => {
  let visits = 0
  await context.route('https://aadargupta.com/', async route => {
    visits++
    expect(route.request().headers()['referer']).toBeUndefined()
    await route.fulfill({ contentType: 'text/html', body: '<title>Developer website fixture</title><p>Public website fixture</p>' })
  })
  await page.goto('/')
  const credit = page.getByRole('contentinfo').getByRole('link', { name: 'Aadar Gupta website (opens in a new tab)', exact: true })
  await expect(credit).toHaveAttribute('target', '_blank')
  await expect(credit).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(credit).toHaveAttribute('referrerpolicy', 'no-referrer')
  await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(credit).toBeFocused()
  await page.screenshot({ path: info.outputPath('developer-footer.png') })
  const popupPromise = page.waitForEvent('popup')
  await page.keyboard.press('Enter')
  const popup = await popupPromise
  await expect(popup).toHaveURL('https://aadargupta.com/')
  expect(await popup.evaluate(() => window.opener === null)).toBe(true)
  expect(visits).toBe(1)
  await popup.close()
  await expect(page.getByRole('heading', { name: 'Cloud connection unavailable' })).toBeVisible()
})

for (const path of ['/', '/library', '/settings', '/scripts/legacy-text', '/auth/sign-in', '/auth/sign-up', '/auth/callback']) {
  test(`unconfigured Studio blocks ${path} without a local workspace`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Cloud connection unavailable' })).toBeVisible()
    await expect(page.getByText('Cloud authentication is not configured for this build.')).toBeVisible()
    await expect(page.getByText(/Studio requires a Supabase connection/)).toBeVisible()
    await expect(page.getByRole('button', { name: /workspace|New text|Sign in|Create account/ })).toHaveCount(0)
    await expect(page.getByLabel('Lyrics or script', { exact: true })).toHaveCount(0)
    await expect(page.locator('[data-workspace]')).toHaveCount(0)
    const footer = page.getByRole('contentinfo')
    await expect(footer).toContainText('Created by: Aadar Gupta')
    await expect(footer.getByRole('link', { name: 'Aadar Gupta website (opens in a new tab)', exact: true }))
      .toHaveAttribute('href', 'https://aadargupta.com')
  })
}

test('legacy local mode and corrupt writing are never read, changed or used as a fallback', async ({ page, context }) => {
  const key = 'oculyr.studio.workspace.v1'
  const raw = '{legacy writing must remain byte-for-byte unchanged'
  await context.addInitScript(({ key, raw }) => {
    localStorage.setItem(key, raw)
    sessionStorage.setItem('oculyr.studio.local-mode', 'true')
    const calls: string[] = []
    Object.assign(window, { legacyStorageCalls: calls })
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      const original = Storage.prototype[method]
      Object.defineProperty(Storage.prototype, method, {
        value: function (this: Storage, name: string, value: string) {
          if (name === key || name === 'oculyr.studio.local-mode') calls.push(method)
          return Reflect.apply(original, this, [name, value])
        },
      })
    }
  }, { key, raw })
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Cloud connection unavailable' })).toBeVisible()
  const result = await page.evaluate(key => ({
    calls: [...(window as unknown as { legacyStorageCalls: string[] }).legacyStorageCalls],
    raw: localStorage.getItem(key),
  }), key)
  expect(result.calls).toEqual([])
  expect(result.raw).toBe(raw)
})

test('denied Web Storage cannot open a temporary editor', async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage denied') } })
    Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('Storage denied') } })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Cloud connection unavailable' })).toBeVisible()
  await expect(page.getByRole('button', { name: /temporary|local workspace|New text/i })).toHaveCount(0)
})

test('configuration failure remains accessible, responsive and makes no database requests', async ({ page }) => {
  const databaseRequests: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.hostname.endsWith('.supabase.co') || url.pathname.startsWith('/rest/v1/')) databaseRequests.push(url.pathname)
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Cloud connection unavailable' })).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/library$/)
  await expect(page.getByRole('heading', { name: 'Cloud connection unavailable' })).toBeVisible()
  expect(databaseRequests).toEqual([])
})

test('compatibility opens on demand and returns focus', async ({ page }) => {
  await page.goto('/')
  const button = page.getByRole('button', { name: /Compatibility/ })
  await button.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Glasses compatibility' })).toContainText('Meta Neural Band is optional')
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
})
