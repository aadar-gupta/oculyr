import { BRAND } from '@oculyr/shared-types'
import { expect, test } from './fixtures.js'

const assets = [
  '/.well-known/meta-wearables-manifest.json', '/manifest.webmanifest',
  '/icons/oculyr-meta.png', '/icons/oculyr-64.png', '/icons/oculyr-192.png', '/icons/oculyr-512.png',
]

test('built Meta and browser icon URLs serve real JSON/PNG rather than SPA HTML and decode natively', async ({ page }) => {
  await page.goto('/receive')
  const response = await page.request.get(assets[0]!)
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toMatch(/^application\/json(?:;|$)/)
  const bytes = await response.body()
  expect(bytes.byteLength).toBeLessThanOrEqual(65_536)
  const meta = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as {
    version: number; name: string; appearance: { theme_color: string; icon: { src: string; type: string } }
  }
  expect(meta).toMatchObject({ version: 1, name: BRAND.live, appearance: {
    theme_color: BRAND.palette.neuralMint, icon: { src: '/icons/oculyr-meta.png', type: 'monochrome' },
  } })
  const standard = await page.request.get('/manifest.webmanifest')
  expect(standard.status()).toBe(200)
  expect(standard.headers()['content-type']).toMatch(/^application\/manifest\+json(?:;|$)/)
  expect(await standard.json()).toMatchObject({ name: BRAND.live, start_url: '/', scope: '/' })
  await expect(page.locator('head link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute('href', '/icons/oculyr-64.png')
  for (const [src, size] of [[meta.appearance.icon.src, 512], ['/icons/oculyr-64.png', 64],
    ['/icons/oculyr-192.png', 192], ['/icons/oculyr-512.png', 512]] as const) {
    const png = await page.request.get(src)
    expect(png.status()).toBe(200)
    expect(png.headers()['content-type']).toMatch(/^image\/png(?:;|$)/)
    expect((await png.body()).byteLength).toBeLessThanOrEqual(2_097_152)
    const image = await page.evaluate(async src => {
      const image = new Image(); image.src = src; await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      let transparent = 0; let opaque = 0; let nonWhite = 0
      for (let index = 0; index < data.length; index += 4) {
        if (!data[index + 3]) transparent++
        else if (data[index] !== 255 || data[index + 1] !== 255 || data[index + 2] !== 255) nonWhite++
        if (data[index + 3] === 255) opaque++
      }
      return { width: canvas.width, height: canvas.height, transparent, opaque, nonWhite,
        corner: data[3], padding: data[(64 * canvas.width + 256) * 4 + 3] ?? 0 }
    }, src)
    expect(image).toMatchObject({ width: size, height: size, corner: 0 })
    if (src === meta.appearance.icon.src) {
      expect(image.nonWhite).toBe(0)
      expect(image.padding).toBe(0)
      expect(image.transparent / size ** 2).toBeGreaterThan(0.8)
      expect(image.transparent / size ** 2).toBeLessThan(0.98)
      expect(image.opaque / size ** 2).toBeGreaterThan(0.02)
    }
  }
})

test('only the public launcher assets survive controlled offline fetches with JSON and image MIME types', async ({ page, context }) => {
  await page.goto('/receive')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  const cached = await page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => name.startsWith('oculyr-live-shell-v1-'))
    const urls = await (await caches.open(names[0]!)).keys()
    return urls.map(request => new URL(request.url).pathname)
  })
  for (const path of assets) expect(cached).toContain(path)
  expect(cached.some(path => /(?:handoffs|offers|auth|private)/.test(path))).toBe(false)
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  const results = await page.evaluate(async paths => Promise.all(paths.map(async path => {
    const response = await fetch(path)
    const bytes = new Uint8Array(await response.arrayBuffer())
    return { status: response.status, type: response.headers.get('content-type'), size: bytes.length,
      json: path.endsWith('.png') ? null : JSON.parse(new TextDecoder().decode(bytes)) as { name: string } }
  })), assets)
  for (const [index, result] of results.entries()) {
    expect(result.status).toBe(200)
    expect(result.size).toBeGreaterThan(0)
    if (assets[index]!.endsWith('.png')) expect(result.type).toMatch(/^image\/png/)
    else expect(result.json?.name).toBe(BRAND.live)
  }
})
