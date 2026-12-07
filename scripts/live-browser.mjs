import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databaseLock } from './database-lock.mjs'

if (process.argv.length !== 2) throw new Error('Synthetic Live checks accept no target overrides.')
const cwd = fileURLToPath(new URL('../', import.meta.url))
const lock = await databaseLock(join(tmpdir(), `oculyr-live-preview-${process.getuid?.() ?? 'user'}.lock`), null)
const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'CI', 'PLAYWRIGHT_WORKERS']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]))
env.VITE_SUPABASE_URL = 'http://127.0.0.1:55321'
env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_nonAuthorizingBrowserFixture'
env.OCULYR_LIVE_SYNTHETIC_TESTS = '1'
function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('npm', args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Synthetic Live browser checks failed.')))
  })
}
try {
  await run(['run', 'build:live'])
  await run(['run', 'test:browser', '-w', 'apps/live'])
} finally { await lock.release() }
