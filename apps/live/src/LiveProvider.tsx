import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { createDefaultDisplay, parseDisplayPreferences, parseSyncPresets } from '@oculyr/shared-types'
import type { DisplayPreferences, Script, SyncMode, SyncPresets } from '@oculyr/shared-types'
import { createTimeline, PlaybackEngine } from '@oculyr/sync'
import { LiveContext } from './context'
import type { HeaderTargets, LiveSession } from './context'
import { loadLocalPresets, saveLocalPresets } from './local-presets'
import { registerOfflineShell } from './offline'
import { normalizeLivePresets } from './timing-values'
import { modeForContent, modesForContent } from './content-policy'
import { findSample } from './samples'

const RENDER_INTERVAL_MS = 100

export function LiveProvider({ children }: { children: ReactNode }) {
  const headerTargets = useRef<HeaderTargets | null>(null)
  const registerHeaderTargets = useCallback((targets: HeaderTargets) => {
    headerTargets.current = targets
    return () => { if (headerTargets.current === targets) headerTargets.current = null }
  }, [])
  const focusHeader = useCallback((target: keyof HeaderTargets) => {
    headerTargets.current?.[target]?.focus()
  }, [])
  const [libraryIndex, setLibraryIndex] = useState(0)
  const [modes, setModes] = useState<Record<string, SyncMode>>({})
  const [display, setDisplay] = useState<DisplayPreferences>(() =>
    parseDisplayPreferences({ ...createDefaultDisplay(), textSize: 'medium', alignment: 'left', showTiming: false }))
  const [showPlaybackStatus, setShowPlaybackStatus] = useState(false)
  const [initial] = useState(loadLocalPresets)
  const [saved, setSaved] = useState(initial.records)
  const [drafts, setDrafts] = useState<Record<string, SyncPresets>>({})
  const [presetIssue, setPresetIssue] = useState<string | null>(initial.issue)
  const [offlineStatus, setOfflineStatus] = useState('Checking offline support')
  const [session, setSession] = useState<LiveSession | null>(null)
  const [preparationId, setPreparationId] = useState(0)
  const pendingStarts = useRef(new WeakSet<PlaybackEngine>())
  const location = useLocation()

  useEffect(() => {
    let mounted = true
    void registerOfflineShell().then(message => { if (mounted) setOfflineStatus(message) })
    return () => { mounted = false }
  }, [])

  useLayoutEffect(() => {
    if (!session) return
    const engine = session.engine
    if (location.pathname !== `/scripts/${session.scriptId}/perform`) {
      engine.pause()
      return
    }
    if (pendingStarts.current.delete(engine)) {
      if (engine.getSnapshot().status === 'idle') engine.start()
      else engine.resume()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    function cancel() {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    }
    function schedule() {
      const status = engine.getSnapshot().status
      if (document.hidden || (status !== 'playing' && status !== 'countdown')) {
        cancel()
        return
      }
      if (timer === undefined) {
        timer = setTimeout(() => {
          timer = undefined
          engine.tick()
          schedule()
        }, RENDER_INTERVAL_MS)
      }
    }
    function pageHidden() {
      cancel()
      engine.pause()
    }
    function visibilityChanged() {
      if (document.hidden) pageHidden()
      else schedule()
    }
    const unsubscribe = engine.subscribe(schedule)
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('pagehide', pageHidden)
    visibilityChanged()
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('pagehide', pageHidden)
      cancel()
      engine.pause()
    }
  }, [session, location.pathname])

  function presetsFor(script: Script) {
    return drafts[script.id] ?? saved[script.id]?.presets ?? script.presets
  }

  function modeFor(script: Script) {
    return modeForContent(script, modes[script.id] ?? saved[script.id]?.mode ?? script.defaultMode)
  }

  function applyPreset<M extends SyncMode>(script: Script, mode: M, preset: SyncPresets[M], save: boolean) {
    try {
      if (!modesForContent(script).includes(mode)) throw new Error('This sync method is unavailable for this content type.')
      const presets = normalizeLivePresets({ ...presetsFor(script), [mode]: preset })
      createTimeline(script.cues, mode, presets)
      setDrafts(previous => ({ ...previous, [script.id]: presets }))
      if (save) {
        const defaults = saved[script.id]?.presets ?? script.presets
        const next = {
          ...saved,
          [script.id]: { mode, presets: parseSyncPresets({ ...defaults, [mode]: presets[mode] }) },
        }
        if (!saveLocalPresets(next)) {
          setPresetIssue('Not saved: local storage is unavailable or full. You can still use once.')
          return false
        }
        setSaved(next)
      }
      setPresetIssue(null)
      return true
    } catch (error) {
      setPresetIssue(error instanceof Error ? error.message : 'Invalid timing configuration.')
      return false
    }
  }

  function begin(script: Script, selectedMode?: SyncMode, selectedPresets?: SyncPresets) {
    session?.engine.pause()
    const mode = modeForContent(script, selectedMode ?? modeFor(script))
    const presets = normalizeLivePresets(selectedPresets ?? presetsFor(script))
    const engine = session?.scriptId === script.id ? session.engine
      : new PlaybackEngine({ cues: script.cues, mode, presets })
    if (session?.scriptId === script.id) {
      engine.setPreset(mode, presets[mode])
      engine.switchMode(mode)
    }
    pendingStarts.current.add(engine)
    setModes(previous => ({ ...previous, [script.id]: mode }))
    setSession({ scriptId: script.id, engine })
  }

  return (
    <LiveContext.Provider value={{
      registerHeaderTargets,
      focusHeader,
      libraryIndex,
      setLibraryIndex,
      session,
      activePath: location.pathname,
      preparationId,
      presetIssue,
      offlineStatus,
      presetsFor,
      applyPreset,
      modeFor,
      setMode: (id, mode) => {
        const script = findSample(id)
        if (script) setModes(previous => ({ ...previous, [id]: modeForContent(script, mode) }))
      },
      display,
      showPlaybackStatus,
      setShowPlaybackStatus,
      setDisplay: patch => setDisplay(previous => parseDisplayPreferences({ ...previous, ...patch })),
      begin,
      exit: () => {
        if (session) {
          session.engine.stop()
          setDrafts(previous => {
            const next = { ...previous }
            delete next[session.scriptId]
            return next
          })
        }
        setSession(null)
        setPreparationId(previous => previous + 1)
      },
      reset: () => {
        setLibraryIndex(0)
        session?.engine.stop()
        setSession(null)
        setDrafts({})
        setModes({})
        setPreparationId(previous => previous + 1)
      },
    }}>
      {children}
    </LiveContext.Provider>
  )
}
