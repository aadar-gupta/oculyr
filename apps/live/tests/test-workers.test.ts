import { describe, expect, it } from 'vitest'
import { resolvePlaywrightWorkers } from '../test-workers.js'

describe('Playwright worker configuration', () => {
  it('defaults to four local workers and two CI workers', () => {
    expect(resolvePlaywrightWorkers(undefined, false)).toBe(4)
    expect(resolvePlaywrightWorkers(undefined, true)).toBe(2)
  })
  it.each(['1', '4', '8', ' 6 '])('accepts positive override %s on either runner', text => {
    expect(resolvePlaywrightWorkers(text, false)).toBe(Number(text))
    expect(resolvePlaywrightWorkers(text, true)).toBe(Number(text))
  })
  it.each(['', '0', '-2', '1.5', '2x', 'NaN', 'Infinity', '1e2', '9007199254740992'])(
    'rejects invalid override %s', text => {
      expect(() => resolvePlaywrightWorkers(text, false)).toThrow('PLAYWRIGHT_WORKERS')
    },
  )
})
