import decoder from 'jsqr'
import { parsePairingPayload } from './pairing-locator.js'

export { parsePairingPayload }

// jsQR ships a CommonJS function with an ESM default declaration under NodeNext.
const jsQR = decoder as unknown as typeof import("jsqr").default

/** Decode one downscaled RGBA frame locally. Never navigate to scanned content. */
export function scanPairingFrame(data: Uint8ClampedArray, width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
    width > 1024 || height > 1024 || data.length !== width * height * 4) return null
  const result = jsQR(data, width, height, { inversionAttempts: 'dontInvert' })
  return parsePairingPayload(result?.data)
}
