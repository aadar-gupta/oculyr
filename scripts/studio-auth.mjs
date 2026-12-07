import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readFile, readdir, rm } from 'node:fs/promises'
import { databaseLock, studioTestLock } from './database-lock.mjs'
import { startLocalConnect } from './connect-runtime.mjs'

if (process.argv.length !== 2) throw new Error('Auth browser tests accept no remote targets or extra flags.')
const root = fileURLToPath(new URL('../', import.meta.url))
const local = fileURLToPath(new URL('../test-results/database-local/', import.meta.url))
const env = Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_HOST','DOCKER_CONTEXT','CI','PLAYWRIGHT_WORKERS']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]))
function run(binary, args, capture = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd: root, env, stdio: ['ignore','pipe','pipe'] })
    let output = ''
    const collect = chunk => { output += chunk; if (output.length > 4_000_000) output = output.slice(-2_000_000) }
    child.stdout.on('data', collect)
    child.stderr.on('data', chunk => { if (!capture) collect(chunk) })
    child.on('error', reject)
    child.on('close', code => {
      if (!capture) {
        let safe = output
        for (const value of protectedValues) if (value) safe = safe.replaceAll(value, '[redacted]')
        console.log(safe.replace(/oculyr_device_v1_[A-Za-z0-9_-]{43}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted credential]'))
      }
      if (code === 0) resolve(output)
      else reject(new Error('Local Auth browser command failed; sensitive output withheld.'))
    })
  })
}
const preview = await studioTestLock()
const lock = await databaseLock().catch(async error => { await preview.release(); throw error })
env.OCULYR_STUDIO_TEST_LOCK_TOKEN = preview.token
env.OCULYR_DB_LOCK_TOKEN = lock.token
let runtime
const protectedValues = []
const reports = ['test-results/studio-auth', 'test-results/studio-auth.xml', 'playwright-report/studio-auth']
async function scanReports(path) {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => null)
  if (entries) {
    for (const entry of entries) await scanReports(`${path}/${entry.name}`)
    return
  }
  const content = await readFile(path, 'utf8').catch(() => '')
  if (protectedValues.some(value => value && content.includes(value))
    || /oculyr_device_v1_[A-Za-z0-9_-]{43}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(content)) {
    for (const report of reports) await rm(`${root}/${report}`, { recursive: true, force: true })
    throw new Error('Unsafe credential-bearing Auth/Connect reports were suppressed.')
  }
}
try {
  for (const report of reports) await rm(`${root}/${report}`, { recursive: true, force: true })
  await run(process.execPath, ['scripts/database.mjs','stop'])
  await run(process.execPath, ['scripts/database.mjs','start'])
  await run(process.execPath, ['scripts/database.mjs','reset'])
  // Capture status privately and forward only the public local configuration.
  let status
  try { status = JSON.parse(await run(`${root}/node_modules/.bin/supabase`, ['status','--workdir',local,'--output','json'], true)) }
  catch { throw new Error('Local status unavailable; credential-bearing output withheld.') }
  for (const name of ['SERVICE_ROLE_KEY', 'SECRET_KEY', 'JWT_SECRET', 'DB_URL']) {
    if (typeof status[name] === 'string') protectedValues.push(status[name])
  }
  const key = status.PUBLISHABLE_KEY ?? status.ANON_KEY
  if (typeof key !== 'string') throw new Error('Local publishable configuration unavailable.')
  env.VITE_SUPABASE_URL = 'http://127.0.0.1:55321'
  env.VITE_SUPABASE_PUBLISHABLE_KEY = key
  env.OCULYR_TEST_PASSWORD = randomBytes(24).toString('base64url')
  protectedValues.push(env.OCULYR_TEST_PASSWORD)
  runtime = await startLocalConnect(env)
  protectedValues.push(runtime.hashKey)
  await run(process.execPath, ['scripts/database.mjs','verify'])
  await run('npm', ['run','build:packages'])
  await run('npm', ['run','build','-w','apps/studio','--','--outDir','dist-auth'])
  for (const name of await readdir(`${root}/apps/studio/dist-auth/assets`)) {
    if (!/\.(js|css)$/.test(name)) continue
    const content = await readFile(`${root}/apps/studio/dist-auth/assets/${name}`,'utf8')
    if (content.includes(env.OCULYR_TEST_PASSWORD)) throw new Error('Refusing a bundle containing a private test credential.')
  }
  try { await run('npm', ['run','test:browser:auth','-w','apps/studio']) }
  finally { for (const report of reports) await scanReports(`${root}/${report}`) }
} finally {
  try {
    try { await runtime?.stop() }
    finally { await run(process.execPath, ['scripts/database.mjs','stop']) }
  }
  finally { await lock.release(); await preview.release() }
}
