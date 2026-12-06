import { describe, expect, it, vi } from 'vitest'
import { createDefaultPresets } from '@oculyr/shared-types'
import { LOCAL_PRESETS_KEY, loadLocalPresets, saveLocalPresets } from '../src/local-presets.js'

function storage(raw: string | null = null) {
  let value = raw
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, next: string) => { value = next }),
  }
}

describe('local-only sample defaults', () => {
  it('loads missing data safely and round-trips independent mode settings', () => {
    const port = storage()
    expect(loadLocalPresets(() => port)).toEqual({ records: {}, issue: null })
    const presets = createDefaultPresets()
    const records = { 'first-light': {
      mode: 'bpm' as const,
      presets: { ...presets, bpm: { ...presets.bpm, bpm: 87.5 }, time: { ...presets.time, durationMs: 1250 } },
    } }
    expect(saveLocalPresets(records, () => port)).toBe(true)
    expect(loadLocalPresets(() => port)).toEqual({
      records: { 'first-light': { ...records['first-light'],
        presets: { ...records['first-light'].presets, bpm: { ...records['first-light'].presets.bpm, bpm: 88 } },
      } }, issue: null,
    })
    expect(port.setItem).toHaveBeenCalledWith(LOCAL_PRESETS_KEY, expect.any(String))
  })
  it.each(['bad JSON', '{}', '{"version":2,"scripts":{}}', 'x'.repeat(100_001)])(
    'recovers malformed or unsupported storage without deleting data', raw => {
      const port = storage(raw)
      expect(loadLocalPresets(() => port).issue).not.toBeNull()
      expect(port.setItem).not.toHaveBeenCalled()
    },
  )
  it('drops invalid records and unknown IDs without discarding valid records', () => {
    const presets = createDefaultPresets()
    const good = { mode: 'time', presets }
    const port = storage(JSON.stringify({ version: 1, scripts: {
      'first-light': { ...good, presets: { ...presets, time: { ...presets.time, startOffsetMs: 999_999 } } },
      'opening-notes': good,
      'unknown-script': good,
    } }))
    const result = loadLocalPresets(() => port)
    expect(result.records).toEqual({ 'opening-notes': good })
    expect(result.issue).not.toBeNull()
  })
  it('handles denied access and quota failures without claiming a save', () => {
    const denied = () => { throw new Error('Denied') }
    expect(loadLocalPresets(denied).records).toEqual({})
    expect(saveLocalPresets({}, denied)).toBe(false)
    const port = storage()
    port.setItem.mockImplementation(() => { throw new Error('QuotaExceededError') })
    expect(saveLocalPresets({}, () => port)).toBe(false)
  })
  it('writes only validated mode/preset data, not unrecognized record fields', () => {
    const port = storage()
    const records = { 'first-light': {
      mode: 'bpm' as const, presets: createDefaultPresets(), unexpected: 'not-part-of-the-format',
    } }
    expect(saveLocalPresets(records, () => port)).toBe(true)
    expect(port.getItem()).not.toContain('unexpected')
    expect(port.getItem()).not.toContain('not-part-of-the-format')
  })
})
