import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { ComponentRef, CSSProperties, KeyboardEvent } from 'react'
import {
  Button, ButtonRail, Page, ProgressIndicator, ScrollView, TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { BRAND } from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { findSample } from './samples'

export function PerformanceRoute() {
  const { id } = useParams()
  const live = useLive()
  const script = findSample(id)
  if (!script) return <MissingPage />
  if (!live.session || live.session.scriptId !== id) {
    return <SetupPage />
  }

  return <PerformanceScreen script={script} engine={live.session.engine} />
}

function PerformanceScreen({ script, engine }: { script: Script; engine: PlaybackEngine }) {
  const live = useLive()
  const navigate = useNavigate()
  const primary = useRef<ButtonHandle>(null)
  const cues = useRef<ComponentRef<typeof ScrollView>>(null)
  const restart = useRef<ButtonHandle>(null)
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const snapshot = useCallback(() => engine.getSnapshot(), [engine])
  const state = useSyncExternalStore(subscribe, snapshot)
  const display = live.display
  const ended = state.status === 'ended'
  const manual = state.mode === 'manual'
  const status = ended ? 'Finished' : state.status === 'countdown'
    ? `Count in ${state.countdownBeatsRemaining ?? Math.ceil(state.countdownRemainingMs / 1000)}`
    : state.status === 'paused' ? 'Paused' : 'Playing'
  const currentStyle = display.textSize === 'small' ? TextStyle.BODY1
    : display.textSize === 'medium' ? TextStyle.HEADING2 : TextStyle.HEADING1
  const mintTheme = { '--uit-color-text-primary': BRAND.palette.neuralMint } as CSSProperties
  const cueTheme = display.textColour === 'neural-mint' ? mintTheme : undefined
  const timingLabel = manual ? 'Manual' : state.mode === 'bpm' ? `${state.presets.bpm.bpm} BPM` : 'Timed'

  useEffect(() => {
    if (ended) restart.current?.getElement()?.focus()
    else if (manual) cues.current?.focus()
    else primary.current?.getElement()?.focus()
  }, [ended, manual])

  function exit() {
    live.exit()
    navigate('/', { replace: true })
  }

  function moveManual(direction: -1 | 1) {
    const snapshot = engine.getSnapshot()
    if (direction < 0 && snapshot.cueIndex === 0 && snapshot.status !== 'ended') return
    if (engine.getSnapshot().status === 'paused') engine.resume()
    if (direction < 0) engine.previous()
    else engine.next()
  }

  function navigateCue(event: KeyboardEvent<HTMLDivElement>) {
    if (!manual || document.hidden || live.activePath !== `/scripts/${script.id}/perform`
      || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat || (ended && event.key === 'ArrowRight')) return
    moveManual(event.key === 'ArrowLeft' ? -1 : 1)
  }

  return (
    <Page headerText={script.title} headerMetadata="Local sample" enableSystemBarInset={false}>
      <div className="live-action-shell">
        <div className="performance-text-input" onKeyDownCapture={navigateCue}>
          <ScrollView ref={cues} data-oculyr-primary={manual ? '' : undefined}
            insetForHeader tabIndex={0} ariaLabel="Performance cues"
            aria-description={manual ? 'Left: previous cue. Right: next cue. Up and down move focus or scroll.' : undefined}>
            <div className="cue-stack" style={{ textAlign: display.alignment }}>
              <div className="performance-counter">
                {display.showCueCounter && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                  Cue {state.cueIndex + 1} of {state.cueCount}
                </TextView>}
              </div>
              <div className="reading-cues">
                {display.layout === 'previous-current-next' && state.previousCue && (
                  <div className="cue-block" data-testid="previous-cue">
                    <TextView as="p" textStyle={TextStyle.BODY2} textColor={TextColor.SECONDARY}>
                      {state.previousCue.text || 'Pause'}
                    </TextView>
                  </div>
                )}
                <div className="cue-block" style={cueTheme} data-testid="current-cue">
                  <TextView as="p" textStyle={currentStyle}>
                    {state.currentCue?.text || (state.currentCue ? 'Pause' : 'No cues')}
                  </TextView>
                </div>
                {display.layout !== 'current' && state.nextCue && (
                  <div className="cue-block" style={mintTheme} data-testid="upcoming-cue">
                    <TextView as="p" textStyle={TextStyle.BODY2}>
                      {state.nextCue.text || 'Pause'}
                    </TextView>
                  </div>
                )}
              </div>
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
              {display.showTiming && !manual && <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>
                {Math.round((state.cueProgress ?? 0) * 100)}% cue
              </TextView>}
              <div role="status" aria-live="polite">
                <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>{status}</TextView>
              </div>
            </div>
          </div>
          <ButtonRail>
            {!manual && (
              <Button ref={primary} data-oculyr-primary="" title={state.status === 'paused' ? 'Resume' : 'Pause'}
                disabled={ended} onClick={() => state.status === 'paused' ? engine.resume() : engine.pause()} />
            )}
            <Button ref={restart} title="Restart" onClick={() => engine.restart()} />
            <Button title="Adjust sync" onClick={() => {
              engine.pause()
              navigate(`/scripts/${script.id}`, { replace: true })
            }} />
            <Button title="Exit" onClick={exit} />
          </ButtonRail>
        </div>
      </div>
    </Page>
  )
}
