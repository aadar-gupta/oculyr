import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { ConnectError } from '@oculyr/api-client'
import { createDefaultDisplay, parseDisplayPreferences } from '@oculyr/shared-types'
import type { DisplayPreferences, Script, SyncMode, SyncPresets } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import { LiveContext } from './context'
import type { HeaderTargets, LiveSession } from './context'
import { registerOfflineShell } from './offline'
import { normalizeLivePresets } from './timing-values'
import { modeForContent, modesForContent } from './content-policy'
import { ReceiverStore } from './receiver-store'
import { receiveConfig } from './receive-config'
import { navigationDepth, recordNavigation } from './live-navigation'
import { prepareSessionScreens } from './screen-loaders'
import { afterInitialPaint } from './startup-work'
import { playbackRuntime } from './playback-runtime'

const RENDER_INTERVAL_MS = 100
const defaultDisplay = () => parseDisplayPreferences({
  ...createDefaultDisplay(), textSize: 'medium', alignment: 'left', showTiming: false,
})

export function LiveProvider({ children }: { children: ReactNode }) {
  const [config] = useState(() => receiveConfig({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  }))
  const [receiver] = useState(() => new ReceiverStore(() => config.kind === 'configured'
    ? { start: async signal => {
      const { startHandoff } = await import('./receive-client')
      return startHandoff(config.options, signal)
    } }
    : { start: async () => { throw new ConnectError('invalid') } }, undefined, prepareSessionScreens))
  const receive = useSyncExternalStore(receiver.subscribe, receiver.getSnapshot)
  const headerTargets = useRef<HeaderTargets | null>(null)
  const registerHeaderTargets = useCallback((targets: HeaderTargets) => {
    headerTargets.current = targets
    return () => { if (headerTargets.current === targets) headerTargets.current = null }
  }, [])
  const focusHeader = useCallback((target: keyof HeaderTargets) => { headerTargets.current?.[target]?.focus() }, [])
  const [modes, setModes] = useState<Record<string, SyncMode>>({})
  const [display, setDisplay] = useState<DisplayPreferences>(defaultDisplay)
  const [showPlaybackStatus, setShowPlaybackStatus] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, SyncPresets>>({})
  const [presetIssue, setPresetIssue] = useState<string | null>(null)
  const [offlineStatus, setOfflineStatus] = useState('Checking offline support')
  const [session, setSession] = useState<LiveSession | null>(null)
  const sessionRef = useRef<LiveSession | null>(null)
  const [preparationId, setPreparationId] = useState(0)
  const [receiveInterrupt, setReceiveInterrupt] = useState(0)
  const pendingStarts = useRef(new WeakSet<PlaybackEngine>())
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const returningHome = useRef(false)
  const previousPath = useRef(location.pathname)
  const clearSession = useCallback(() => {
    sessionRef.current?.engine.stop(); sessionRef.current = null
    pendingStarts.current = new WeakSet()
    setSession(null); setDrafts({}); setModes({}); setPresetIssue(null)
    setDisplay(defaultDisplay()); setShowPlaybackStatus(false)
    receiver.end(); setReceiveInterrupt(previous => previous + 1); setPreparationId(previous => previous + 1)
  }, [receiver])

  useLayoutEffect(() => {
    if (location.pathname === '/' && previousPath.current !== '/' && receive.script) clearSession()
    previousPath.current = location.pathname
    const depth = recordNavigation(navigationType)
    if (returningHome.current && depth === 0) {
      returningHome.current = false
      if (location.pathname !== '/') navigate('/', { replace: true })
    }
  }, [location.key, location.pathname, navigationType, navigate, receive.script, clearSession])

  useEffect(() => {
    receiver.start()
    function hidden() { receiver.setVisible(!document.hidden) }
    function leaving() { clearSession() }
    hidden()
    document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', leaving)
    return () => {
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', leaving)
      sessionRef.current?.engine.stop(); sessionRef.current = null; receiver.dispose()
    }
  }, [receiver, clearSession])
  useEffect(() => {
    let mounted = true
    const cancel = afterInitialPaint(() => {
      void registerOfflineShell().then(message => { if (mounted) setOfflineStatus(message) })
    })
    return () => { mounted = false; cancel() }
  }, [])

  useLayoutEffect(() => {
    if (!session) return
    const engine = session.engine
    if (location.pathname !== `/scripts/${session.scriptId}/perform`) { engine.pause(); return }
    if (pendingStarts.current.delete(engine)) {
      if (engine.getSnapshot().status === 'idle') engine.start()
      else engine.resume()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    function cancel() { if (timer !== undefined) clearTimeout(timer); timer = undefined }
    function schedule() {
      const status = engine.getSnapshot().status
      if (document.hidden || (status !== 'playing' && status !== 'countdown')) { cancel(); return }
      if (timer === undefined) timer = setTimeout(() => {
        timer = undefined; engine.tick(); schedule()
      }, RENDER_INTERVAL_MS)
    }
    function pageHidden() { cancel(); engine.pause() }
    function visibilityChanged() { if (document.hidden) pageHidden(); else schedule() }
    const unsubscribe = engine.subscribe(schedule)
    document.addEventListener('visibilitychange', visibilityChanged); window.addEventListener('pagehide', pageHidden)
    visibilityChanged()
    return () => {
      unsubscribe(); document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('pagehide', pageHidden); cancel(); engine.pause()
    }
  }, [session, location.pathname])

  function scriptFor(id: string | undefined) { return receive.script && receive.script.id === id ? receive.script : undefined }
  function presetsFor(script: Script) { return drafts[script.id] ?? script.presets }
  function modeFor(script: Script) { return modeForContent(script, modes[script.id] ?? script.defaultMode) }
  function applyPreset<M extends SyncMode>(script: Script, mode: M, preset: SyncPresets[M]) {
    try {
      if (scriptFor(script.id) !== script || !modesForContent(script).includes(mode)) throw new Error('Sync method unavailable.')
      const presets = normalizeLivePresets({ ...presetsFor(script), [mode]: preset })
      playbackRuntime().createTimeline(script.cues, mode, presets)
      setDrafts(previous => ({ ...previous, [script.id]: presets }))
      setPresetIssue(null); return true
    } catch {
      setPresetIssue('Invalid timing configuration for this session.'); return false
    }
  }
  function begin(script: Script, selectedMode?: SyncMode, selectedPresets?: SyncPresets) {
    if (scriptFor(script.id) !== script) return
    const { PlaybackEngine } = playbackRuntime()
    const current = sessionRef.current
    current?.engine.pause()
    const mode = modeForContent(script, selectedMode ?? modeFor(script))
    const presets = normalizeLivePresets(selectedPresets ?? presetsFor(script))
    const engine = current?.scriptId === script.id ? current.engine : new PlaybackEngine({ cues: script.cues, mode, presets })
    if (current?.scriptId === script.id) { engine.setPreset(mode, presets[mode]); engine.switchMode(mode) }
    pendingStarts.current.add(engine)
    setModes(previous => ({ ...previous, [script.id]: mode }))
    const next = { scriptId: script.id, engine }
    sessionRef.current = next; setSession(next)
  }
  const startReceive = useCallback(() => receiver.startSession(), [receiver])
  const resumeReceive = useCallback(() => { receiver.setActive(true) }, [receiver])
  const expireReceive = useCallback(() => { receiver.expire() }, [receiver])
  const cancelReceive = useCallback(() => { receiver.cancelPending() }, [receiver])
  const interruptReceive = useCallback(() => {
    receiver.cancelPending(); setReceiveInterrupt(previous => previous + 1)
  }, [receiver])
  function returnHome() {
    const depth = navigationDepth()
    if (depth > 0) { returningHome.current = true; navigate(-depth) }
    else navigate('/', { replace: true })
  }
  function goHome() {
    if (receive.script || sessionRef.current || ['starting', 'waiting', 'loading'].includes(receive.phase)) endSession()
    else { receiver.setActive(true); returnHome() }
  }
  function endSession() {
    clearSession()
    returnHome()
  }
  return <LiveContext.Provider value={{
    registerHeaderTargets, focusHeader, receive,
    receiveAvailable: config.kind === 'configured',
    receiveIssue: config.kind === 'configured' ? null : config.message,
    startReceive, resumeReceive, expireReceive, cancelReceive, interruptReceive, receiveInterrupt, scriptFor,
    session, activePath: location.pathname, preparationId, presetIssue, offlineStatus,
    presetsFor, applyPreset, modeFor,
    setMode: (id, mode) => {
      const script = scriptFor(id)
      if (script) setModes(previous => ({ ...previous, [id]: modeForContent(script, mode) }))
    },
    display, showPlaybackStatus, setShowPlaybackStatus,
    setDisplay: patch => setDisplay(previous => parseDisplayPreferences({ ...previous, ...patch })),
    begin, endSession, goHome,
  }}>{children}</LiveContext.Provider>
}
