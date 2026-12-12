import { timingText } from './timing-values'
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import {
  ButtonGroup, InteractableBase, ProgressIndicator, TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { BRAND } from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import type { PlaybackEngine, PlaybackSnapshot } from '@oculyr/sync'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { boundedNavigation } from './live-navigation'
import { LiveButton, LivePage as Page } from './live-theme'
import { FittedCue } from './FittedCue'

const mintTheme = { '--uit-color-text-primary': BRAND.palette.neuralMint } as CSSProperties

function countdownSeconds(state: PlaybackSnapshot) {
  return Math.ceil(state.countdownRemainingMs / 1000)
}

// Progress ticks have their own subscriber. Publish reader snapshots only when
// one of the values rendered by the reader changes.
function createReaderSnapshot(engine: PlaybackEngine) {
  let previous = engine.getSnapshot()
  return () => {
    const next = engine.getSnapshot()
    if (next.status !== previous.status || next.mode !== previous.mode || next.presets !== previous.presets
      || next.cueIndex !== previous.cueIndex || next.currentCue !== previous.currentCue
      || countdownSeconds(next) !== countdownSeconds(previous)
      || next.countdownBeatsRemaining !== previous.countdownBeatsRemaining) previous = next
    return previous
  }
}

function useReaderSnapshot(engine: PlaybackEngine) {
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const getSnapshot = useMemo(() => createReaderSnapshot(engine), [engine])
  return useSyncExternalStore(subscribe, getSnapshot)
}

function ScriptProgress({ engine }: { engine: PlaybackEngine }) {
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const getProgress = useCallback(() => engine.getSnapshot().progress, [engine])
  const progress = useSyncExternalStore(subscribe, getProgress)
  return <ProgressIndicator value={progress} maximumValue={1} animated={false}
    announceUpdatesForAccessibility={false} aria-label="Script progress" />
}

export function PerformanceRoute() {
  const { id } = useParams()
  const live = useLive()
  const script = live.scriptFor(id)
  if (!script) return <MissingPage />
  if (!live.session || live.session.scriptId !== id) {
    if (live.activePath !== `/scripts/${script.id}/perform`) return null
    return <SetupPage />
  }

  return <PerformanceScreen script={script} engine={live.session.engine} />
}

function PerformanceScreen({ script, engine }: { script: Script; engine: PlaybackEngine }) {
  const live = useLive()
  const navigate = useNavigate()
  const reader = useRef<HTMLDivElement>(null)
  const cueOverflow = useCallback(() => { engine.pause() }, [engine])
  const selectPressed = useRef(false)
  const pointer = useRef<{ x: number; y: number; width: number; moved: boolean } | null>(null)
  const active = live.activePath === `/scripts/${script.id}/perform`
  useEffect(() => {
    selectPressed.current = false
    if (!active) return
    reader.current?.focus()
    function cancelSelect() { selectPressed.current = false }
    function visibilityChanged() { if (document.hidden) cancelSelect() }
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('pagehide', cancelSelect)
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('pagehide', cancelSelect)
      cancelSelect()
    }
  }, [active])
  const state = useReaderSnapshot(engine)
  const display = live.display
  const ended = state.status === 'ended'
  const countingIn = state.countdownRemainingMs > 0
  const manual = state.mode === 'manual'
  const paused = state.status === 'paused'
  const status = ended ? 'Finished' : state.status === 'countdown'
    ? `Count in ${state.countdownBeatsRemaining ?? countdownSeconds(state)}`
    : state.status === 'paused' ? 'Paused' : 'Playing'
  const currentStyle = display.textSize === 'small' ? TextStyle.BODY2_EMPHASIZED
    : display.textSize === 'medium' ? TextStyle.HEADING2 : TextStyle.HEADING1
  const countdownStyle = display.textSize === 'small' ? TextStyle.NUMERAL2 : TextStyle.NUMERAL1
  const cueTheme = display.textColour === 'neural-mint' ? mintTheme : undefined
  const timingLabel = useMemo(() => manual ? 'Manual' : state.mode === 'bpm' ? `${state.presets.bpm.bpm} BPM`
    : `${timingText(state.presets.time.durationMs, 'time')} / cue`,
  [manual, state.mode, state.presets.bpm.bpm, state.presets.time.durationMs])

  function openControls() {
    engine.pause()
    const options = boundedNavigation()
    navigate(`/scripts/${script.id}/controls`, { ...options, state: { controlsPushed: !options.replace } })
  }

  function restart() {
    if (!active || document.hidden || engine.getSnapshot().status !== 'ended') return
    reader.current?.focus({ preventScroll: true })
    engine.restart()
    engine.start()
  }

  function toggleAutomaticPlayback() {
    if (!active || document.hidden) return
    if (engine.getSnapshot().status === 'paused') engine.resume()
    else engine.pause()
  }

  function goToBeginning() {
    if (!active || document.hidden) return
    engine.seekCue(0)
    reader.current?.focus({ preventScroll: true })
  }

  function moveManual(direction: -1 | 1) {
    const snapshot = engine.getSnapshot()
    if (direction < 0 && snapshot.cueIndex === 0 && snapshot.status !== 'ended') return
    if (engine.getSnapshot().status === 'paused') engine.resume()
    if (direction < 0) engine.previous()
    else engine.next()
  }

  function navigateCue(event: KeyboardEvent<HTMLDivElement>) {
    pointer.current = null
    if (!active || document.hidden || event.target !== reader.current
      || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) selectPressed.current = true
      return
    }
    if (!manual || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat || (ended && event.key === 'ArrowRight')) return
    moveManual(event.key === 'ArrowLeft' ? -1 : 1)
  }

  function selectControls(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    const accepted = selectPressed.current
    selectPressed.current = false
    if (!accepted) return
    event.preventDefault()
    event.stopPropagation()
    if (active && !document.hidden && event.target === reader.current) openControls()
  }

  return (
    <Page showHeader={false} headerText={countingIn ? 'Get ready' : script.title} headerMetadata="Private session" enableSystemBarInset={false}>
      <div className="live-action-shell">
        <div className="performance-text-input" onKeyDownCapture={navigateCue} onKeyUpCapture={selectControls}
          onPointerDownCapture={event => {
            if (event.isPrimary && event.button === 0) pointer.current = {
              x: event.clientX, y: event.clientY, width: event.currentTarget.clientWidth, moved: false,
            }
          }}
          onPointerMoveCapture={event => {
            const gesture = pointer.current
            if (gesture && Math.max(Math.abs(event.clientX - gesture.x), Math.abs(event.clientY - gesture.y)) > gesture.width * 0.01) gesture.moved = true
          }}
          onPointerCancelCapture={() => { pointer.current = null }}
          onClickCapture={event => {
            if (pointer.current?.moved) { event.preventDefault(); event.stopPropagation() }
            pointer.current = null
          }}
          onBlurCapture={() => { selectPressed.current = false }} data-testid="performance-surface">
          <InteractableBase ref={reader} as="div" tabIndex={0} role="region"
            aria-label="Performance cues" className="reading-surface" onClick={openControls}
            aria-description={manual ? 'Left: previous cue. Right: next cue. Select: controls.' : 'Select: performance controls.'}>
            <div className="cue-stack" style={{ textAlign: display.alignment }}>
              <div className="performance-counter">
                {display.showCueCounter && !countingIn && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}
                  aria-label={`Cue ${Math.min(state.cueIndex + 1, state.cueCount)} of ${state.cueCount}`}>
                  {Math.min(state.cueIndex + 1, state.cueCount)} / {state.cueCount}
                </TextView>}
              </div>
              {countingIn ? <div className="performance-countdown">
                <TextView as="h1" textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>
                  {state.status === 'paused' ? 'PAUSED' : 'GET READY'}
                </TextView>
                <TextView as="p" textStyle={countdownStyle} textColor={TextColor.ACCENT}
                  aria-label={`${countdownSeconds(state)} seconds remaining`}>
                  {countdownSeconds(state)}
                </TextView>
                <TextView as="p" className="sync-track-title" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{script.title}</TextView>
              </div> : <div className={`reading-cues reading-cues-${display.layout}`}>
                {display.layout === 'previous-current-next' && state.previousCue && (
                  <div className="cue-block previous-cue-block" data-testid="previous-cue">
                    <FittedCue text={state.previousCue.text || 'Pause'} maximum={TextStyle.META1} />
                  </div>
                )}
                <div className="cue-block current-cue-block" style={cueTheme} data-testid="current-cue">
                  <FittedCue text={state.currentCue?.text || (state.currentCue ? 'Pause' : 'No cues')}
                    maximum={currentStyle} primary overflow={cueOverflow} />
                </div>
                {display.layout !== 'current' && state.nextCue && (
                  <div className="cue-block next-cue-block" style={mintTheme} data-testid="upcoming-cue">
                    <FittedCue text={state.nextCue.text || 'Pause'} maximum={TextStyle.BODY2} />
                  </div>
                )}
              </div>}
            </div>
          </InteractableBase>
        </div>
        <div className="live-action-dock">
          <div className="performance-footer">
            {display.showProgress && <ScriptProgress engine={engine} />}
            <div className="performance-meta">
              {display.showTiming && <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>
                {timingLabel}
              </TextView>}
              <div role="status" aria-live="polite"
                className={live.showPlaybackStatus || ended ? undefined : 'performance-status-announcement'}>
                <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>{status}</TextView>
              </div>
            </div>
          </div>
          <ButtonGroup>
            {ended ? (
              <LiveButton title="Restart" initialFocusEligible={false} onClick={restart} />
            ) : (
              <LiveButton title="<<" aria-label="Go to beginning" initialFocusEligible={false} onClick={goToBeginning} />
            )}
            {!ended && !manual && (
              <LiveButton title={paused ? '▶' : '||'} aria-label={paused ? 'Resume playback' : 'Pause playback'}
                initialFocusEligible={false} onClick={toggleAutomaticPlayback} />
            )}
          </ButtonGroup>
        </div>
      </div>
    </Page>
  )
}
