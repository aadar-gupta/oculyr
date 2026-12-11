import { createHash } from 'node:crypto'
import { readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Explicit public artwork/metadata only; never cache arbitrary well-known files.
export const LIVE_LAUNCHER_ASSETS = Object.freeze([
  '.well-known/meta-wearables-manifest.json', 'manifest.webmanifest',
  'icons/oculyr-meta.png', 'icons/oculyr-64.png', 'icons/oculyr-192.png', 'icons/oculyr-512.png',
])

export function selectPrecacheFiles(manifest: unknown, files: readonly string[]): string[] {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('Invalid Live asset graph')
  const graph = manifest as Record<string, unknown>
  const allowed = new Set(files)
  const selected = new Set<string>()
  const visited = new Set<string>()
  const add = (file: unknown) => {
    if (typeof file !== 'string' || !allowed.has(file)) throw new Error('Unknown Live public asset')
    selected.add(file)
  }
  const visit = (key: string) => {
    if (visited.has(key)) return
    visited.add(key)
    const value = graph[key]
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Missing Live asset graph entry')
    const row = value as Record<string, unknown>
    add(row.file)
    for (const field of ['imports', 'css', 'assets']) {
      const values = row[field] === undefined ? [] : row[field]
      if (!Array.isArray(values) || values.some(item => typeof item !== 'string')) throw new Error('Invalid Live asset dependencies')
      for (const item of values as string[]) {
        if (field === 'imports') visit(item)
        else add(item)
      }
    }
  }
  for (const path of ['index.html', 'oculyr.png', 'oculyr-wordmark.webp', ...LIVE_LAUNCHER_ASSETS]) add(path)
  for (const entry of ['index.html', 'src/mount-app.tsx', 'src/SettingsPage.tsx']) visit(entry)
  return [...selected].sort()
}

export function createOfflineWorker(files: readonly string[], version: string, precache: readonly string[] = files): string {
  if (precache.some(file => !files.includes(file))) throw new Error('Live precache exceeds public allowlist')
  return `
const PREFIX = 'oculyr-live-shell-v1-';
const CACHE = PREFIX + ${JSON.stringify(version)};
const URLS = ${JSON.stringify(files)}.map(path => new URL(path, self.registration.scope).href);
const PRECACHE = ${JSON.stringify(precache)}.map(path => {
  const url = new URL(path, self.registration.scope);
  // Content-hashed assets are immutable. Reuse the HTTP cache warmed by the
  // first page instead of making it download the same bundle for installation.
  return new Request(url, { cache: path.startsWith('assets/') ? 'force-cache' : 'default' });
});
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
    try { await (await caches.open(CACHE)).addAll(PRECACHE); }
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
    configResolved(config) {
      if (config.build.manifest !== true) throw new Error('Live offline build requires its public asset graph')
      directory = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      const manifestPath = resolve(directory, '.vite/manifest.json')
      const manifest: unknown = JSON.parse(await readFile(manifestPath, 'utf8'))
      const names = (await readdir(directory, { recursive: true })).filter(name =>
        name.startsWith('assets/') || ['index.html', 'oculyr.png', 'oculyr-wordmark.webp', ...LIVE_LAUNCHER_ASSETS].includes(name),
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
      const precache = selectPrecacheFiles(manifest, files)
      hash.update(JSON.stringify(precache))
      await writeFile(resolve(directory, 'sw.js'), createOfflineWorker(files, hash.digest('hex').slice(0, 16), precache))
      await unlink(manifestPath)
    },
  }
}
