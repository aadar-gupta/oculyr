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
  for (const path of ['index.html', ...LIVE_LAUNCHER_ASSETS]) add(path)
  for (const entry of ['index.html', 'src/mount-app.tsx', 'src/SettingsPage.tsx']) visit(entry)
  return [...selected].sort()
}

type LauncherPack = {
  file: string
  entries: readonly { path: string; bytes: number }[]
}

export function createOfflineWorker(
  files: readonly string[], version: string, precache: readonly string[] = files,
  launcher?: LauncherPack,
): string {
  if (precache.some(file => !files.includes(file))) throw new Error('Live precache exceeds public allowlist')
  if (launcher && (!/^assets\/launcher-[a-f0-9]{16}\.bin$/.test(launcher.file)
    || launcher.entries.some(({ path, bytes }) => !LIVE_LAUNCHER_ASSETS.includes(path) || !precache.includes(path)
      || !Number.isSafeInteger(bytes) || bytes <= 0))) {
    throw new Error('Embedded Live launcher asset exceeds the launcher allowlist')
  }
  const embedded = new Set(launcher?.entries.map(({ path }) => path))
  return `
const PREFIX = 'oculyr-live-shell-v1-';
const CACHE = PREFIX + ${JSON.stringify(version)};
const URLS = ${JSON.stringify(files)}.map(path => new URL(path, self.registration.scope).href);
const SHELL = new URL(self.registration.scope).href;
const LAUNCHER = ${JSON.stringify(launcher ?? null)};
const PRECACHE = ${JSON.stringify(precache.filter(path => !embedded.has(path)))}.map(path => {
  const url = path === 'index.html' ? SHELL : new URL(path, self.registration.scope);
  // Content-hashed assets are immutable. Reuse the HTTP cache warmed by the
  // first page instead of making it download the same bundle for installation.
  return new Request(url, { cache: path.startsWith('assets/') ? 'force-cache' : 'no-store' });
});
async function installShell() {
  const cache = await caches.open(CACHE);
  const [pack, shell] = await Promise.allSettled([loadLauncherPack(cache), cache.addAll(PRECACHE)]);
  if (pack.status === 'rejected') throw pack.reason;
  if (shell.status === 'rejected') throw shell.reason;
}
async function loadLauncherPack(cache) {
  if (!LAUNCHER) return;
  const response = await fetch(new URL(LAUNCHER.file, SHELL), { cache: 'force-cache' });
  if (!response.ok) throw new Error('Live launcher bundle unavailable');
  const data = await response.arrayBuffer();
  const size = LAUNCHER.entries.reduce((sum, entry) => sum + entry.bytes, 0);
  if (data.byteLength !== size) throw new Error('Invalid Live launcher bundle size');
  let offset = 0;
  for (const { path, bytes } of LAUNCHER.entries) {
    const body = data.slice(offset, offset + bytes);
    offset += bytes;
    const type = path.endsWith('.png') ? 'image/png'
      : path.endsWith('.webmanifest') ? 'application/manifest+json; charset=utf-8' : 'application/json; charset=utf-8';
    await cache.put(new URL(path, SHELL).href, new Response(body, { headers: { 'Content-Type': type } }));
  }
}
function navigationResponse(response) {
  // Pages redirects index.html to /. Chromium rejects that cached redirected
  // response for a navigation request whose redirect mode is "manual".
  return response.redirected ? new Response(response.body, {
    status: response.status, statusText: response.statusText, headers: response.headers,
  }) : response;
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try { await installShell(); await self.skipWaiting(); }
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
    && (route === '' || route === 'index.html' || route === 'settings' || route === 'privacy' || route === 'terms' || route === 'receive'
      || /^folders\\/[a-f0-9-]{36}$/.test(route) || route.startsWith('scripts/'));
  if (!navigation && !URLS.includes(url.href)) return;
  event.respondWith((async () => {
    if (navigation) {
      // Never send a private route or query to fetch the public app shell.
      // Keep offline HTML paired with its installed assets until the next install.
      try {
        const fresh = await fetch(SHELL, { cache: 'no-store' });
        if (fresh.ok) return navigationResponse(fresh);
      } catch {}
    }
    let cache;
    const key = navigation ? SHELL : request;
    try {
      cache = await caches.open(CACHE);
      const cached = await cache.match(key);
      if (cached) return navigation ? navigationResponse(cached) : cached;
    } catch {}
    if (navigation) return new Response('Oculyr offline shell is missing. Reconnect and reload.', { status: 503 });
    try {
      const response = await fetch(request);
      if (cache && response.ok) {
        try { await cache.put(key, response.clone()); } catch {}
      }
      return response;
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
        name.startsWith('assets/') || ['index.html', ...LIVE_LAUNCHER_ASSETS].includes(name),
      ).filter(name => !name.endsWith('.map')).sort()
      const files: string[] = []
      const launcherEntries: { path: string; bytes: number }[] = []
      const launcherParts: Buffer[] = []
      const hash = createHash('sha256')
      // A worker-only repair must not reuse an older worker's cache namespace.
      hash.update(createOfflineWorker([], ''))
      for (const name of names) {
        try {
          const data = await readFile(resolve(directory, name))
          hash.update(name).update(data)
          files.push(name)
          if (LIVE_LAUNCHER_ASSETS.includes(name)) {
            launcherEntries.push({ path: name, bytes: data.byteLength })
            launcherParts.push(data)
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EISDIR') throw error
        }
      }
      if (!files.includes('index.html')) throw new Error('Offline build requires index.html')
      const precache = selectPrecacheFiles(manifest, files)
      hash.update(JSON.stringify(precache))
      const pack = Buffer.concat(launcherParts)
      const packFile = `assets/launcher-${createHash('sha256').update(pack).digest('hex').slice(0, 16)}.bin`
      await writeFile(resolve(directory, packFile), pack)
      await writeFile(resolve(directory, 'sw.js'), createOfflineWorker(files, hash.digest('hex').slice(0, 16), precache, {
        file: packFile, entries: launcherEntries,
      }))
      await unlink(manifestPath)
    },
  }
}
