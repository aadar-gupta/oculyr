import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { createDefaultDisplay, parseDisplayPreferences } from '@oculyr/shared-types'
import type { DisplayPreferences, Script, SyncMode, SyncPresets } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import { LiveContext } from './context'
import type { HeaderTargets, LiveSession } from './context'
import { registerOfflineShell } from './offline'
import { normalizeLivePresets } from './timing-values'
import { modeForContent, modesForContent } from './content-policy'
import type { ReceiveRuntime } from './receive-runtime'
import { navigationDepth, recordNavigation } from './live-navigation'
import { afterInitialPaint } from './startup-work'
import { playbackRuntime } from './playback-runtime'
import { connectionStorageKey } from './library-store'

const RENDER_INTERVAL_MS = 100
const defaultDisplay = () => parseDisplayPreferences({
  ...createDefaultDisplay(), textColour: 'neural-mint', textSize: 'medium', alignment: 'left', showTiming: true,
})
const noSubscribe = () => () => {}
const noLibrary = () => null

export function LiveProvider({ children, runtime, onMounted }: {
  children: ReactNode; runtime: ReceiveRuntime; onMounted: () => void
}) {
  const { receiver, config, library: libraryStore } = runtime
  const legacyReceive = useSyncExternalStore(receiver.subscribe, receiver.getSnapshot)
  const library = useSyncExternalStore(libraryStore?.subscribe ?? noSubscribe, libraryStore?.getSnapshot ?? noLibrary)
  const receive = library?.script ? { ...legacyReceive, script: library.script, phase: 'ready' as const } : legacyReceive
  const headerTargets = useRef<HeaderTargets | null>(null)
  const registerHeaderTargets = useCallback((targets: HeaderTargets) => {
    headerTargets.current = targets
    return () => { if (headerTargets.current === targets) headerTargets.current = null }
  }, [])
  const focusHeader = useCallback((target: keyof HeaderTargets) => { headerTargets.current?.[target]?.focus() }, [])
  const [modes, setModes] = useState<Record<string, SyncMode>>({})
  const [display, setDisplay] = useState<DisplayPreferences>(defaultDisplay)
  const [showBeats, setShowBeats] = useState(true)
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
  const homePath = useRef('/')
  const previousPath = useRef(location.pathname)
  const clearSession = useCallback(() => {
    sessionRef.current?.engine.stop(); sessionRef.current = null
    pendingStarts.current = new WeakSet()
    setSession(null); setDrafts({}); setModes({}); setPresetIssue(null)
    setDisplay(defaultDisplay()); setShowPlaybackStatus(false); setShowBeats(true)
    libraryStore?.clearScript()
    receiver.end(); setReceiveInterrupt(previous => previous + 1); setPreparationId(previous => previous + 1)
  }, [receiver, libraryStore])

  useLayoutEffect(() => {
    if (location.pathname === '/receive') homePath.current = '/receive'
    else if (location.pathname === '/') homePath.current = '/'
    const atLibrary = location.pathname === '/' || location.pathname.startsWith('/folders/')
    const returned = previousPath.current !== location.pathname
    // Loading a selection publishes the script before its route changes.
    if (returned && (atLibrary || location.pathname === '/receive') && receive.script &&
        (library?.script || previousPath.current.startsWith('/scripts/'))) clearSession()
    if (sessionRef.current && !receive.script) clearSession()
    previousPath.current = location.pathname
    const depth = recordNavigation(navigationType)
    if (returningHome.current && depth === 0) {
      returningHome.current = false
      if (location.pathname !== homePath.current) navigate(homePath.current, { replace: true })
    }
  }, [location.key, location.pathname, navigationType, navigate, receive.script, library?.script, clearSession])

  useEffect(() => {
    receiver.start()
    libraryStore?.start()
    function hidden() { receiver.setVisible(!document.hidden); libraryStore?.setVisible(!document.hidden) }
    function leaving() { clearSession(); libraryStore?.dispose() }
    function storageChanged(event: StorageEvent) {
      if (event.key === null || config.kind === 'configured' && event.key === connectionStorageKey(config.options.projectUrl)) {
        clearSession(); libraryStore?.storageChanged()
      }
    }
    hidden()
    document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', leaving)
    window.addEventListener('storage', storageChanged)
    onMounted()
    return () => {
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', leaving)
      window.removeEventListener('storage', storageChanged)
      sessionRef.current?.engine.stop(); sessionRef.current = null; receiver.dispose()
      libraryStore?.dispose()
    }
  }, [receiver, config, libraryStore, clearSession, onMounted])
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
    if (location.pathname !== `/scripts/${session.scriptId}/perform`) {
      if (engine.getSnapshot().status === 'idle') engine.start()
      engine.pause()
      return
    }
    if (pendingStarts.current.delete(engine)) {
      if (engine.getSnapshot().status !== 'idle') engine.resume()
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
    function pageHidden() {
      cancel()
      if (engine.getSnapshot().status === 'idle') engine.start()
      engine.pause()
    }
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
      setPresetIssue('Check the timing settings for this text.'); return false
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
  const resumeReceive = useCallback(() => { receiver.setActive(true); libraryStore?.setPairingActive(true) }, [receiver, libraryStore])
  const expireReceive = useCallback(() => { receiver.expire() }, [receiver])
  const cancelReceive = useCallback(() => { receiver.cancelPending() }, [receiver])
  const interruptReceive = useCallback(() => {
    receiver.cancelPending(); libraryStore?.setPairingActive(false); setReceiveInterrupt(previous => previous + 1)
  }, [receiver, libraryStore])
  function returnHome() {
    if (library?.phase === 'connected') {
      navigate('/', { replace: true })
      return
    }
    const depth = navigationDepth()
    if (depth > 0) { returningHome.current = true; navigate(-depth) }
    else navigate(homePath.current, { replace: true })
  }
  function disconnectGlasses() {
    if (!libraryStore || (library?.phase !== 'connected' && library?.phase !== 'error')) return
    if (library.script) clearSession()
    void libraryStore.disconnect()
    navigate('/', { replace: true })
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
    library, libraryStore,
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
    display, showBeats, setShowBeats, showPlaybackStatus, setShowPlaybackStatus,
    setDisplay: patch => setDisplay(previous => parseDisplayPreferences({ ...previous, ...patch })),
    begin, endSession, goHome, disconnectGlasses,
  }}>{children}</LiveContext.Provider>
}
