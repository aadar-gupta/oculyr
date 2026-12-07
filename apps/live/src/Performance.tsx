import { usePageHeaderMeasurement } from './page-layout'
import { timingText } from './timing-values'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import {
  ButtonRail, ProgressIndicator, ScrollView, TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { BRAND } from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { boundedNavigation } from './live-navigation'
import { LiveButton, LivePage as Page } from './live-theme'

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
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const live = useLive()
  const navigate = useNavigate()
  const reader = useRef<HTMLDivElement>(null)
  const [readerHeight, setReaderHeight] = useState<number>()
  useLayoutEffect(() => {
    const element = reader.current
    if (!element) return
    const measure = () => setReaderHeight(element.clientHeight)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])
  const selectPressed = useRef(false)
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
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const snapshot = useCallback(() => engine.getSnapshot(), [engine])
  const state = useSyncExternalStore(subscribe, snapshot)
  const display = live.display
  const ended = state.status === 'ended'
  const countingIn = state.countdownRemainingMs > 0
  const manual = state.mode === 'manual'
  const status = ended ? 'Finished' : state.status === 'countdown'
    ? `Count in ${state.countdownBeatsRemaining ?? Math.ceil(state.countdownRemainingMs / 1000)}`
    : state.status === 'paused' ? 'Paused' : 'Playing'
  const currentStyle = display.textSize === 'small' ? TextStyle.BODY2_EMPHASIZED
    : display.textSize === 'medium' ? TextStyle.HEADING2 : TextStyle.HEADING1
  const countdownStyle = display.textSize === 'small' ? TextStyle.NUMERAL2 : TextStyle.NUMERAL1
  const mintTheme = { '--uit-color-text-primary': BRAND.palette.neuralMint } as CSSProperties
  const cueTheme = display.textColour === 'neural-mint' ? mintTheme : undefined
  const timingLabel = manual ? 'Manual' : state.mode === 'bpm' ? `${state.presets.bpm.bpm} BPM`
    : `${timingText(state.presets.time.durationMs, 'time')} / cue`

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

  function moveManual(direction: -1 | 1) {
    const snapshot = engine.getSnapshot()
    if (direction < 0 && snapshot.cueIndex === 0 && snapshot.status !== 'ended') return
    if (engine.getSnapshot().status === 'paused') engine.resume()
    if (direction < 0) engine.previous()
    else engine.next()
  }

  function navigateCue(event: KeyboardEvent<HTMLDivElement>) {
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
    <Page ref={pageRef} showHeader={false} headerText={countingIn ? 'Get ready' : script.title} headerMetadata="Private session" enableSystemBarInset={false}>
      <div className="live-action-shell">
        <div className="performance-text-input" onKeyDownCapture={navigateCue} onKeyUpCapture={selectControls}
          onBlurCapture={() => { selectPressed.current = false }} data-testid="performance-surface">
          <ScrollView ref={reader} tabIndex={0} insetForHeader headerHeight={headerHeight}
            ariaLabel="Performance cues"
            aria-description={manual ? 'Left: previous cue. Right: next cue. Up and down move focus or scroll.' : undefined}>
            <div className="cue-stack" style={{ textAlign: display.alignment, minBlockSize: readerHeight }}>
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
                  aria-label={`${Math.ceil(state.countdownRemainingMs / 1000)} seconds remaining`}>
                  {Math.ceil(state.countdownRemainingMs / 1000)}
                </TextView>
                <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{script.title}</TextView>
              </div> : <div className="reading-cues">
                {display.layout === 'previous-current-next' && state.previousCue && (
                  <div className="cue-block" data-testid="previous-cue">
                    <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                      {state.previousCue.text || 'Pause'}
                    </TextView>
                  </div>
                )}
                <div className="cue-block" style={cueTheme} data-testid="current-cue">
                  <TextView as="h1" textStyle={currentStyle}>
                    <strong>{state.currentCue?.text || (state.currentCue ? 'Pause' : 'No cues')}</strong>
                  </TextView>
                </div>
                {display.layout !== 'current' && state.nextCue && (
                  <div className="cue-block" style={mintTheme} data-testid="upcoming-cue">
                    <TextView as="p" textStyle={TextStyle.BODY2}>
                      {state.nextCue.text || 'Pause'}
                    </TextView>
                  </div>
                )}
              </div>}
            </div>
          </ScrollView>
        </div>
        <div className="live-action-dock">
          <div className="performance-footer">
            {display.showProgress && (
              <ProgressIndicator value={state.progress} maximumValue={1} animated={false}
                announceUpdatesForAccessibility={false} aria-label="Script progress" />
            )}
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
          {ended && <ButtonRail>
            <LiveButton title="Restart" initialFocusEligible={false} onClick={restart} />
          </ButtonRail>}
        </div>
      </div>
    </Page>
  )
}
