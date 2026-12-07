import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cameraScanSupported, QrScanner } from '../src/qr-scanner.js'

// Non-authorizing synthetic syntax only; never issued by a service.
const fixture = () => ['oculyr-text', '1', '00000000-0000-4000-8000-000000000001',
  'oculyr_claim_v1_' + 'A'.repeat(43)].join(':')
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function harness() {
  const stop = vi.fn()
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream
  const video = { srcObject: null, muted: false, playsInline: false, readyState: 2,
    play: vi.fn(async () => {}), pause: vi.fn() } as unknown as HTMLVideoElement
  const detect = vi.fn(async (): Promise<readonly { rawValue: string }[]> => [])
  const open = vi.fn(async () => stream)
  const reader = vi.fn(async () => ({ detect }))
  const found = vi.fn()
  const issue = vi.fn()
  const state = vi.fn()
  const scanner = new QrScanner(video, found, issue, state, { open, reader })
  return { scanner, stop, stream, video, detect, open, reader, found, issue, state }
}
let page: EventTarget & { hidden: boolean }
let browser: EventTarget
beforeEach(() => {
  vi.useFakeTimers()
  page = Object.assign(new EventTarget(), { hidden: false })
  browser = new EventTarget()
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', browser)
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('QrScanner', () => {
  it('never prompts or adds listeners until explicitly started, serializes duplicate start', async () => {
    const { scanner, open, reader, state, video } = harness()
    expect(open.mock.calls.length).toBe(0)
    expect(scanner.active).toBe(false)
    const first = scanner.start()
    await scanner.start()
    await first
    expect(open.mock.calls.length).toBe(1)
    expect(reader.mock.calls.length).toBe(1)
    expect(state.mock.calls.map(call => call[0]).join(',')).toBe('requesting,scanning')
    expect(video.muted && video.playsInline).toBe(true)
    scanner.dispose()
  })

  it('never overlaps a pending old detection with a restarted scan', async () => {
    const { scanner, detect, found } = harness()
    const frame = deferred<readonly { rawValue: string }[]>()
    detect.mockImplementationOnce(() => frame.promise)
    await scanner.start()
    await vi.advanceTimersByTimeAsync(250)
    scanner.stop()
    await scanner.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(detect.mock.calls.length).toBe(1)
    frame.resolve([{ rawValue: fixture() }])
    await vi.advanceTimersByTimeAsync(250)
    expect(detect.mock.calls.length === 2 && found.mock.calls.length === 0).toBe(true)
    scanner.dispose()
  })

  it('ignores late video-play completion after disposal', async () => {
    const { scanner, video, stop, state } = harness()
    const playing = deferred<void>()
    video.play = () => playing.promise
    const starting = scanner.start()
    await Promise.resolve()
    await Promise.resolve()
    scanner.dispose()
    playing.resolve()
    await starting
    expect(stop.mock.calls.length === 1 && video.srcObject === null && !scanner.active).toBe(true)
    expect(state.mock.calls.map(call => call[0]).join(',')).toBe('requesting,stopped')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('uses at most four serialized detections per second, including slow frames', async () => {
    const { scanner, detect } = harness()
    await scanner.start()
    await vi.advanceTimersByTimeAsync(999)
    expect(detect.mock.calls.length).toBe(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(detect.mock.calls.length).toBe(4)
    const frame = deferred<readonly { rawValue: string }[]>()
    detect.mockImplementationOnce(() => frame.promise)
    await vi.advanceTimersByTimeAsync(250)
    await vi.advanceTimersByTimeAsync(2000)
    expect(detect.mock.calls.length).toBe(5)
    frame.resolve([])
    await vi.advanceTimersByTimeAsync(249)
    expect(detect.mock.calls.length).toBe(5)
    await vi.advanceTimersByTimeAsync(1)
    expect(detect.mock.calls.length).toBe(6)
    scanner.dispose()
  })

  it('ignores arbitrary URLs, old locators and malformed codes; stops on exactly one new valid offer', async () => {
    const { scanner, detect, found, stop, video } = harness()
    detect.mockResolvedValueOnce([
      { rawValue: 'https://example.invalid/' },
      { rawValue: 'oculyr-session:1:00000000-0000-4000-8000-000000000001:ABCDEFGH' },
      { rawValue: fixture() + ':extra' },
    ]).mockResolvedValueOnce([{ rawValue: ' ' + fixture() + '\n' }, { rawValue: fixture() }])
    await scanner.start()
    await vi.advanceTimersByTimeAsync(250)
    expect(found.mock.calls.length).toBe(0)
    await vi.advanceTimersByTimeAsync(250)
    expect(found.mock.calls.length === 1 && found.mock.calls[0]?.[0] === fixture()).toBe(true)
    expect(!scanner.active && video.srcObject === null).toBe(true)
    expect(stop.mock.calls.length).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(detect.mock.calls.length).toBe(2)
  })

  it.each(['stop', 'hide', 'pagehide', 'dispose'] as const)('cleans tracks, timers and listeners on %s', async action => {
    const { scanner, stop, video, detect } = harness()
    const removeDocument = vi.spyOn(page, 'removeEventListener')
    const removeWindow = vi.spyOn(browser, 'removeEventListener')
    await scanner.start()
    if (action === 'stop') scanner.stop()
    if (action === 'hide') { page.hidden = true; page.dispatchEvent(new Event('visibilitychange')) }
    if (action === 'pagehide') browser.dispatchEvent(new Event('pagehide'))
    if (action === 'dispose') scanner.dispose()
    expect(!scanner.active && video.srcObject === null).toBe(true)
    expect(stop.mock.calls.length).toBe(1)
    expect(removeDocument.mock.calls.length > 0 && removeWindow.mock.calls.length > 0).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(detect.mock.calls.length).toBe(0)
    scanner.stop()
    expect(stop.mock.calls.length).toBe(1)
  })

  it('stops late permission streams without attaching or decoding', async () => {
    const { scanner, open, stream, stop, reader, video } = harness()
    const permission = deferred<MediaStream>()
    open.mockImplementationOnce(() => permission.promise)
    const starting = scanner.start()
    scanner.stop()
    permission.resolve(stream)
    await starting
    expect(stop.mock.calls.length).toBe(1)
    expect(reader.mock.calls.length === 0 && video.srcObject === null && !scanner.active).toBe(true)
  })

  it('stops during reader setup and ignores late reader/play results', async () => {
    const { scanner, reader, detect, stop, video } = harness()
    const setup = deferred<{ detect: typeof detect }>()
    reader.mockImplementationOnce(() => setup.promise)
    const starting = scanner.start()
    await Promise.resolve()
    scanner.stop()
    setup.resolve({ detect })
    await starting
    expect(stop.mock.calls.length === 1 && video.srcObject === null && !scanner.active).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not deliver a late detection or let an old failed request stop a fresh scanner', async () => {
    const { scanner, detect, found, issue, open } = harness()
    const frame = deferred<readonly { rawValue: string }[]>()
    detect.mockImplementationOnce(() => frame.promise)
    await scanner.start()
    await vi.advanceTimersByTimeAsync(250)
    scanner.stop()
    await scanner.start()
    frame.resolve([{ rawValue: fixture() }])
    await Promise.resolve()
    expect(found.mock.calls.length === 0 && scanner.active).toBe(true)
    scanner.stop()
    const permission = deferred<MediaStream>()
    open.mockImplementationOnce(() => permission.promise)
    const stale = scanner.start()
    scanner.stop()
    await scanner.start()
    permission.reject(new Error('untrusted'))
    await stale
    expect(issue.mock.calls.length === 0 && scanner.active).toBe(true)
    scanner.dispose()
  })

  it('reports fixed permission, setup and frame errors, never raw diagnostics', async () => {
    const { scanner, open, reader, detect, issue, stop } = harness()
    open.mockRejectedValueOnce(new Error('untrusted details'))
    await scanner.start()
    expect(issue.mock.calls[0]?.[0] === 'Camera permission was denied or the camera is unavailable. Paste the Studio QR payload instead.').toBe(true)
    reader.mockRejectedValueOnce(new Error('untrusted details'))
    await scanner.start()
    expect(issue.mock.calls[1]?.[0] === 'Camera scanning is unavailable. Paste the Studio QR payload instead.').toBe(true)
    detect.mockRejectedValueOnce(new Error('untrusted details'))
    await scanner.start()
    await vi.advanceTimersByTimeAsync(250)
    expect(issue.mock.calls[2]?.[0] === 'Camera frame could not be read. Restart the camera or paste the Studio QR payload.').toBe(true)
    expect(!scanner.active && stop.mock.calls.length === 2 && vi.getTimerCount() === 0).toBe(true)
  })

  it('does not start hidden or after disposal, and does not read unready video', async () => {
    const { scanner, open, detect, video } = harness()
    page.hidden = true
    await scanner.start()
    expect(open.mock.calls.length).toBe(0)
    page.hidden = false
    Object.defineProperty(video, 'readyState', { value: 1 })
    await scanner.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(detect.mock.calls.length).toBe(0)
    scanner.dispose()
    await scanner.start()
    expect(open.mock.calls.length).toBe(1)
  })

  it('bounds decoded entries processed per frame', async () => {
    const { scanner, detect, found } = harness()
    detect.mockResolvedValueOnce([...Array.from({ length: 16 }, () => ({ rawValue: '' })), { rawValue: fixture() }])
    await scanner.start()
    await vi.advanceTimersByTimeAsync(250)
    expect(found.mock.calls.length).toBe(0)
    scanner.dispose()
  })
})

describe('native browser feature detection', () => {
  it('requires secure context, camera and a detector with supported-format discovery', async () => {
    const getUserMedia = vi.fn()
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    vi.stubGlobal('BarcodeDetector', undefined)
    expect(cameraScanSupported()).toBe(false)
    class Detector {
      static async getSupportedFormats() { return ['qr_code'] }
      async detect() { return [] }
    }
    vi.stubGlobal('BarcodeDetector', Detector)
    expect(cameraScanSupported()).toBe(true)
    vi.stubGlobal('isSecureContext', false)
    expect(cameraScanSupported()).toBe(false)
    const { video, found, issue, state } = harness()
    const scanner = new QrScanner(video, found, issue, state)
    await scanner.start()
    expect(getUserMedia.mock.calls.length === 0 && !scanner.active).toBe(true)
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('navigator', {})
    expect(cameraScanSupported()).toBe(false)
  })

  it('requires actual QR format support before attaching video and releases opened media', async () => {
    const { video, stream, stop, found, issue, state } = harness()
    vi.stubGlobal('isSecureContext', true)
    const getUserMedia = vi.fn(async () => stream)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    class Detector {
      static async getSupportedFormats() { return ['ean_13'] }
      async detect() { return [] }
    }
    vi.stubGlobal('BarcodeDetector', Detector)
    const scanner = new QrScanner(video, found, issue, state)
    await scanner.start()
    expect(stop.mock.calls.length === 1 && !scanner.active && video.srcObject === null).toBe(true)
    expect(issue.mock.calls.length).toBe(1)
  })

  it('uses only native QR detection and camera video with no audio', async () => {
    const { video, stream, found, issue, state } = harness()
    vi.stubGlobal('isSecureContext', true)
    const getUserMedia = vi.fn(async () => stream)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    const formats: string[][] = []
    class Detector {
      static async getSupportedFormats() { return ['qr_code', 'ean_13'] }
      constructor(options: { formats: string[] }) { formats.push(options.formats) }
      async detect() { return [{ rawValue: fixture() }] }
    }
    vi.stubGlobal('BarcodeDetector', Detector)
    const scanner = new QrScanner(video, found, issue, state)
    await scanner.start()
    expect(getUserMedia.mock.calls.length).toBe(1)
    const options = getUserMedia.mock.calls[0] as unknown as [MediaStreamConstraints]
    expect(options[0].audio === false).toBe(true)
    expect(formats[0]?.join(',')).toBe('qr_code')
    await vi.advanceTimersByTimeAsync(250)
    expect(found.mock.calls.length === 1 && !scanner.active).toBe(true)
  })
})
