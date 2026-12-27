import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { createOfflineWorker, LIVE_LAUNCHER_ASSETS, selectPrecacheFiles } from '../offline-build.js'

interface WorkerEvent {
  waitUntil?: (promise: Promise<unknown>) => void
  respondWith?: (promise: Promise<Response>) => void
  request?: { method: string; mode: string; url: string }
}

function fixture(
  files: readonly string[] = ['index.html', 'assets/app.js'], precache: readonly string[] = files,
  launcher?: Parameters<typeof createOfflineWorker>[3],
) {
  const handlers = new Map<string, (event: WorkerEvent) => void>()
  const cache = {
    addAll: vi.fn<(requests: Request[]) => Promise<void>>().mockResolvedValue(undefined),
    match: vi.fn<(key: unknown) => Promise<Response | undefined>>().mockResolvedValue(undefined),
    put: vi.fn<(key: unknown, response: Response) => Promise<void>>().mockResolvedValue(undefined),
  }
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ['another-app', 'oculyr-live-shell-v1-old', 'oculyr-live-shell-v1-test']),
    delete: vi.fn<(name: string) => Promise<boolean>>().mockResolvedValue(true),
  }
  const fetch = vi.fn<(request: unknown) => Promise<Response>>().mockImplementation(async () => new Response('online'))
  runInNewContext(createOfflineWorker(files, 'test', precache, launcher), {
    self: { skipWaiting: vi.fn(), registration: { scope: 'https://oculyr.test/live/' },
      addEventListener: (type: string, handler: (event: WorkerEvent) => void) => handlers.set(type, handler) },
    caches, fetch, URL, Request, Response,
  })
  return { handlers, cache, caches, fetch }
}

