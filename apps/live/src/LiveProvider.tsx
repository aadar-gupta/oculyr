import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { createDefaultDisplay, parseDisplayPreferences } from '@oculyr/shared-types'
import type { DisplayPreferences, Script, SyncMode } from '@oculyr/shared-types'
import { PlaybackEngine } from '@oculyr/sync'
import { LiveContext } from './context'
import type { LiveSession } from './context'

const RENDER_INTERVAL_MS = 100
const COUNTDOWN_BEATS = 4
const COUNTDOWN_MS = 3000

export function LiveProvider({ children }: { children: ReactNode }) {
  const [modes, setModes] = useState<Record<string, SyncMode>>({})
  const [display, setDisplay] = useState<DisplayPreferences>(createDefaultDisplay)
  const [countdowns, setCountdowns] = useState<Record<string, boolean>>({})
  const [session, setSession] = useState<LiveSession | null>(null)
  const location = useLocation()

  useEffect(() => {
    if (!session) return
    const engine = session.engine
    if (location.pathname !== `/scripts/${session.scriptId}/perform`) {
      engine.pause()
      return
    }
    if (engine.getSnapshot().status === 'idle') engine.start()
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

  function countdownKey(script: Script) {
    return `${script.id}:${modes[script.id] ?? script.defaultMode}`
  }

  function begin(script: Script) {
    session?.engine.pause()
    const mode = modes[script.id] ?? script.defaultMode
    const countdown = countdowns[countdownKey(script)] ?? false
    const presets = {
      ...script.presets,
      bpm: { ...script.presets.bpm, countdownBeats: countdown ? COUNTDOWN_BEATS : 0 },
      time: { ...script.presets.time, countdownMs: countdown ? COUNTDOWN_MS : 0 },
      manual: { ...script.presets.manual, countdownMs: countdown ? COUNTDOWN_MS : 0 },
    }
    const engine = new PlaybackEngine({ cues: script.cues, mode, presets })
    setSession({ scriptId: script.id, engine })
  }

  return (
    <LiveContext.Provider value={{
      session,
      modeFor: script => modes[script.id] ?? script.defaultMode,
      setMode: (id, mode) => setModes(previous => ({ ...previous, [id]: mode })),
      display,
      setDisplay: patch => setDisplay(previous => parseDisplayPreferences({ ...previous, ...patch })),
      countdownFor: script => countdowns[countdownKey(script)] ?? false,
      setCountdown: (script, enabled) => setCountdowns(previous => ({
        ...previous, [countdownKey(script)]: enabled,
      })),
      begin,
      exit: () => { session?.engine.stop(); setSession(null) },
    }}>
      {children}
    </LiveContext.Provider>
  )
}
