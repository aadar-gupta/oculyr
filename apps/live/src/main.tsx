import { formatSessionCode } from '@oculyr/shared-types'
import { createReceiveRuntime } from './receive-runtime'
import type { ReceiveRuntime } from './receive-runtime'
import { copySessionCode } from './copy-session-code'
import { afterInitialPaint } from './startup-work'

function enableStartupReceive({ library, config }: ReceiveRuntime) {
  const action = document.getElementById('startup-action') as HTMLButtonElement | null
  const status = document.getElementById('startup-status')
  const label = document.getElementById('startup-action-label')
  const codeAction = document.querySelector<HTMLButtonElement>('#startup-copy-code')
  if (!import.meta.env.PROD || location.pathname !== '/' || !library || config.kind !== 'configured' || !action || !status || !label || !codeAction) {
    return () => {}
  }

  function update() {
    if (!action || !status || !label || !codeAction) return
    const { phase, ticket, issue, cooldownUntil, busy } = library!.getSnapshot()
    const pending = phase === 'pairing' || phase === 'exchanging'
    label.textContent = pending ? 'Cancel connection while Live loads' : 'Connect glasses while Live loads'
    action.disabled = !pending && (busy || cooldownUntil > Date.now() || phase === 'connected')
    const code = phase === 'pairing' && ticket ? formatSessionCode(ticket.code) : ''
    codeAction.textContent = code
    codeAction.hidden = !code
    status.textContent = code ? '' : issue ?? 'Loading your library…'
  }
  function activate() {
    const { phase } = library!.getSnapshot()
    if (phase === 'pairing' || phase === 'exchanging') void library!.cancelPairing()
    else void library!.connect()
  }
  async function copyCode() {
    if (!codeAction || !status || codeAction.hidden) return
    const code = codeAction.textContent
    const feedback = await copySessionCode(code)
    if (codeAction.isConnected && !codeAction.hidden && codeAction.textContent === code) status.textContent = feedback
  }
  function suppressRepeat(event: KeyboardEvent) {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
  }
  function visibilityChanged() { library!.setVisible(!document.hidden) }
  function leave() { library!.dispose() }

  library.start()
  visibilityChanged()
  const unsubscribe = library.subscribe(update)
  action.addEventListener('click', activate)
  codeAction.addEventListener('click', copyCode)
  action.addEventListener('keydown', suppressRepeat)
  document.addEventListener('visibilitychange', visibilityChanged)
  window.addEventListener('pagehide', leave)
  update()
  action.hidden = false
  if (document.activeElement === document.body && !document.hidden) action.focus({ preventScroll: true })
  return () => {
    unsubscribe()
    action.removeEventListener('click', activate)
    codeAction.removeEventListener('click', copyCode)
    action.removeEventListener('keydown', suppressRepeat)
    document.removeEventListener('visibilitychange', visibilityChanged)
    window.removeEventListener('pagehide', leave)
  }
}

async function mount() {
  const root = document.getElementById('root')!
  const loadMount = () => import('./mount-app')
  const runtime = createReceiveRuntime(async () => (await loadMount()).prepareSessionScreens())
  const detachStartupReceive = enableStartupReceive(runtime)
  let mounted = false
  try {
    const { mountApp } = await loadMount()
    mountApp(root, runtime, () => {
      if (mounted) return
      mounted = true
      detachStartupReceive()
      loadFontOnUse()
    })
  } catch (error) {
    detachStartupReceive()
    runtime.receiver.dispose()
    throw error
  }
}

function loadFontOnUse() {
  function detach() {
    window.removeEventListener('keydown', load)
    window.removeEventListener('click', load)
    window.removeEventListener('pagehide', detach)
  }
  function load(event: Event) {
    if (!event.isTrusted) return
    detach()
    afterInitialPaint(() => { void import('./live-font').then(({ loadLiveFont }) => loadLiveFont()).catch(() => {}) })
  }
  window.addEventListener('keydown', load)
  window.addEventListener('click', load)
  window.addEventListener('pagehide', detach, { once: true })
}
void mount().catch(() => {
  const root = document.getElementById('root')!
  root.setAttribute('role', 'alert')
  root.textContent = 'Oculyr could not load its local app assets. Reconnect and reload.'
})
