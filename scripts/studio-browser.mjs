import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { studioTestLock } from './database-lock.mjs'

if (process.argv.length !== 2) throw new Error('Local Studio browser wrapper accepts no target overrides.')
const cwd = fileURLToPath(new URL('../', import.meta.url))
const lock = await studioTestLock()
const env = Object.fromEntries(['PATH','HOME','TMPDIR','CI','PLAYWRIGHT_WORKERS']
  .filter(key => process.env[key] !== undefined).map(key => [key,process.env[key]]))
env.OCULYR_STUDIO_TEST_LOCK_TOKEN = lock.token
env.VITE_SUPABASE_URL = ''
env.VITE_SUPABASE_PUBLISHABLE_KEY = ''
function run(args) {
  return new Promise((resolve,reject) => {
    const child = spawn('npm',args,{ cwd,env,stdio: ['ignore','inherit','inherit'] })
    child.on('error',reject)
    child.on('close',code => code === 0 ? resolve() : reject(new Error('Local Studio browser check failed.')))
  })
}
try {
  await run(['run','build:studio'])
  await run(['run','test:browser','-w','apps/studio'])
} finally { await lock.release() }
