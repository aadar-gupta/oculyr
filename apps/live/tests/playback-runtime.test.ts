import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.doUnmock('@oculyr/sync')
  vi.resetModules()
})

describe('deferred playback code', () => {
  it('rejects cold access and prepares one shared runtime before use', async () => {
    const runtime = await import('../src/playback-runtime.js')
    expect(() => runtime.playbackRuntime()).toThrow('not ready')
    const first = runtime.preparePlaybackRuntime()
    expect(runtime.preparePlaybackRuntime()).toBe(first)
    await first
    const actual = await import('@oculyr/sync')
    expect(runtime.playbackRuntime().PlaybackEngine).toBe(actual.PlaybackEngine)
    expect(runtime.playbackRuntime().createTimeline).toBe(actual.createTimeline)
    expect(runtime.preparePlaybackRuntime()).toBe(first)
  })

  it('does not expose a runtime after a failed import or automatically replay preparation', async () => {
    const load = vi.fn(() => { throw new Error('Public chunk unavailable') })
    vi.doMock('@oculyr/sync', load)
    const runtime = await import('../src/playback-runtime.js')
    const first = runtime.preparePlaybackRuntime()
    await expect(first).rejects.toMatchObject({ cause: { message: 'Public chunk unavailable' } })
    expect(() => runtime.playbackRuntime()).toThrow('not ready')
    expect(runtime.preparePlaybackRuntime()).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
  })
})
