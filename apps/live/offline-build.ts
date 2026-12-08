import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Explicit public artwork/metadata only; never cache arbitrary well-known files.
export const LIVE_LAUNCHER_ASSETS = Object.freeze([
  '.well-known/meta-wearables-manifest.json', 'manifest.webmanifest',
  'icons/oculyr-meta.png', 'icons/oculyr-64.png', 'icons/oculyr-192.png', 'icons/oculyr-512.png',
])

export function createOfflineWorker(files: readonly string[], version: string): string {
  return `
const PREFIX = 'oculyr-live-shell-v1-';
const CACHE = PREFIX + ${JSON.stringify(version)};
const URLS = ${JSON.stringify(files)}.map(path => new URL(path, self.registration.scope).href);
const SHELL = new URL('index.html', self.registration.scope).href;
function navigationResponse(response) {
  // Pages redirects index.html to /. Chromium rejects that cached redirected
  // response for a navigation request whose redirect mode is "manual".
  return response.redirected ? new Response(response.body, {
    status: response.status, statusText: response.statusText, headers: response.headers,
  }) : response;
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try { await (await caches.open(CACHE)).addAll(URLS); }
    catch (error) {
      try { await caches.delete(CACHE); } catch {}
      throw error;
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.href.startsWith(scope.href)) return;
  const route = url.pathname.slice(scope.pathname.length);
  const navigation = request.mode === 'navigate'
    && (route === '' || route === 'index.html' || route === 'settings' || route.startsWith('scripts/'));
  if (!navigation && !URLS.includes(url.href)) return;
  event.respondWith((async () => {
    let cache;
    const key = navigation ? SHELL : request;
    try {
      cache = await caches.open(CACHE);
      const cached = await cache.match(key);
      if (cached) return navigation ? navigationResponse(cached) : cached;
    } catch {}
    try {
      const response = await fetch(request);
      if (cache && response.ok) {
        try { await cache.put(key, response.clone()); } catch {}
      }
      return navigation ? navigationResponse(response) : response;
    }
    catch { return new Response('Oculyr offline shell is missing. Reconnect and reload.', { status: 503 }); }
  })());
});
`
}

export function offlineShellPlugin(): Plugin {
  let directory = ''
  return {
    name: 'oculyr-offline-shell',
    apply: 'build',
    configResolved(config) { directory = resolve(config.root, config.build.outDir) },
    async closeBundle() {
      const names = (await readdir(directory, { recursive: true })).filter(name =>
        name.startsWith('assets/') || ['index.html', 'oculyr.png', 'oculyr-wordmark.webp', 'settings-cog.svg', ...LIVE_LAUNCHER_ASSETS].includes(name),
      ).filter(name => !name.endsWith('.map')).sort()
      const files: string[] = []
      const hash = createHash('sha256')
      // A worker-only repair must not reuse an older worker's cache namespace.
      hash.update(createOfflineWorker([], ''))
      for (const name of names) {
        try {
          const data = await readFile(resolve(directory, name))
          hash.update(name).update(data)
          files.push(name)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EISDIR') throw error
        }
      }
      if (!files.includes('index.html')) throw new Error('Offline build requires index.html')
      await writeFile(resolve(directory, 'sw.js'), createOfflineWorker(files, hash.digest('hex').slice(0, 16)))
    },
  }
}
