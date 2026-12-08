import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { createOfflineWorker, LIVE_LAUNCHER_ASSETS } from '../offline-build.js'

interface WorkerEvent {
  waitUntil?: (promise: Promise<unknown>) => void
  respondWith?: (promise: Promise<Response>) => void
  request?: { method: string; mode: string; url: string }
}

function fixture(files: readonly string[] = ['index.html', 'assets/app.js']) {
  const handlers = new Map<string, (event: WorkerEvent) => void>()
  const cache = {
    addAll: vi.fn<(urls: string[]) => Promise<void>>().mockResolvedValue(undefined),
    match: vi.fn<(key: unknown) => Promise<Response | undefined>>().mockResolvedValue(undefined),
    put: vi.fn<(key: unknown, response: Response) => Promise<void>>().mockResolvedValue(undefined),
  }
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ['another-app', 'oculyr-live-shell-v1-old', 'oculyr-live-shell-v1-test']),
    delete: vi.fn<(name: string) => Promise<boolean>>().mockResolvedValue(true),
  }
  const fetch = vi.fn<(request: unknown) => Promise<Response>>().mockImplementation(async () => new Response('online'))
  runInNewContext(createOfflineWorker(files, 'test'), {
    self: { registration: { scope: 'https://oculyr.test/live/' },
      addEventListener: (type: string, handler: (event: WorkerEvent) => void) => handlers.set(type, handler) },
    caches, fetch, URL, Response,
  })
  return { handlers, cache, caches, fetch }
}

describe('offline worker boundaries', () => {
  it('caches only explicitly owned public launcher metadata/artwork with their response types intact', async () => {
    const { handlers, cache, fetch } = fixture(['index.html', ...LIVE_LAUNCHER_ASSETS])
    for (const path of LIVE_LAUNCHER_ASSETS) {
      const type = path.endsWith('.png') ? 'image/png' : 'application/json; charset=utf-8'
      cache.match.mockResolvedValue(new Response('public asset', { headers: { 'Content-Type': type } }))
      let response: Promise<Response> | undefined
      handlers.get('fetch')!({
        request: { method: 'GET', mode: 'cors', url: `https://oculyr.test/live/${path}` },
        respondWith: promise => { response = promise },
      })
      expect((await response!).headers.get('Content-Type')).toBe(type)
      expect(await (await response!).text()).toBe('public asset')
    }
    expect(fetch).not.toHaveBeenCalled()
    for (const path of ['.well-known/private.json', 'icons/private.png', 'manifest.webmanifest?session=private']) {
      const respondWith = vi.fn()
      handlers.get('fetch')!({ request: { method: 'GET', mode: 'cors', url: `https://oculyr.test/live/${path}` }, respondWith })
      expect(respondWith).not.toHaveBeenCalled()
    }
  })
  it('preloads relative assets and cleans only its own obsolete cache versions', async () => {
    const { handlers, cache, caches } = fixture()
    const work: Promise<unknown>[] = []
    handlers.get('install')!({ waitUntil: promise => work.push(promise) })
    await Promise.all(work)
    expect(cache.addAll).toHaveBeenCalledWith([
      'https://oculyr.test/live/index.html', 'https://oculyr.test/live/assets/app.js',
    ])
    handlers.get('activate')!({ waitUntil: promise => work.push(promise) })
    await Promise.all(work)
    expect(caches.delete.mock.calls.map(args => args[0])).toEqual(['oculyr-live-shell-v1-old'])
  })
  it('fails installation and removes a partial current cache when precaching fails', async () => {
    const { handlers, cache, caches } = fixture()
    cache.addAll.mockRejectedValue(new Error('Missing asset'))
    let work: Promise<unknown> | undefined
    handlers.get('install')!({ waitUntil: promise => { work = promise } })
    await expect(work).rejects.toThrow('Missing asset')
    expect(caches.delete).toHaveBeenCalledWith('oculyr-live-shell-v1-test')
  })
  it.each([
    ['POST', 'navigate', 'https://oculyr.test/live/'],
    ['GET', 'cors', 'https://backend.test/private'],
    ['GET', 'cors', 'https://oculyr.test/live/api/scripts'],
    ['GET', 'cors', 'https://oculyr.test/other/app.js'],
  ])('never intercepts unowned request %s %s %s', (method, mode, url) => {
    const { handlers } = fixture()
    const respondWith = vi.fn()
    handlers.get('fetch')!({ request: { method, mode, url }, respondWith })
    expect(respondWith).not.toHaveBeenCalled()
  })
  it('serves a cached app shell for an owned deep link without a network request', async () => {
    const { handlers, cache, fetch } = fixture()
    cache.match.mockResolvedValue(new Response('cached'))
    let response: Promise<Response> | undefined
    handlers.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: 'https://oculyr.test/live/scripts/first-light' },
      respondWith: promise => { response = promise },
    })
    expect(await (await response!).text()).toBe('cached')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('normalizes a previously cached redirected shell without losing its body or security headers', async () => {
    const { handlers, cache, fetch } = fixture()
    const cached = new Response('complete public shell', {
      status: 200, statusText: 'OK',
      headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'self'" },
    })
    Object.defineProperty(cached, 'redirected', { value: true })
    cache.match.mockResolvedValue(cached)
    let response: Promise<Response> | undefined
    handlers.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: 'https://oculyr.test/live/' },
      respondWith: promise => { response = promise },
    })
    const result = await response!
    expect(result.redirected).toBe(false)
    expect(result.status).toBe(200)
    expect(result.statusText).toBe('OK')
    expect(result.headers.get('Content-Type')).toBe('text/html')
    expect(result.headers.get('Content-Security-Policy')).toBe("default-src 'self'")
    expect(await result.text()).toBe('complete public shell')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('also normalizes a redirected shell returned by the network fallback', async () => {
    const { handlers, fetch } = fixture()
    const redirected = new Response('network shell')
    Object.defineProperty(redirected, 'redirected', { value: true })
    fetch.mockResolvedValue(redirected)
    let response: Promise<Response> | undefined
    handlers.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: 'https://oculyr.test/live/settings' },
      respondWith: promise => { response = promise },
    })
    expect((await response!).redirected).toBe(false)
    expect(await (await response!).text()).toBe('network shell')
  })
  it('recovers online when cache access fails and gives a readable response when both fail', async () => {
    const { handlers, caches, fetch } = fixture()
    caches.open.mockRejectedValue(new Error('Storage denied'))
    const request = { method: 'GET', mode: 'navigate', url: 'https://oculyr.test/live/' }
    let response: Promise<Response> | undefined
    handlers.get('fetch')!({ request, respondWith: promise => { response = promise } })
    expect(await (await response!).text()).toBe('online')
    fetch.mockRejectedValue(new Error('Offline'))
    handlers.get('fetch')!({ request, respondWith: promise => { response = promise } })
    expect((await response!).status).toBe(503)
  })
})
