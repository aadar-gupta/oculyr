import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasSecrets, redactSecrets } from './secret-redaction.mjs'

test('QR claim capabilities, device tokens and JWTs are suppressed without printing matched values', () => {
  const fixtures = ['oculyr_claim_v1_' + 'A'.repeat(43), 'oculyr_device_v1_' + 'A'.repeat(43),
    'eyJmaXh0dXJlIjox.e30.signature', 'non-authorizing-private-fixture']
  for (const value of fixtures) {
    const text = JSON.stringify({ fixture: value })
    assert.equal(hasSecrets(text, [fixtures[3]]), true)
    assert.equal(redactSecrets(text, [fixtures[3]]).includes(value), false)
  }
  assert.equal(hasSecrets('oculyr_claim_v1_partial_fixture'), true)
  assert.equal(hasSecrets('oculyr-session:1:public-locator:ABCDEF23'), false)
  assert.equal(hasSecrets('{"state":"ready","version":1}'), false)
  assert.equal(redactSecrets('postgresql://non-authorizing.invalid/database').includes('postgresql:'), false)
})
