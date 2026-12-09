import { afterEach, describe, expect, it, vi } from 'vitest'
import { afterInitialPaint } from '../src/startup-work.js'

afterEach(() => { vi.unstubAllGlobals() })

function fixture(withIdle = true) {
  let next = 0
  const frames = new Map<number, () => void>()
  const idles = new Map<number, () => void>()
  const timers = new Map<number, () => void>()
  const page = Object.assign(new EventTarget(), { hidden: false })
  const host = Object.assign(new EventTarget(), {
    requestAnimationFrame: vi.fn((callback: () => void) => { frames.set(++next, callback); return next }),
    cancelAnimationFrame: vi.fn((id: number) => { frames.delete(id) }),
    setTimeout: vi.fn((callback: () => void) => { timers.set(++next, callback); return next }),
    clearTimeout: vi.fn((id: number) => { timers.delete(id) }),
    ...(withIdle ? {
      requestIdleCallback: vi.fn((callback: () => void) => { idles.set(++next, callback); return next }),
      cancelIdleCallback: vi.fn((id: number) => { idles.delete(id) }),
    } : {}),
  })
  const remove = vi.spyOn(page, 'removeEventListener')
  vi.stubGlobal('window', host); vi.stubGlobal('document', page)
  const flush = (queue: Map<number, () => void>) => {
    const callbacks = [...queue.values()]; queue.clear()
    callbacks.forEach(callback => callback())
  }
  return { page, host, frames, idles, timers, remove,
    frame: () => flush(frames), idle: () => flush(idles), timer: () => flush(timers) }
}

describe('optional startup work', () => {
  it('waits for two animation frames and idle time, then runs once and releases listeners', () => {
    const t = fixture(); const work = vi.fn()
    afterInitialPaint(work)
    expect(work).not.toHaveBeenCalled()
    t.frame(); expect(work).not.toHaveBeenCalled()
    t.frame(); expect(work).not.toHaveBeenCalled()
    t.idle(); expect(work).toHaveBeenCalledOnce()
    t.page.dispatchEvent(new Event('visibilitychange')); t.frame(); t.idle()
    expect(work).toHaveBeenCalledOnce()
    expect(t.remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
  })
  it.each([0, 1, 2])('cancels queued work at stage %i on disposal', stage => {
    const t = fixture(); const work = vi.fn()
    const cancel = afterInitialPaint(work)
    for (let n = 0; n < stage; n++) t.frame()
    cancel(); t.frame(); t.frame(); t.idle()
    expect(work).not.toHaveBeenCalled()
    expect(t.frames.size + t.idles.size + t.timers.size).toBe(0)
  })
  it('pauses while hidden and resumes only when visible', () => {
    const t = fixture(); const work = vi.fn()
    afterInitialPaint(work); t.frame(); t.frame()
    t.page.hidden = true; t.page.dispatchEvent(new Event('visibilitychange'))
    t.idle(); expect(work).not.toHaveBeenCalled()
    expect(t.frames.size + t.idles.size).toBe(0)
    t.page.hidden = false; t.page.dispatchEvent(new Event('visibilitychange'))
    t.frame(); t.frame(); t.idle(); expect(work).toHaveBeenCalledOnce()
  })
  it('does not schedule in a hidden document or revive work after pagehide', () => {
    const t = fixture(); t.page.hidden = true
    const work = vi.fn(); afterInitialPaint(work)
    expect(t.frames.size).toBe(0)
    t.host.dispatchEvent(new Event('pagehide'))
    t.page.hidden = false; t.page.dispatchEvent(new Event('visibilitychange'))
    t.frame(); t.frame(); t.idle()
    expect(work).not.toHaveBeenCalled()
  })
  it('uses a cancellable post-paint task when idle callbacks are unavailable', () => {
    const t = fixture(false); const work = vi.fn()
    const cancel = afterInitialPaint(work)
    t.frame(); t.frame(); expect(work).not.toHaveBeenCalled()
    cancel(); t.timer(); expect(work).not.toHaveBeenCalled()
    afterInitialPaint(work); t.frame(); t.frame(); t.timer()
    expect(work).toHaveBeenCalledOnce()
  })
})
