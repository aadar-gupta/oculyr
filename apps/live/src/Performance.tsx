import { timingText } from './timing-values'
import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import {
  type ButtonHandle, ButtonGroup, IconImage, ProgressIndicator, TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import { useParams } from 'react-router-dom'
import type { Script } from '@oculyr/shared-types'
import type { PlaybackEngine, PlaybackSnapshot } from '@oculyr/sync'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { LiveButton, LivePage as Page } from './live-theme'
import { FittedCue } from './FittedCue'
import { BpmBeatIndicator } from './BpmBeatIndicator'
import speechIcon from '@wearables-ui-toolkit/icons/svg/speechbubble__filled.svg'
import songIcon from './assets/song-note.svg'
import beginningIcon from '@wearables-ui-toolkit/icons/svg/mediaskipbackward__filled.svg'
import pauseIcon from '@wearables-ui-toolkit/icons/svg/mediapause__filled.svg'
import playIcon from '@wearables-ui-toolkit/icons/svg/circleplay__filled.svg'

const mintTheme = { '--uit-color-text-primary': 'var(--uit-color-text-accent)' } as CSSProperties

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

function clockLabel(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function ScriptProgress({ engine }: { engine: PlaybackEngine }) {
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const snapshot = useCallback(() => engine.getSnapshot(), [engine])
  const { progress, positionMs, durationMs } = useSyncExternalStore(subscribe, snapshot)
  const bar = <ProgressIndicator value={progress} maximumValue={1} animated={false}
    announceUpdatesForAccessibility={false} aria-label="Script progress" />
  if (positionMs === null || durationMs === null) return bar
  return <div className="performance-progress">
    <TextView textStyle={TextStyle.META2}>{clockLabel(positionMs)}</TextView>
    {bar}
    <TextView textStyle={TextStyle.META2}>{clockLabel(durationMs)}</TextView>
  </div>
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
  const primary = useRef<ButtonHandle>(null)
  const active = live.activePath === `/scripts/${script.id}/perform`
  useLayoutEffect(() => {
    if (!active) return
    const starting = engine.getSnapshot().status === 'idle'
    if (starting) engine.start()
    if (document.hidden) engine.pause()
  }, [active, engine])
  const state = useReaderSnapshot(engine)
  const display = live.display
  const ended = state.status === 'ended'
  const countingIn = state.countdownRemainingMs > 0
  const countInValue = state.mode === 'bpm' ? state.countdownBeatsRemaining ?? countdownSeconds(state) : countdownSeconds(state)
  const manual = state.mode === 'manual'
  const paused = state.status === 'paused'
  const status = ended ? 'Finished' : state.status === 'countdown'
    ? `Count in ${state.countdownBeatsRemaining ?? countdownSeconds(state)}`
    : state.status === 'paused' ? 'Paused' : 'Playing'
  const currentStyle = display.textSize === 'small' ? TextStyle.BODY2_EMPHASIZED
    : display.textSize === 'medium' ? TextStyle.HEADING2 : TextStyle.HEADING1
  const countdownStyle = display.textSize === 'small' ? TextStyle.NUMERAL2 : TextStyle.NUMERAL1
  const cueTheme = display.textColour === 'neural-mint' ? mintTheme : undefined
  const timingLabel = useMemo(() => manual ? 'Manual' : state.mode === 'bpm' ? `BPM ${state.presets.bpm.bpm}`
    : `${timingText(state.presets.time.durationMs, 'time')} / cue`,
  [manual, state.mode, state.presets.bpm.bpm, state.presets.time.durationMs])

  useLayoutEffect(() => {
    if (active && !document.hidden && !document.activeElement?.closest('[role="banner"], dialog')) {
      primary.current?.getElement()?.focus({ preventScroll: true })
    }
  }, [active, ended, manual])

  function restart() {
    if (!active || document.hidden || engine.getSnapshot().status !== 'ended') return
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
  }

  function moveManual(direction: -1 | 1) {
    const snapshot = engine.getSnapshot()
    if (direction < 0 && snapshot.cueIndex === 0 && snapshot.status !== 'ended') return
    if (engine.getSnapshot().status === 'paused') engine.resume()
    if (direction < 0) engine.previous()
    else engine.next()
  }

  function navigateCue(event: KeyboardEvent<HTMLDivElement>) {
    if (!active || event.defaultPrevented) return
    const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
    if (event.key !== 'ArrowUp' && !(manual && horizontal)) return
    event.preventDefault()
    event.stopPropagation()
    if (document.hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return
    if (event.key === 'ArrowUp') {
      live.focusHeader('performance')
      return
    }
    if (ended && event.key === 'ArrowRight') return
    moveManual(event.key === 'ArrowLeft' ? -1 : 1)
  }

  return (
    <Page showHeader={false} headerText={countingIn ? 'Get ready' : script.title} headerMetadata="Private session" enableSystemBarInset={false}>
      <div className="live-action-shell">
        <div role="region" aria-label="Performance cues" className="reading-surface" data-testid="performance-surface">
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
                aria-label={`${countInValue} ${state.mode === 'bpm' ? 'beats' : 'seconds'} remaining`}>
                {countInValue}
              </TextView>
              <TextView as="p" className="sync-track-title" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{script.title}</TextView>
            </div> : <div className={`reading-cues reading-cues-${display.layout}`}>
              {display.layout === 'previous-current-next' && state.previousCue && (
                <div className="cue-block previous-cue-block" data-testid="previous-cue">
                  <FittedCue text={state.previousCue.text || 'Pause'} maximum={TextStyle.BODY2} />
                </div>
              )}
              <div className="cue-block current-cue-block" style={cueTheme} data-testid="current-cue">
                <FittedCue text={state.currentCue?.text || (state.currentCue ? 'Pause' : 'No cues')}
                  maximum={currentStyle} primary />
              </div>
              {display.layout !== 'current' && state.nextCue && (
                <div className="cue-block next-cue-block" data-testid="upcoming-cue">
                  <FittedCue text={state.nextCue.text || 'Pause'} maximum={TextStyle.BODY2} />
                </div>
              )}
            </div>}
          </div>
        </div>
        <div className="live-action-dock" onKeyDownCapture={navigateCue}>
          <div className="performance-footer">
            {!countingIn && <BpmBeatIndicator engine={engine} />}
            {display.showProgress && <ScriptProgress engine={engine} />}
            <div role="status" aria-live="polite"
                className={live.showPlaybackStatus || ended ? 'performance-meta' : 'performance-status-announcement'}>
                <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>{status}</TextView>
            </div>
          </div>
          <ButtonGroup>
            {ended ? (
              <LiveButton title="Restart" ref={primary} data-oculyr-primary="" onActivate={restart} />
            ) : (
              <LiveButton icon={beginningIcon} aria-label="Go to beginning"
                ref={manual ? primary : undefined} data-oculyr-primary={manual ? '' : undefined}
                aria-description={manual ? 'Swipe left or right to change cues. Up opens menu navigation.' : undefined}
                initialFocusEligible={manual} onActivate={goToBeginning} />
            )}
            {!ended && !manual && (
              <LiveButton icon={paused ? playIcon : pauseIcon} aria-label={paused ? 'Resume playback' : 'Pause playback'}
                ref={primary} data-oculyr-primary="" onActivate={toggleAutomaticPlayback} />
            )}
          </ButtonGroup>
          {!countingIn && <div className="performance-track">
            <span className="track-type-icon" aria-hidden="true"><IconImage source={script.textType === 'song' ? songIcon : speechIcon} /></span>
            <TextView className="sync-track-title" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>{script.title}</TextView>
            {display.showTiming && <>
              <span aria-hidden="true">|</span>
              <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>{timingLabel}</TextView>
            </>}
          </div>}
        </div>
      </div>
    </Page>
  )
}
