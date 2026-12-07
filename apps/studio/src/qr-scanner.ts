import { sessionInput } from './handoff-store.js'

interface Reader { detect(video: HTMLVideoElement): Promise<readonly { rawValue: string }[]> }
export type CameraState = 'stopped' | 'requesting' | 'scanning'
export interface CameraPort {
  open(): Promise<MediaStream>
  reader(): Promise<Reader>
}
interface DetectorConstructor {
  new(options: { formats: string[] }): Reader
  getSupportedFormats?(): Promise<string[]>
}
function detector() { return (globalThis as typeof globalThis & { BarcodeDetector?: DetectorConstructor }).BarcodeDetector }
export function cameraScanSupported() {
  return typeof window !== 'undefined' && window.isSecureContext
    && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof detector() === 'function'
}
const browserCamera: CameraPort = {
  open: () => navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }),
  async reader() {
    const Reader = detector()
    if (!Reader || (Reader.getSupportedFormats && !(await Reader.getSupportedFormats()).includes('qr_code'))) throw new Error('QR unavailable')
    return new Reader({ formats: ['qr_code'] })
  },
}

/** Frames stay in this browser. Nothing is uploaded, persisted or used as a URL. */
export class QrScanner {
  readonly #video: HTMLVideoElement
  readonly #found: (value: string) => void
  readonly #issue: (message: string) => void
  readonly #state: (state: CameraState) => void
  readonly #port: CameraPort
  #stream: MediaStream | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #generation = 0
  #active = false
  #disposed = false
  #invalidReported = false
  constructor(video: HTMLVideoElement, found: (value: string) => void, issue: (message: string) => void,
    state: (state: CameraState) => void, port: CameraPort = browserCamera) {
    this.#video = video; this.#found = found; this.#issue = issue; this.#state = state; this.#port = port
  }
  get active() { return this.#active }
  stop() {
    ++this.#generation; this.#active = false
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#stream?.getTracks().forEach(track => track.stop())
    this.#stream = null; this.#video.pause(); this.#video.srcObject = null
    if (!this.#disposed) this.#state('stopped')
  }
  dispose() { this.#disposed = true; this.stop() }
  async start() {
    if (this.#disposed || this.#active) return
    const generation = ++this.#generation
    this.#active = true; this.#invalidReported = false; this.#state('requesting')
    try {
      const reader = await this.#port.reader()
      if (generation !== this.#generation) return
      const stream = await this.#port.open()
      if (generation !== this.#generation) { stream.getTracks().forEach(track => track.stop()); return }
      this.#stream = stream; this.#video.srcObject = stream
      await this.#video.play()
      if (generation !== this.#generation) return
      this.#state('scanning')
      const frame = async () => {
        if (generation !== this.#generation) return
        try {
          const results = this.#video.readyState >= 2 ? await reader.detect(this.#video) : []
          if (generation !== this.#generation) return
          for (const result of results) {
            try { sessionInput(result.rawValue) }
            catch {
              if (!this.#invalidReported) { this.#invalidReported = true; this.#issue('That QR is not an Oculyr session. Keep scanning or enter the session code.') }
              continue
            }
            this.stop(); this.#found(result.rawValue); return
          }
          this.#timer = setTimeout(() => { void frame() }, 250)
        } catch {
          if (generation !== this.#generation) return
          this.stop(); this.#issue('QR scanning stopped. Enter or paste the session code instead.')
        }
      }
      void frame()
    } catch (error) {
      if (generation !== this.#generation) return
      this.stop()
      this.#issue(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Enter or paste the session code instead.'
        : 'Camera or QR scanning is unavailable. Enter or paste the session code instead.')
    }
  }
}
