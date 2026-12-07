import { offerQrIdentity } from '@oculyr/api-client'

export type CameraState = 'stopped' | 'requesting' | 'scanning'
type Reader = { detect(video: HTMLVideoElement): Promise<readonly { rawValue: string }[]> }
export interface CameraPort {
  open(): Promise<MediaStream>
  reader(): Promise<Reader>
}
type Detector = {
  new(options: { formats: string[] }): Reader
  getSupportedFormats(): Promise<string[]>
}
function detector(): Detector | undefined {
  return (globalThis as typeof globalThis & { BarcodeDetector?: Detector }).BarcodeDetector
}
export function cameraScanSupported(): boolean {
  return globalThis.isSecureContext === true
    && typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices?.getUserMedia === 'function'
    && typeof detector() === 'function'
    && typeof detector()?.getSupportedFormats === 'function'
}
const unsupported = 'Camera scanning is unavailable. Paste the Studio QR payload instead.'
const nativePort: CameraPort = {
  async open() {
    if (!cameraScanSupported()) throw new Error()
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
  },
  async reader() {
    const Constructor = detector()
    if (!Constructor || !(await Constructor.getSupportedFormats()).includes('qr_code')) throw new Error()
    return new Constructor({ formats: ['qr_code'] })
  },
}

/** Frames stay local. Only a strictly validated new offer can leave this scanner. */
export class QrScanner {
  readonly #video: HTMLVideoElement
  readonly #found: (payload: string) => void
  readonly #issue: (message: string) => void
  readonly #state: (state: CameraState) => void
  readonly #port: CameraPort
  readonly #native: boolean
  #stream: MediaStream | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #generation = 0
  #active = false
  #disposed = false
  #detecting = false
  constructor(video: HTMLVideoElement, found: (payload: string) => void,
    issue: (message: string) => void, state: (state: CameraState) => void, port?: CameraPort) {
    this.#video = video
    this.#found = found
    this.#issue = issue
    this.#state = state
    this.#port = port ?? nativePort
    this.#native = port === undefined
  }
  get active() { return this.#active }
  #hidden = () => { if (document.hidden) this.stop() }
  #pagehide = () => { this.stop() }
  #current(generation: number) { return this.#active && generation === this.#generation }
  async start(): Promise<void> {
    if (this.#active || this.#disposed) return
    if ((this.#native && !cameraScanSupported()) || document.hidden) {
      this.#issue(unsupported)
      return
    }
    this.#active = true
    const generation = ++this.#generation
    document.addEventListener('visibilitychange', this.#hidden)
    window.addEventListener('pagehide', this.#pagehide)
    this.#state('requesting')
    if (!this.#current(generation)) return
    let opening = true
    try {
      const stream = await this.#port.open()
      if (!this.#current(generation)) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      this.#stream = stream
      opening = false
      const reader = await this.#port.reader()
      if (!this.#current(generation)) return
      this.#video.srcObject = stream
      this.#video.muted = true
      this.#video.playsInline = true
      await this.#video.play()
      if (!this.#current(generation)) return
      this.#state('scanning')
      this.#schedule(reader, generation)
    } catch {
      if (!this.#current(generation)) return
      this.stop()
      this.#issue(opening ? 'Camera permission was denied or the camera is unavailable. Paste the Studio QR payload instead.' : unsupported)
    }
  }
  #schedule(reader: Reader, generation: number) {
    if (!this.#current(generation)) return
    this.#timer = setTimeout(() => { this.#timer = undefined; void this.#scan(reader, generation) }, 250)
  }
  async #scan(reader: Reader, generation: number) {
    if (!this.#current(generation)) return
    try {
      if (this.#video.readyState >= 2 && !this.#detecting) {
        this.#detecting = true
        let codes: readonly { rawValue: string }[]
        try { codes = await reader.detect(this.#video) } finally { this.#detecting = false }
        if (!this.#current(generation)) return
        // Native results are bounded too: do not spend unbounded work on a frame.
        for (const code of codes.slice(0, 16)) {
          if (typeof code.rawValue !== 'string' || code.rawValue.length > 180) continue
          const value = code.rawValue.trim()
          try { offerQrIdentity(value) } catch { continue }
          this.stop()
          this.#found(value)
          return
        }
      }
    } catch {
      if (!this.#current(generation)) return
      this.stop()
      this.#issue('Camera frame could not be read. Restart the camera or paste the Studio QR payload.')
      return
    }
    this.#schedule(reader, generation)
  }
  stop(): void {
    const wasActive = this.#active
    this.#active = false
    ++this.#generation
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    document.removeEventListener('visibilitychange', this.#hidden)
    window.removeEventListener('pagehide', this.#pagehide)
    if (this.#stream) {
      for (const track of this.#stream.getTracks()) track.stop()
      this.#stream = null
      this.#video.pause()
      this.#video.srcObject = null
    }
    if (wasActive) this.#state('stopped')
  }
  dispose(): void { this.#disposed = true; this.stop() }
}
