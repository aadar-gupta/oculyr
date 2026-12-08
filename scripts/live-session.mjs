import { spawn } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databaseLock } from './database-lock.mjs'
import { startLocalConnect } from './connect-runtime.mjs'
import { assertNoLiveSessionCaptures, clearLiveSessionReports, scanLiveSessionReports, validateLiveSessionJUnit } from './secret-redaction.mjs'

if (process.argv.length !== 2) throw new Error('Live session tests accept no targets or extra flags.')
const root = fileURLToPath(new URL('../', import.meta.url))
const local = `${root}/test-results/database-local`
// Deliberately do not inherit remote configuration, NODE_OPTIONS, test-target
// overrides or private VITE values from the caller.
const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'CI']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]))
const protectedValues = []
const children = new Set()
let interrupted = false
function interrupt() {
  interrupted = true
  for (const child of children) child.kill('SIGTERM')
}
process.on('SIGINT', interrupt)
process.on('SIGTERM', interrupt)
function run(binary, args, workerEnv = env) {
  if (interrupted) throw new Error('Local Live session run interrupted.')
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd: root, env: workerEnv, stdio: ['ignore', 'pipe', 'pipe'] })
    children.add(child)
    // Even assertion output, encoded pixels or stack messages may be private.
    // Never relay subprocess output; status is consumed in memory only.
    let output = ''
    let overflow = false
    child.stdout.on('data', chunk => {
      if (output.length + chunk.length > 4_000_000) { overflow = true; child.kill('SIGTERM') }
      else output += chunk
    })
    child.stderr.resume()
    child.on('error', () => { children.delete(child); reject(new Error('Local Live session command unavailable; output withheld.')) })
    child.on('close', code => {
      children.delete(child)
      if (code === 0 && !overflow) resolve(output)
      else reject(new Error('Local Live session command failed; output withheld.'))
    })
  })
}
async function checkSources() {
  const directory = `${root}/apps/live/e2e-session`
  const names = (await readdir(directory)).sort()
  if (names.join(',') !== 'fixtures.ts,sessions.spec.ts') throw new Error('Unexpected protected Live test source.')
  const spec = await readFile(`${directory}/sessions.spec.ts`, 'utf8')
  assertNoLiveSessionCaptures(spec)
  const imports = [...spec.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map(match => match[1]).sort()
  if (imports.join(',') !== './fixtures.js,node:crypto') throw new Error('Unexpected protected Live test dependency.')
}
const preview = await databaseLock(join(tmpdir(), `oculyr-live-preview-${process.getuid?.() ?? 'user'}.lock`), null)
let lock
let runtime
try {
  lock = await databaseLock()
  env.OCULYR_DB_LOCK_TOKEN = lock.token
  await clearLiveSessionReports()
  await checkSources()
  await run(process.execPath, ['scripts/database.mjs', 'stop'])
  await run(process.execPath, ['scripts/database.mjs', 'start'])
  await run(process.execPath, ['scripts/database.mjs', 'reset'])
  let status
  try { status = JSON.parse(await run(`${root}/node_modules/.bin/supabase`, ['status', '--workdir', local, '--output', 'json'])) }
  catch { throw new Error('Local configuration unavailable; output withheld.') }
  if (status.API_URL !== 'http://127.0.0.1:55321') throw new Error('Local API configuration mismatch.')
  const publicKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY
  const serviceKey = status.SERVICE_ROLE_KEY
  if (typeof publicKey !== 'string' || typeof serviceKey !== 'string') throw new Error('Local service configuration unavailable.')
  for (const name of ['SERVICE_ROLE_KEY', 'SECRET_KEY', 'JWT_SECRET', 'DB_URL']) {
    if (typeof status[name] === 'string') protectedValues.push(status[name])
  }
  const publicEnv = { ...env, VITE_SUPABASE_URL: 'http://127.0.0.1:55321', VITE_SUPABASE_PUBLISHABLE_KEY: publicKey }
  runtime = await startLocalConnect(env)
  protectedValues.push(runtime.hashKey)
  await run(process.execPath, ['scripts/database.mjs', 'verify'])
  await run('npm', ['run', 'build:packages'])
  await run('npm', ['run', 'build', '-w', 'apps/live'], publicEnv)
  for (const name of await readdir(`${root}/apps/live/dist/assets`)) {
    if (!/\.(js|css)$/.test(name)) continue
    const content = await readFile(`${root}/apps/live/dist/assets/${name}`, 'utf8')
    if (protectedValues.some(value => value && content.includes(value))) {
      throw new Error('Private credential detected in Live build.')
    }
  }
  // Privileged service material exists only in the protected Node workers'
  // environment, never in Vite/build/preview or a file.
  const workerEnv = {
    ...publicEnv, OCULYR_LIVE_SESSION_SERVICE_KEY: serviceKey, OCULYR_LIVE_SESSION_ARTIFACT_GUARD: '1',
    NODE_OPTIONS: `--import=${new URL('./secret-redaction.mjs', import.meta.url).href}`,
  }
  try {
    await run(`${root}/node_modules/.bin/playwright`, ['test', '--config', 'apps/live/playwright.session.config.ts'], workerEnv)
  } finally {
    await scanLiveSessionReports(root, protectedValues)
    const report = await readFile(`${root}/test-results/live-session.xml`)
    const counts = validateLiveSessionJUnit(report, protectedValues)
    console.log(`Live session: ${counts.tests} checks, ${counts.failures} failures, ${counts.skipped} skipped.`)
    for (const match of report.toString().matchAll(/<testcase [^>]*file="(sessions\.spec\.ts|fixtures\.ts)" line="([1-9]\d{0,6})"><failure\/>/g)) {
      console.log(`Live session failure: ${match[1]}:${match[2]}`)
    }
  }
} finally {
  try {
    try { await runtime?.stop() }
    finally {
      // Cleanup must still run after cancellation.
      interrupted = false
      if (lock) await run(process.execPath, ['scripts/database.mjs', 'stop'])
    }
  } finally {
    await lock?.release()
    await preview.release()
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
}
