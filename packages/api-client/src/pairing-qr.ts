import QRCode from 'qrcode'
import { pairingPayload } from './pairing-locator.js'

/** Studio renders a registered request ID locally, with a four-module quiet zone. */
export function pairingQr(id: string): Promise<string> {
  return QRCode.toString(pairingPayload(id), {
    type: 'svg', margin: 4, errorCorrectionLevel: 'Q',
    color: { dark: '#000000', light: '#ffffff' },
  })
}
