import { formatSessionCode } from '@oculyr/shared-types'
import { createReceiveRuntime } from './receive-runtime'
import type { ReceiveRuntime } from './receive-runtime'
import { afterInitialPaint } from './startup-work'

function enableStartupReceive({ receiver, config }: ReceiveRuntime) {
  const action = document.getElementById('startup-action') as HTMLButtonElement | null
  const status = document.getElementById('startup-status')
  const label = document.getElementById('startup-action-label')
  if (!import.meta.env.PROD || location.pathname !== '/' || config.kind !== 'configured' || !action || !status || !label) {
    return () => {}
  }

  function update() {
    if (!action || !status || !label) return
    const { phase, ticket, error, cooldownUntil } = receiver.getSnapshot()
    const pending = phase !== 'idle' && phase !== 'error'
    label.textContent = pending ? 'End session while Live loads' : 'Start session while Live loads'
    action.disabled = !pending && cooldownUntil > Date.now()
    status.textContent = phase === 'waiting' && ticket ? formatSessionCode(ticket.code)
      : phase === 'starting' ? 'Starting session…'
        : phase === 'loading' || phase === 'ready' ? 'Loading text…' : error ?? 'Loading…'
  }
  function activate() {
    const { phase } = receiver.getSnapshot()
    if (phase !== 'idle' && phase !== 'error') receiver.end()
    else void receiver.startSession()
  }
  function suppressRepeat(event: KeyboardEvent) {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
  }
  function visibilityChanged() { receiver.setVisible(!document.hidden) }
  function leave() { receiver.end() }

  receiver.start()
  visibilityChanged()
  const unsubscribe = receiver.subscribe(update)
  action.addEventListener('click', activate)
  action.addEventListener('keydown', suppressRepeat)
  document.addEventListener('visibilitychange', visibilityChanged)
  window.addEventListener('pagehide', leave)
  action.hidden = false
  if (document.activeElement === document.body && !document.hidden) action.focus({ preventScroll: true })
  return () => {
    unsubscribe()
    action.removeEventListener('click', activate)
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
