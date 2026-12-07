import { useEffect, useRef } from 'react'
import type { OfferStore } from './offer-store'
import { sessionQr } from './session-qr'

export function SessionQr({ store, id }: { store: OfferStore; id: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const context = canvas.getContext('2d')
    const payload = store.qrPayload(id)
    if (!context || !payload) return
    const modules = sessionQr(payload)
    const scale = 6
    canvas.width = canvas.height = (modules.size + 8) * scale
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#000'
    for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) {
      if (modules.get(y, x)) context.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale)
    }
    return () => { canvas.width = canvas.height = 0 }
  }, [store, id])
  return <canvas ref={ref} role="img" aria-label="Single-use session QR" className="session-qr" />
}
