import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readFile, readdir } from 'node:fs/promises'
import { databaseLock, studioTestLock } from './database-lock.mjs'

if (process.argv.length !== 2) throw new Error('Auth browser tests accept no remote targets or extra flags.')
const root = fileURLToPath(new URL('../', import.meta.url))
const local = fileURLToPath(new URL('../test-results/database-local/', import.meta.url))
const env = Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_HOST','DOCKER_CONTEXT','CI','PLAYWRIGHT_WORKERS']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]))
function run(binary, args, capture = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd: root, env, stdio: capture ? ['ignore','pipe','pipe'] : ['ignore','inherit','inherit'] })
    let output = ''
    if (capture) {
      child.stdout.on('data', chunk => { output += chunk })
      child.stderr.on('data', () => {})
    }
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve(output) : reject(new Error('Local Auth browser command failed; credential-bearing output was not displayed.')))
  })
}
const preview = await studioTestLock()
const lock = await databaseLock().catch(async error => { await preview.release(); throw error })
env.OCULYR_STUDIO_TEST_LOCK_TOKEN = preview.token
env.OCULYR_DB_LOCK_TOKEN = lock.token
try {
  await run(process.execPath, ['scripts/database.mjs','stop'])
  await run(process.execPath, ['scripts/database.mjs','start'])
  await run(process.execPath, ['scripts/database.mjs','reset'])
  // Capture status privately and forward only the public local configuration.
  const status = JSON.parse(await run(`${root}/node_modules/.bin/supabase`, ['status','--workdir',local,'--output','json'], true))
  const key = status.PUBLISHABLE_KEY ?? status.ANON_KEY
  if (typeof key !== 'string') throw new Error('Local publishable configuration unavailable.')
  env.VITE_SUPABASE_URL = 'http://127.0.0.1:55321'
  env.VITE_SUPABASE_PUBLISHABLE_KEY = key
  env.OCULYR_TEST_PASSWORD = randomBytes(24).toString('base64url')
  await run('npm', ['run','build:packages'])
  await run('npm', ['run','build','-w','apps/studio','--','--outDir','dist-auth'])
  for (const name of await readdir(`${root}/apps/studio/dist-auth/assets`)) {
    if (!/\.(js|css)$/.test(name)) continue
    const content = await readFile(`${root}/apps/studio/dist-auth/assets/${name}`,'utf8')
    if (content.includes(env.OCULYR_TEST_PASSWORD)) throw new Error('Refusing a bundle containing a private test credential.')
  }
  await run('npm', ['run','test:browser:auth','-w','apps/studio'])
} finally {
  try { await run(process.execPath, ['scripts/database.mjs','stop']) }
  finally { await lock.release(); await preview.release() }
}
