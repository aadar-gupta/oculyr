import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export async function createRuntimeEnvironment() {
  const directory = await mkdtemp(join(tmpdir(), 'oculyr-connect-'))
  const file = join(directory, 'runtime.env')
  const hashKey = randomBytes(32).toString('hex')
  try {
    await writeFile(file, `CONNECT_HASH_KEY=${hashKey}\nCONNECT_ALLOWED_ORIGINS=http://127.0.0.1:4174,http://127.0.0.1:4176,http://127.0.0.1:4177\n`, { mode: 0o600 })
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    throw error
  }
  return { file, hashKey, remove: () => rm(directory, { recursive: true, force: true }) }
}

export async function startLocalConnect(env) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const temporary = await createRuntimeEnvironment()
  const serving = spawn(`${root}/node_modules/.bin/supabase`, ['functions', 'serve',
    '--workdir', `${root}/test-results/database-local`, '--network-id', 'oculyr-local-loopback',
    '--env-file', temporary.file], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  // Runtime diagnostics can contain credentials or request bodies. Never relay or persist them.
  serving.stdout.resume(); serving.stderr.resume()
  let spawnFailed = false
  serving.on('error', () => { spawnFailed = true })
  async function stop() {
    try {
      if (!spawnFailed && serving.exitCode === null) {
        const stopped = new Promise(resolve => serving.once('close', resolve))
        serving.kill('SIGTERM')
        let timeout
        await Promise.race([stopped, new Promise(resolve => { timeout = setTimeout(resolve, 3000) })])
        clearTimeout(timeout)
        if (serving.exitCode === null) { serving.kill('SIGKILL'); await stopped }
      }
    } finally { await temporary.remove() }
  }
  try {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (spawnFailed || serving.exitCode !== null) break
      try {
        const response = await fetch('http://127.0.0.1:55321/functions/v1/connect/device', { signal: AbortSignal.timeout(2000) })
        const data = await response.json()
        if (response.status === 401 && data.error === 'unauthorized') return { stop, hashKey: temporary.hashKey }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error('Local Connect runtime did not become ready; sensitive diagnostics withheld.')
  } catch (error) { await stop(); throw error }
}
