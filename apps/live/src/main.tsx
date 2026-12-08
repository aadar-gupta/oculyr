import './index.css'
import typeface from './assets/noto-sans-latin.woff2'

async function mount() {
  // Supply the toolkit's documented face locally without changing its metrics.
  // The app's CSP independently denies its external font-registration fallback.
  const face = new FontFace('Noto Sans', `url(${typeface})`, { weight: '100 900', display: 'swap' })
  document.fonts.add(face)
  // A slow or unavailable font must not block receiving or navigation.
  void face.load().catch(() => undefined)
  const { mountApp } = await import('./mount-app')
  mountApp(document.getElementById('root')!)
}
void mount().catch(() => {
  const root = document.getElementById('root')!
  root.setAttribute('role', 'alert')
  root.textContent = 'Oculyr could not load its local app assets. Reconnect and reload.'
})
