import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BRAND } from '@oculyr/shared-types'
import { LIVE_LAUNCHER_ASSETS } from '../offline-build.js'

const publicFile = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url))
function png(path: string) {
  const data = publicFile(path)
  expect(data.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  expect(data.subarray(12, 16).toString('ascii')).toBe('IHDR')
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20), depth: data[24], colour: data[25], bytes: data.byteLength }
}

describe('public Live launcher assets', () => {
  it('ships the actual bounded UTF-8 Meta v1 manifest at its documented well-known URL', () => {
    const bytes = publicFile('.well-known/meta-wearables-manifest.json')
    expect(bytes.byteLength).toBeLessThanOrEqual(65_536)
    const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as {
      version: number; name: string; description: string; appearance: { theme_color: string; icon: { src: string; type: string } }
    }
    expect(manifest.version).toBe(1)
    expect(manifest.name).toBe(BRAND.live)
    expect(manifest.name.trim().length).toBeLessThanOrEqual(100)
    expect([...manifest.description].length).toBeGreaterThan(0)
    expect([...manifest.description].length).toBeLessThanOrEqual(500)
    expect(manifest.description).not.toMatch(/[<>]/)
    expect(manifest.appearance).toEqual({
      theme_color: BRAND.palette.neuralMint, icon: { src: '/icons/oculyr-meta.png', type: 'monochrome' },
    })
    const resolved = new URL(manifest.appearance.icon.src, 'https://live.example.invalid/.well-known/meta-wearables-manifest.json')
    expect(resolved.href).toBe('https://live.example.invalid/icons/oculyr-meta.png')
    const image = png(resolved.pathname.slice(1))
    expect(image).toMatchObject({ width: 512, height: 512, depth: 8, colour: 6 })
    expect(image.width).toBeLessThanOrEqual(4096)
    expect(image.height).toBeLessThanOrEqual(4096)
    expect(image.bytes).toBeLessThanOrEqual(2_097_152)
  })
  it('uses optimized separate full-colour browser icons without claiming maskable treatment', () => {
    const manifest = JSON.parse(publicFile('manifest.webmanifest').toString('utf8')) as {
      id: string; name: string; short_name: string; start_url: string; scope: string
      theme_color: string; background_color: string; display: string
      icons: { src: string; sizes: string; type: string; purpose: string }[]
    }
    expect(manifest).toMatchObject({
      id: '/', name: BRAND.live, short_name: BRAND.name, start_url: '/', scope: '/', display: 'standalone',
      theme_color: BRAND.palette.neuralMint, background_color: BRAND.palette.obsidian,
    })
    expect(manifest.icons).toEqual([192, 512].map(size => ({
      src: `/icons/oculyr-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any',
    })))
    for (const size of [64, 192, 512]) {
      const image = png(`icons/oculyr-${size}.png`)
      expect(image).toMatchObject({ width: size, height: size })
      expect(image.bytes).toBeLessThan(32_768)
    }
  })
  it('links standard icons and declares exact hosted JSON MIME types without changing in-app artwork', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    expect(html).toContain('<link rel="icon" type="image/png" sizes="64x64" href="/icons/oculyr-64.png" />')
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />')
    expect(html).toContain(`<meta name="theme-color" content="${BRAND.palette.neuralMint}" />`)
    const headers = publicFile('_headers').toString('utf8')
    expect(headers).toContain('/.well-known/meta-wearables-manifest.json\n  Content-Type: application/json; charset=utf-8')
    expect(headers).toContain('/manifest.webmanifest\n  Content-Type: application/manifest+json; charset=utf-8')
    expect(headers).toContain('X-Content-Type-Options: nosniff')
    const branding = readFileSync(new URL('../src/brand-assets.ts', import.meta.url), 'utf8')
    expect(branding).toContain("'./assets/oculyr-eye.webp?inline'")
    expect(branding).toContain("'./assets/oculyr-wordmark.webp?inline'")
  })
  it('admits only the six named public launcher assets, not an entire icon or well-known directory', () => {
    expect(LIVE_LAUNCHER_ASSETS).toEqual([
      '.well-known/meta-wearables-manifest.json', 'manifest.webmanifest',
      'icons/oculyr-meta.png', 'icons/oculyr-64.png', 'icons/oculyr-192.png', 'icons/oculyr-512.png',
    ])
    for (const path of LIVE_LAUNCHER_ASSETS) expect(publicFile(path).byteLength).toBeGreaterThan(0)
    expect(LIVE_LAUNCHER_ASSETS).not.toContain('.well-known/private.json')
    expect(LIVE_LAUNCHER_ASSETS).not.toContain('icons/private.png')
  })
})
