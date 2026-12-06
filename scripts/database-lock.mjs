import { mkdir, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const location = join(tmpdir(), `oculyr-local-database-${process.getuid?.() ?? 'user'}.lock`)
export function studioTestLock() {
  return databaseLock(join(tmpdir(), `oculyr-studio-preview-${process.getuid?.() ?? 'user'}.lock`),
    process.env.OCULYR_STUDIO_TEST_LOCK_TOKEN ?? null)
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const alive = pid => {
  try { process.kill(pid,0); return true } catch (error) { return error.code !== 'ESRCH' }
}
export async function databaseLock(directory = location, inherited = process.env.OCULYR_DB_LOCK_TOKEN) {
  const ownerFile = join(directory,'owner.json')
  const owner = async () => {
    try { return JSON.parse(await readFile(ownerFile,'utf8')) } catch { return null }
  }
  const parent = await owner()
  if (inherited && parent?.token === inherited && Number.isSafeInteger(parent.pid) && parent.pid > 0 && alive(parent.pid)) {
    return { token: inherited, release: async () => {} }
  }
  let announced = false
  for (let attempt = 0; attempt < 600; attempt++) {
    try {
      await mkdir(directory,{ mode: 0o700 })
      const token = randomUUID()
      await writeFile(ownerFile,JSON.stringify({ pid: process.pid, token }),{ mode: 0o600 })
      return { token, release: async () => {
        if ((await owner())?.token !== token) return
        await unlink(ownerFile)
        await rmdir(directory)
      } }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    const current = await owner()
    if (current && Number.isSafeInteger(current.pid) && current.pid > 0 && !alive(current.pid)) {
      try { await unlink(ownerFile); await rmdir(directory) } catch { /* Another waiter may have cleaned up. */ }
      continue
    }
    if (!current) {
      try { if (Date.now() - (await stat(directory)).mtimeMs > 60_000) await rmdir(directory) } catch { /* Never remove unknown contents. */ }
    }
    if (!announced) { console.log('Waiting for another local database validation to finish…'); announced = true }
    else if (attempt % 15 === 0) console.log('Local database validation is still waiting for its exclusive lifecycle lock…')
    await delay(1000)
  }
  throw new Error('Local database validation is busy. Retry after the other validation finishes.')
}
