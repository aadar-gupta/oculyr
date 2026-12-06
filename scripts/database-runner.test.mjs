import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loopbackListeners } from './database-network.mjs'
import { databaseLock } from './database-lock.mjs'
import { mkdir, mkdtemp, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const runner = fileURLToPath(new URL('./database.mjs', import.meta.url))
test('independent validations wait rather than resetting each other', { timeout: 5000 }, async () => {
  const base = await mkdtemp(join(tmpdir(),'oculyr-lock-contention-'))
  const directory = join(base,'lock')
  const first = await databaseLock(directory)
  let acquired = false
  const pending = databaseLock(directory).then(lock => { acquired = true; return lock })
  await new Promise(resolve => setTimeout(resolve,50))
  assert.equal(acquired,false)
  await first.release()
  const second = await pending
  assert.equal(acquired,true)
  await second.release(); await rmdir(base)
})
test('abandoned validation locks are reclaimed without deleting unknown contents', async () => {
  const base = await mkdtemp(join(tmpdir(),'oculyr-lock-stale-'))
  const directory = join(base,'lock')
  await mkdir(directory)
  await writeFile(join(directory,'owner.json'),JSON.stringify({ pid: 99999999, token: 'abandoned-fixture' }))
  const lock = await databaseLock(directory)
  await lock.release(); await rmdir(base)
})
test('Auth browser wrapper refuses caller-provided targets', () => {
  const auth = fileURLToPath(new URL('./studio-auth.mjs', import.meta.url))
  const result = spawnSync(process.execPath,[auth,'--remote'],{ encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH } })
  assert.notEqual(result.status,0)
  assert.match(result.stderr,/accept no remote targets/)
  assert.doesNotMatch(result.stdout,/Local database:/)
})
test('database lifecycle lock is inherited only by its owning validation', async () => {
  const base = await mkdtemp(join(tmpdir(),'oculyr-lock-test-'))
  const directory = join(base,'lock')
  const first = await databaseLock(directory)
  const nested = await databaseLock(directory,first.token)
  await nested.release()
  await first.release()
  const next = await databaseLock(directory)
  assert.notEqual(first.token,next.token)
  await next.release()
  await rmdir(base)
})
test('host listener verification accepts only explicit IPv4/IPv6 loopback', () => {
  assert.equal(loopbackListeners('p123\nn127.0.0.1:55322\nn[::1]:55322\n', 55322), true)
  for (const output of ['', 'p123\n', 'n*:55322\n', 'n0.0.0.0:55322\n',
    'n[::]:55322\n', 'n192.168.1.2:55322\n', 'n127.0.0.1:55321\n',
    'n127.0.0.1:55322\nn*:55322\n']) {
    assert.equal(loopbackListeners(output, 55322), false)
  }
})
for (const args of [
  ['reset', '--remote'],
  ['reset', '--db-url', 'postgresql://example.invalid/database'],
  ['push'],
  ['check', '--project-ref', 'not-a-local-project'],
]) {
  test(`local database wrapper refuses ${args.join(' ')}`, () => {
    const result = spawnSync(process.execPath, [runner, ...args], {
      encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH },
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Expected exactly one local action/)
    assert.doesNotMatch(result.stdout, /Local database:/)
  })
}
