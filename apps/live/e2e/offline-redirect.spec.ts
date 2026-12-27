import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { test as base, expect } from '@playwright/test'

const oldCache = 'oculyr-live-shell-v1-redirect-regression'

// Frozen pre-repair behavior, served only by this isolated loopback fixture.
// This intentionally reproduces Chromium's failure with a real redirected Response.
function legacyWorker(urls: string[]) {
  return `
const CACHE = ${JSON.stringify(oldCache)};
const URLS = ${JSON.stringify(urls)}.map(path => new URL(path, self.registration.scope).href);
const SHELL = new URL('index.html', self.registration.scope).href;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(URLS)));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const route = url.pathname.slice(1);
  const navigation = event.request.mode === 'navigate' &&
    (route === '' || route === 'settings' || route === 'receive/paste' || route.startsWith('scripts/'));
  if (url.origin !== self.location.origin || event.request.method !== 'GET' ||
      (!navigation && !URLS.includes(url.href))) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(navigation ? SHELL : event.request) || fetch(event.request);
  })());
});
`
}

const test = base.extend<{ hosted: { origin: string; useLegacy: () => void; useCurrent: () => void } }>({
  hosted: async ({ baseURL }, provide) => {
    if (baseURL !== 'http://127.0.0.1:4174') throw new Error('Use the fixed synthetic Live preview.')
    const current = await readFile(new URL('../dist/sw.js', import.meta.url), 'utf8')
    const urls = JSON.parse(/const URLS = (\[[^\n]*\])\.map/.exec(current)![1]!) as string[]
    let legacy = false
    const server = createServer((request, response) => {
      void (async () => {
        if (request.method !== 'GET') { response.writeHead(405).end(); return }
        const path = new URL(request.url!, 'http://127.0.0.1').pathname
        if (path === '/index.html') {
          response.writeHead(308, { Location: '/', 'Cache-Control': 'no-store' }).end()
          return
        }
        if (path === '/sw.js') {
          response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
          response.end(legacy ? legacyWorker(urls) : current)
          return
        }
        // Forward only to the wrapper's fixed, synthetic, public production preview.
        const result = await fetch(new URL(path, baseURL), { redirect: 'manual' })
        response.writeHead(result.status, {
          'Content-Type': result.headers.get('content-type') ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        })
        response.end(Buffer.from(await result.arrayBuffer()))
      })().catch(() => { response.writeHead(500).end('Synthetic preview unavailable') })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try { await provide({ origin, useLegacy: () => { legacy = true }, useCurrent: () => { legacy = false } }) }
    finally {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  },
})

test('Pages-style index redirect survives controlled reloads, deep links and offline navigation', async ({ page, context, hosted }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(hosted.origin)
  await expect(page.getByRole('main', { name: 'Connect glasses', exact: true })).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  // Installation caches the canonical launch document even on a host that redirects /index.html.
  expect(await page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => name.startsWith('oculyr-live-shell-v1-'))
    const cache = await caches.open(names[0]!)
    const shell = await cache.match(new URL('/', location.href))
    return { status: shell?.status, redirected: shell?.redirected, hasIndex: Boolean(await cache.match('/index.html')) }
  })).toEqual({ status: 200, redirected: false, hasIndex: false })
  await page.getByRole('button', { name: 'Tools', exact: true }).press('Enter')
  const navigation = page.waitForEvent('framenavigated', frame => frame === page.mainFrame())
  await page.getByRole('menuitem', { name: 'Reload', exact: true }).press('Enter')
  await navigation
  await expect(page.getByRole('main', { name: 'Connect glasses', exact: true })).toBeVisible()
  for (let visit = 0; visit < 3; visit++) {
    const response = await page.reload()
    expect(response?.status()).toBe(200)
    expect(response?.fromServiceWorker()).toBe(true)
    await expect(page.getByRole('main', { name: 'Connect glasses', exact: true })).toBeVisible()
  }
  for (const path of ['/settings', '/scripts/11111111-1111-4111-8111-111111111111']) {
    expect((await page.goto(hosted.origin + path))?.status()).toBe(200)
    await expect(page.getByRole('main')).toBeVisible()
  }
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  expect((await page.goto(hosted.origin))?.fromServiceWorker()).toBe(true)
  await expect(page.getByRole('main', { name: 'Connect glasses', exact: true })).toBeVisible()
  await page.goto(hosted.origin + '/settings')
  await expect(page.getByRole('region', { name: 'Display preferences' })).toBeVisible()
  expect(errors).toEqual([])
})

test('a broken legacy installation upgrades before its clients close without forced reload or unrelated cache deletion', async ({ page, context, hosted }) => {
  hosted.useLegacy()
  await page.goto(hosted.origin)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    await (await caches.open('unrelated-cache')).put('/unrelated', new Response('keep'))
  })
  await expect(page.reload()).rejects.toThrow('ERR_FAILED')
  hosted.useCurrent()
  const workerCreated = context.waitForEvent('serviceworker', {
    predicate: worker => worker.evaluate(() => 'navigationResponse' in self),
  })
  const recovery = await context.newPage()
  // An unhandled path lets the network serve a document even under the old worker.
  await recovery.goto(hosted.origin + '/worker-update')
  const worker = await workerCreated
  await recovery.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    await registration!.update()
  })
  await expect.poll(() => worker.evaluate(() => {
    const { serviceWorker } = self as unknown as { serviceWorker: ServiceWorker }
    return serviceWorker.state
  })).toBe('activated')
  expect(new URL(recovery.url()).pathname).toBe('/worker-update')
  await page.close()
  await recovery.close()
  const reopened = await context.newPage()
  expect((await reopened.goto(hosted.origin))?.status()).toBe(200)
  await expect(reopened.getByRole('main', { name: 'Connect glasses', exact: true })).toBeVisible()
  const names = await reopened.evaluate(() => caches.keys())
  expect(names).not.toContain(oldCache)
  expect(names).toContain('unrelated-cache')
  expect((await reopened.reload())?.fromServiceWorker()).toBe(true)
  await expect(reopened.getByRole('main', { name: 'Connect glasses', exact: true })).toBeVisible()
})
