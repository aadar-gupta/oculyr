import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'

const origins = ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174']
const api = 'http://127.0.0.1:55421'

export async function configureDevelopment(dir) {
  const keyFile = dir + '.env.hash'
  try {
    await writeFile(keyFile, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  const key = await readFile(keyFile, 'utf8')
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid development hash key.')
  await writeFile(dir + 'supabase/functions/.env',
    `CONNECT_HASH_KEY=${key}\nCONNECT_ALLOWED_ORIGINS=${origins.join(',')}\n`, { mode: 0o600 })
}

export async function publishDevelopment(root, dir, env) {
  let status
  try {
    status = JSON.parse(execFileSync(root + 'node_modules/.bin/supabase',
      ['status', '--workdir', dir, '--output', 'json'], { env, stdio: ['ignore', 'pipe', 'ignore'] }))
  } catch { throw new Error('Development status unavailable.') }
  if (status.API_URL !== api || !/^sb_publishable_[A-Za-z0-9_-]{10,512}$/.test(status.PUBLISHABLE_KEY ?? '')) {
    throw new Error('Unexpected local project configuration.')
  }
  const response = await fetch(api + '/functions/v1/connect/glasses/pairings', {
    method: 'OPTIONS', headers: { Origin: origins[1], 'Access-Control-Request-Method': 'POST' },
    signal: AbortSignal.timeout(15000), redirect: 'error',
  })
  // The local gateway answers OPTIONS itself. Verify the function's own origin policy too.
  if (!response.ok || !['*', origins[1]].includes(response.headers.get('access-control-allow-origin'))) {
    throw new Error('Local Connect preflight failed.')
  }
  for (const origin of [...origins, 'http://localhost:9999']) {
    const check = await fetch(api + '/functions/v1/connect/device', {
      headers: { Origin: origin }, signal: AbortSignal.timeout(15000), redirect: 'error',
    })
    if (check.status !== (origins.includes(origin) ? 401 : 403)) throw new Error('Unexpected Connect origin policy.')
  }
  const marker = '# Managed by npm run dev:backend\n'
  for (const app of ['studio', 'live']) {
    const file = root + 'apps/' + app + '/.env.development.local'
    const existing = await readFile(file, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error
      return ''
    })
    if (existing && !existing.startsWith(marker)) throw new Error('Existing development settings in ' + app + ' preserved.')
    await writeFile(file, marker + `VITE_SUPABASE_URL=${api}\nVITE_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}\n`, { mode: 0o600 })
  }
  console.log('Local backend ready. Development mail at http://127.0.0.1:55424')
}
