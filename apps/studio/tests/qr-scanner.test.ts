import { afterEach, describe, expect, it, vi } from 'vitest'
import { cameraScanSupported, QrScanner } from '../src/qr-scanner.js'

function fixture() {
  const stop = vi.fn()
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream
  const video = { srcObject: null, readyState: 2, play: vi.fn(async () => {}), pause: vi.fn() } as unknown as HTMLVideoElement
  const detect = vi.fn(async (): Promise<readonly { rawValue: string }[]> => [])
  const port = { open: vi.fn(async () => stream), reader: vi.fn(async () => ({ detect })) }
  const found = vi.fn(); const issue = vi.fn(); const state = vi.fn()
  return { scanner: new QrScanner(video, found, issue, state, port), video, stream, stop, detect, port, found, issue, state }
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
describe('local QR camera lifecycle', () => {
  it('does not claim unsupported browser camera access', () => {
    expect(cameraScanSupported()).toBe(false)
  })
  it('requests camera only explicitly, decodes once and releases tracks on success', async () => {
    vi.useFakeTimers()
    const m = fixture()
    expect(m.port.open).not.toHaveBeenCalled()
    m.detect.mockResolvedValueOnce([{ rawValue: 'ABCDEF23' }])
    await m.scanner.start(); await vi.advanceTimersByTimeAsync(0)
    expect(m.port.open).toHaveBeenCalledOnce()
    expect(m.found).toHaveBeenCalledWith('ABCDEF23')
    expect(m.stop).toHaveBeenCalledOnce()
    expect(m.video.srcObject).toBeNull()
    expect(m.scanner.active).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('never follows arbitrary QR URLs and reports a repeated invalid code only once', async () => {
    vi.useFakeTimers()
    const m = fixture()
    m.detect.mockResolvedValue([{ rawValue: 'https://other.invalid/private' }])
    await m.scanner.start(); await vi.advanceTimersByTimeAsync(1000)
    expect(m.found).not.toHaveBeenCalled()
    expect(m.issue).toHaveBeenCalledOnce()
    expect(m.issue.mock.calls[0]![0]).not.toContain('other.invalid')
    m.scanner.dispose()
    expect(m.stop).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('stops tracks when a permission request resolves after stop or disposal', async () => {
    for (const dispose of [false, true]) {
      const m = fixture()
      let release: (stream: MediaStream) => void = () => {}
      m.port.open.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
      const starting = m.scanner.start()
      await Promise.resolve()
      if (dispose) m.scanner.dispose()
      else m.scanner.stop()
      release(m.stream); await starting
      expect(m.stop).toHaveBeenCalledOnce()
      expect(m.video.srcObject).toBeNull()
      expect(m.found).not.toHaveBeenCalled()
    }
  })
  it('handles denied permission and unsupported QR formats without leaking diagnostics', async () => {
    const m = fixture()
    m.port.open.mockRejectedValueOnce(new DOMException('private diagnostic', 'NotAllowedError'))
    await m.scanner.start()
    expect(m.issue).toHaveBeenCalledWith(expect.stringContaining('permission was denied'))
    expect(m.issue.mock.calls[0]![0]).not.toContain('private diagnostic')
    const missing = fixture(); missing.port.reader.mockRejectedValueOnce(new Error('Unsupported'))
    await missing.scanner.start()
    expect(missing.port.open).not.toHaveBeenCalled()
    expect(missing.issue).toHaveBeenCalledWith(expect.stringContaining('unavailable'))
  })
  it('does not overlap decode calls or accept a delayed result after stopping', async () => {
    vi.useFakeTimers()
    const m = fixture()
    let release: (value: { rawValue: string }[]) => void = () => {}
    m.detect.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    await m.scanner.start(); await m.scanner.start()
    await vi.advanceTimersByTimeAsync(2000)
    expect(m.detect).toHaveBeenCalledOnce()
    m.scanner.stop(); release([{ rawValue: 'ABCDEF23' }]); await Promise.resolve()
    expect(m.found).not.toHaveBeenCalled()
    expect(m.stop).toHaveBeenCalledOnce()
  })
  it('cleans up media/decode failures and never restarts after disposal', async () => {
    vi.useFakeTimers()
    const m = fixture(); m.detect.mockRejectedValueOnce(new Error('Bad camera frame'))
    await m.scanner.start(); await vi.advanceTimersByTimeAsync(0)
    expect(m.issue).toHaveBeenCalledWith(expect.stringContaining('scanning stopped'))
    expect(m.stop).toHaveBeenCalledOnce()
    m.scanner.dispose(); await m.scanner.start()
    expect(m.port.open).toHaveBeenCalledOnce()
  })
})
