import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { test } from 'node:test'
import { createRuntimeEnvironment } from './connect-runtime.mjs'

test('Connect runtime configuration is private, generated separately and removed on cleanup', async () => {
  const first = await createRuntimeEnvironment()
  const second = await createRuntimeEnvironment()
  try {
    assert.equal((await stat(first.file)).mode & 0o777, 0o600)
    assert.equal((await stat(new URL('.', `file://${first.file}`))).mode & 0o777, 0o700)
    assert.equal(first.hashKey.length === 64 && first.hashKey !== second.hashKey, true)
    const contents = await readFile(first.file, 'utf8')
    assert.equal(contents.includes('CONNECT_ALLOWED_ORIGINS=http://127.0.0.1:4174,http://127.0.0.1:4176'), true)
    assert.equal(contents.includes('VITE_'), false)
  } finally { await first.remove(); await second.remove() }
  assert.equal(await stat(first.file).then(() => false, () => true), true)
  await first.remove()
})
