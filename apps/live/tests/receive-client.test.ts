import { describe, expect, it, vi } from 'vitest'
import { ConnectError } from '@oculyr/api-client'
import { startHandoff } from '../src/receive-client.js'

describe('on-demand receive transport', () => {
  it('does not create a proof or send after cancellation during module loading', async () => {
    const request = vi.spyOn(globalThis, 'fetch')
    const signal = AbortSignal.abort()
    try {
      await expect(startHandoff({ projectUrl: 'https://fixture.example.invalid',
        publishableKey: 'sb_publishable_nonAuthorizingUnitFixture' }, signal))
        .rejects.toMatchObject({ kind: 'cancelled' })
      expect(request).not.toHaveBeenCalled()
    } finally { request.mockRestore() }
  })
  it('keeps public configuration validation at the transport boundary', () => {
    expect(() => startHandoff({ projectUrl: 'https://fixture.example.invalid/path',
      publishableKey: 'sb_publishable_nonAuthorizingUnitFixture' })).toThrow(ConnectError)
  })
})