describe('offline worker boundaries', () => {
  it('installs only critical assets but caches deferred allowed files on demand', async () => {
    const { handlers, cache, fetch } = fixture(['index.html', 'assets/app.js', 'assets/timing.js'], ['index.html', 'assets/app.js'])
    let install: Promise<unknown> | undefined
    handlers.get('install')!({ waitUntil: promise => { install = promise } })
    await install
    expect(cache.addAll.mock.calls[0]![0].map(({ url, cache }) => [url, cache])).toEqual([
      ['https://oculyr.test/live/', 'no-store'],
      ['https://oculyr.test/live/assets/app.js', 'force-cache'],
    ])
    const request = { method: 'GET', mode: 'cors', url: 'https://oculyr.test/live/assets/timing.js' }
    let response: Promise<Response> | undefined
    handlers.get('fetch')!({ request, respondWith: promise => { response = promise } })
    expect(await (await response!).text()).toBe('online')
    expect(fetch).toHaveBeenCalledWith(request)
    expect(cache.put).toHaveBeenCalledWith(request, expect.any(Response))
    cache.match.mockResolvedValue(new Response('cached timing'))
    fetch.mockRejectedValue(new Error('Offline'))
    handlers.get('fetch')!({ request, respondWith: promise => { response = promise } })
    expect(await (await response!).text()).toBe('cached timing')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('rejects a precache containing files outside the complete allowlist', () => {
    expect(() => createOfflineWorker(['index.html'], 'test', ['private.json'])).toThrow('allowlist')
  })
  it('installs bundled launcher bytes under their original URLs without separate fetches', async () => {
    const path = 'manifest.webmanifest'
    const files = ['index.html', path]
    const bytes = Buffer.from('{"name":"Oculyr Live"}')
    const pack = { file: 'assets/launcher-0123456789abcdef.bin', entries: [{ path, bytes: bytes.length }] }
    const { handlers, cache, fetch } = fixture(files, files, pack)
    fetch.mockResolvedValue(new Response(bytes))
    let install: Promise<unknown> | undefined
    handlers.get('install')!({ waitUntil: promise => { install = promise } })
    await install
    expect(cache.addAll.mock.calls[0]![0].map(request => request.url)).toEqual(['https://oculyr.test/live/'])
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      new URL('https://oculyr.test/live/assets/launcher-0123456789abcdef.bin'), { cache: 'force-cache' },
    )
    const [url, response] = cache.put.mock.calls[0]!
    expect(url).toBe('https://oculyr.test/live/manifest.webmanifest')
    expect(response.headers.get('Content-Type')).toBe('application/manifest+json; charset=utf-8')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
    expect(() => createOfflineWorker(['private.json'], 'test', ['private.json'], {
      ...pack, entries: [{ path: 'private.json', bytes: bytes.length }],
    })).toThrow('launcher allowlist')
  })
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
    expect(cache.addAll.mock.calls[0]![0].map(request => request.url)).toEqual([
      'https://oculyr.test/live/', 'https://oculyr.test/live/assets/app.js',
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
  it('checks the public shell before using a cached deep link', async () => {
    const { handlers, cache, fetch } = fixture()
    cache.match.mockResolvedValue(new Response('cached'))
    let response: Promise<Response> | undefined
    handlers.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: 'https://oculyr.test/live/scripts/first-light' },
      respondWith: promise => { response = promise },
    })
    expect(await (await response!).text()).toBe('online')
    expect(fetch).toHaveBeenCalledWith('https://oculyr.test/live/', { cache: 'no-store' })
    expect(cache.put).not.toHaveBeenCalled()
  })
  it('normalizes a previously cached redirected shell without losing its body or security headers', async () => {
    const { handlers, cache, fetch } = fixture()
    const cached = new Response('complete public shell', {
      status: 200, statusText: 'OK',
      headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'self'" },
    })
    Object.defineProperty(cached, 'redirected', { value: true })
    fetch.mockRejectedValue(new Error('offline'))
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
    expect(fetch).toHaveBeenCalledOnce()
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

describe('critical public asset graph', () => {
  const branding = ['index.html', ...LIVE_LAUNCHER_ASSETS]
  const graph = {
    'index.html': { file: 'assets/entry.js', css: ['assets/entry.css'], assets: ['assets/font.woff2'], dynamicImports: ['src/mount-app.tsx'] },
    'src/mount-app.tsx': { file: 'assets/app.js', imports: ['shared'], dynamicImports: ['src/TimingPage.tsx'] },
    'src/SettingsPage.tsx': { file: 'assets/settings.js', imports: ['shared'] },
    shared: { file: 'assets/shared.js', imports: ['cycle'], css: ['assets/app.css'] },
    cycle: { file: 'assets/cycle.js', imports: ['shared'] },
    'src/TimingPage.tsx': { file: 'assets/timing.js' },
  }
  const critical = [...branding, 'assets/entry.js', 'assets/entry.css', 'assets/font.woff2', 'assets/app.js',
    'assets/settings.js', 'assets/shared.js', 'assets/cycle.js', 'assets/app.css'].sort()
  const files = [...critical, 'assets/timing.js']
  it('includes entry, mount, Settings and static dependencies without walking dynamic screens', () => {
    expect(selectPrecacheFiles(graph, files)).toEqual(critical)
    expect(selectPrecacheFiles({ ...graph, 'src/TimingPage.tsx': null }, files)).toEqual(critical)
  })
  it.each([null, [], 1, 'invalid'])('rejects malformed graph %s', value => {
    expect(() => selectPrecacheFiles(value, files)).toThrow('asset graph')
  })
  it('fails closed on missing critical roots, dependencies and public assets', () => {
    expect(() => selectPrecacheFiles({ ...graph, 'src/mount-app.tsx': undefined }, files)).toThrow('graph entry')
    expect(() => selectPrecacheFiles({ ...graph, shared: { file: 'assets/shared.js', imports: ['missing'] } }, files)).toThrow('graph entry')
    expect(() => selectPrecacheFiles(graph, files.filter(file => file !== 'assets/font.woff2'))).toThrow('public asset')
    expect(() => selectPrecacheFiles(graph, files.filter(file => file !== LIVE_LAUNCHER_ASSETS[0]))).toThrow('public asset')
  })
  it.each(['imports', 'css', 'assets'])('rejects malformed %s dependencies', field => {
    for (const value of [null, 'not-an-array', [123]]) {
      expect(() => selectPrecacheFiles({ ...graph, shared: { file: 'assets/shared.js', [field]: value } }, files)).toThrow('dependencies')
    }
  })
})
