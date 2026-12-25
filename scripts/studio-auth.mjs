import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile, readdir } from 'node:fs/promises'
import { databaseLock, studioTestLock } from './database-lock.mjs'
import { startLocalConnect } from './connect-runtime.mjs'
import { assertNoAuthCaptures, clearAuthReports, redactSecrets, scanAuthReports, validateAuthJUnit } from './secret-redaction.mjs'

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
        console.log(redactSecrets(output, protectedValues))
      }
      if (code === 0) resolve(output)
      else reject(new Error('Local Auth browser command failed; sensitive output withheld.'))
    })
  })
}
const studioOnly = process.env.OCULYR_STUDIO_ONLY === 'true'
if (studioOnly) env.OCULYR_STUDIO_ONLY = 'true'
const preview = await studioTestLock()
// Match Live's preview-before-database ordering to avoid lock inversion.
const livePreview = await databaseLock(join(tmpdir(), `oculyr-live-preview-${process.getuid?.() ?? 'user'}.lock`), null)
  .catch(async error => { await preview.release(); throw error })
const lock = await databaseLock().catch(async error => { await livePreview.release(); await preview.release(); throw error })
env.OCULYR_STUDIO_TEST_LOCK_TOKEN = preview.token
env.OCULYR_DB_LOCK_TOKEN = lock.token
let runtime
const protectedValues = []
async function checkCaptureSources(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.isDirectory()) await checkCaptureSources(`${path}/${entry.name}`)
    else if (entry.isFile() && /\.(?:[cm]?[jt]s|tsx)$/.test(entry.name)) {
      if (/\.spec\./.test(entry.name)) assertNoAuthCaptures(await readFile(`${path}/${entry.name}`, 'utf8'))
    } else throw new Error('Unexpected protected Auth test source.')
  }
}
try {
  await clearAuthReports()
  await checkCaptureSources(`${root}/apps/studio/e2e-auth`)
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
  if (!studioOnly) await run('npm', ['run','build','-w','apps/live'])
  for (const app of studioOnly ? ['studio/dist-auth'] : ['studio/dist-auth','live/dist']) {
    for (const name of await readdir(`${root}/apps/${app}/assets`)) {
      if (!/\.(js|css)$/.test(name)) continue
      const content = await readFile(`${root}/apps/${app}/assets/${name}`,'utf8')
      if (protectedValues.some(value => value && content.includes(value))) throw new Error('Refusing a bundle containing a private test credential.')
    }
  }
  // Do not print browser subprocess output, even after plaintext redaction:
  // assertion diagnostics can contain encoded QR images or private text.
  // Preload in the runner and every Node worker before Playwright imports fs.
  env.OCULYR_AUTH_ARTIFACT_GUARD = '1'
  env.NODE_OPTIONS = `--import=${new URL('./secret-redaction.mjs', import.meta.url).href}`
  try { await run('npm', ['run','test:browser:auth','-w','apps/studio'], true) }
  finally {
    await scanAuthReports(root, protectedValues)
    const report = await readFile(`${root}/test-results/studio-auth.xml`)
    const counts = validateAuthJUnit(report, protectedValues)
    console.log(`Studio Auth: ${counts.tests} checks, ${counts.failures} failures, ${counts.skipped} skipped.`)
    // Attributes are safe only because the complete XML passed the canonical
    // allowlist above; never print test-provided titles or failure messages.
    for (const match of report.toString().matchAll(/<testcase ([^>]+)><failure\/>/g)) {
      console.log(`Auth failure metadata: ${match[1]}`)
    }
  }
} finally {
  try {
    try { await runtime?.stop() }
    finally { await run(process.execPath, ['scripts/database.mjs','stop']) }
  }
  finally { await lock.release(); await livePreview.release(); await preview.release() }
}
