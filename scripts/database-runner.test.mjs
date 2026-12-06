import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loopbackListeners } from './database-network.mjs'

const runner = fileURLToPath(new URL('./database.mjs', import.meta.url))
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
