import { describe, expect, it } from 'vitest'
import QRCode from 'qrcode'
import { pairingQr } from '../src/pairing-qr.js'
import { pairingPayload } from '../src/pairing-locator.js'
import { parsePairingPayload, scanPairingFrame } from '../src/pairing-scan.js'

const id = '26f82970-60fb-40ad-92b1-0a16fbc50370'

describe('Studio to Live glasses QR', () => {
  it('renders an opaque request ID with a white quiet zone', async () => {
    const svg = await pairingQr(id)
    expect(svg).toContain('<svg')
    expect(svg).toContain('#ffffff')
    expect(svg).not.toContain(id)
    expect(() => pairingQr('ABC 234 XYZ')).toThrow('Invalid pairing ID')
    expect(() => pairingQr('x'.repeat(36))).toThrow()
  })

  it('decodes a synthetic RGBA frame locally', () => {
    const payload = pairingPayload(id)
    expect(payload).toBe('oculyr-glasses:1:' + id)
    const { modules } = QRCode.create(payload, { errorCorrectionLevel: 'Q' })
    const side = (modules.size + 8) * 5
    const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
    expect(scanPairingFrame(pixels, side, side)).toBeNull()
    for (let y = 20; y < side - 20; y++) {
      for (let x = 20; x < side - 20; x++) {
        const index = (y * side + x) * 4
        if (modules.get(Math.floor(y / 5) - 4, Math.floor(x / 5) - 4)) pixels.fill(0, index, index + 3)
      }
    }
    expect(scanPairingFrame(pixels, side, side)).toBe(id)
  })

  it('rejects unrelated protocols, malformed IDs, and invalid frames', () => {
    const payload = pairingPayload(id)
    for (const value of [null, id, 'ABC234XYZ', 'https://example.org/' + payload, payload + '\n',
      'oculyr-session:1:' + id, 'oculyr-text:1:' + id, payload.replace(':1:', ':2:'),
      payload.replace('-40ad-', '-10ad-'), payload.toUpperCase(), 'x'.repeat(100000)]) {
      expect(parsePairingPayload(value)).toBeNull()
    }
    for (const n of [0, 1.5, 1025, NaN, 64]) {
      expect(scanPairingFrame(new Uint8ClampedArray(0), n, 10)).toBeNull()
      expect(scanPairingFrame(new Uint8ClampedArray(0), 10, n)).toBeNull()
    }
  })
})
