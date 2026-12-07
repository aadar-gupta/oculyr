import QRCode from 'qrcode'

/** Local-only encoding. Never serialize this matrix or a real capability into artifacts. */
export function sessionQr(payload: string) {
  return QRCode.create(payload, { errorCorrectionLevel: 'M' }).modules
}
