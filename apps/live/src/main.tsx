import typeface from './assets/noto-sans-latin.woff2'
import { afterInitialPaint } from './startup-work'

async function mount() {
  // Supply the toolkit's documented face locally without changing its metrics.
  // The app's CSP independently denies its external font-registration fallback.
  const { mountApp } = await import('./mount-app')
  mountApp(document.getElementById('root')!)
  afterInitialPaint(() => {
    // The local font stays available, but its download must not take bandwidth
    // from the JavaScript needed to make Start session actually usable.
    const face = new FontFace('Noto Sans', `url(${typeface})`, { weight: '100 900', display: 'swap' })
    document.fonts.add(face)
    void face.load().catch(() => undefined)
  })
}
void mount().catch(() => {
  const root = document.getElementById('root')!
  root.setAttribute('role', 'alert')
  root.textContent = 'Oculyr could not load its local app assets. Reconnect and reload.'
})
