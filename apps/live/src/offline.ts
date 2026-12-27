/** Installation success is distinct from control; activation never reloads an open performance. */
export async function registerOfflineShell(): Promise<string> {
  if (!import.meta.env.PROD) return 'Offline shell is enabled in production builds'
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return 'Offline caching is unavailable here'
  try {
    const registration = await navigator.serviceWorker.register(
      `${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' },
    )
    if (!registration.active) {
      const worker = registration.installing ?? registration.waiting
      if (!worker) return 'Offline shell is not ready'
      await new Promise<void>((resolve, reject) => {
        function changed() {
          if (worker!.state === 'activated' || worker!.state === 'redundant') {
            worker!.removeEventListener('statechange', changed)
            if (worker!.state === 'activated') resolve()
            else reject(new Error('Offline installation failed'))
          }
        }
        worker.addEventListener('statechange', changed)
        changed()
      })
    }
    return navigator.serviceWorker.controller ? 'Offline shell active' : 'Reload to enable the installed offline shell'
  } catch {
    return 'Offline shell unavailable; online playback still works'
  }
}
