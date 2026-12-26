import { ScreenHeading } from './ScreenHeading'
import { LivePage as Page } from './live-theme'
import { useContext, useEffect, useState } from 'react'
import {
  InputTextView,
  TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  MAX_BPM, MAX_DURATION_MS, MIN_BPM, MIN_DURATION_MS,
  parseNumber, parsePositive, parseSyncPresets,
} from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import { createTimeline, TapMeasurement } from '@oculyr/sync'
import type { TapMode } from '@oculyr/sync'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { decimalInput, timingInput, timingProblem } from './timing-values'
import { AdvancedActions, DialActions, TapActions, TapTarget } from './TimingActions'
import { TimingDial } from './TimingDial'
import { TimingFields, TimingOptions } from './TimingOptions'
import { HelpContext } from './help-context'
import { TapFeedback, TimingReadout } from './TimingReadout'
import { StepNavigation } from './StepNavigation'
import { boundedNavigation, navigationDepth } from './live-navigation'

export function TimingPage() {
  const { id } = useParams()
  const live = useLive()
  const script = live.scriptFor(id)
  if (!script) return <MissingPage />
  const mode = script.textType === 'song' ? 'bpm' : 'time'
  return <TimingEditor key={`${script.id}:${mode}:${live.preparationId}`} script={script} mode={mode} />
}

function TimingEditor({ script, mode }: { script: Script; mode: TapMode }) {
  const live = useLive()
  const navigate = useNavigate()
  const location = useLocation()
  const [search, setSearch] = useSearchParams()
  const presets = live.presetsFor(script)
  const [value, setValue] = useState(mode === 'bpm' ? presets.bpm.bpm : presets.time.durationMs)
  const [exact, setExact] = useState(String(mode === 'bpm' ? presets.bpm.bpm : presets.time.durationMs / 1000))
  const [beats, setBeats] = useState(String(presets.bpm.beatsPerCue))
  const [offset, setOffset] = useState(String(presets[mode].startOffsetMs / 1000))
  const view = search.get('view')
  const stage = search.get('input') === 'tap' ? 'tap'
    : view === 'advanced' || view === 'options' ? view : 'dial'
  const [advancedField, setAdvancedField] = useState(0)
  const advancedCount = mode === 'bpm' ? 4 : 3
  const [countdown, setCountdown] = useState(String(mode === 'bpm' ? presets.bpm.countdownBeats : presets.time.countdownMs / 1000))
  const [advancedBackup, setAdvancedBackup] = useState({ value, exact, beats, offset, countdown })
  const [issue, setIssue] = useState<string | null>(null)
  const [measurement] = useState(() => new TapMeasurement(mode))
  const [tap, setTap] = useState(measurement.getSnapshot())
  const active = live.activePath === `/scripts/${script.id}/timing`
  const { setTiming: setHelpTiming } = useContext(HelpContext)
  useEffect(() => {
    if (active) setHelpTiming({ path: live.activePath, stage })
  }, [active, stage, live.activePath, setHelpTiming])
  const minimum = mode === 'bpm' ? MIN_BPM : MIN_DURATION_MS
  const maximum = mode === 'bpm' ? MAX_BPM : MAX_DURATION_MS
  const tapValue = tap.measuredValue ?? (mode === 'bpm' ? value : null)
  const readoutTitle = stage === 'tap' ? 'Tap Sync' : mode === 'bpm' ? 'Tempo' : 'Cue duration'

  function setStage(next: 'dial' | 'tap' | 'advanced' | 'options') {
    const parent = location.state?.timingParentDepth
    const steps = Number.isSafeInteger(parent) ? navigationDepth() - Number(parent) : 0
    if (next === 'dial' && location.state?.timingParentPath === location.pathname
      && Number(parent) >= 0 && steps > 0 && steps < 5) {
      navigate(-steps)
      return
    }
    const params = new URLSearchParams(search)
    params.delete('input')
    params.delete('view')
    if (next === 'tap') params.set('input', 'tap')
    else if (next !== 'dial') params.set('view', next)
    const state = stage === 'dial' ? {
      ...location.state, timingParentPath: location.pathname, timingParentDepth: navigationDepth(),
    } : location.state
    setSearch(params, { ...boundedNavigation(next === 'dial'), state })
  }

  useEffect(() => {
    if (!active || stage !== 'tap') return
    function hidden() {
      if (document.hidden) {
        setTap(measurement.reset())
        setIssue('Measurement reset while the page was hidden.')
      }
    }
    document.addEventListener('visibilitychange', hidden)
    return () => { document.removeEventListener('visibilitychange', hidden) }
  }, [active, stage, measurement])

  function setTiming(next: number) {
    const selected = mode === 'bpm' ? Math.round(next) : next
    setValue(selected)
    setExact(String(mode === 'bpm' ? selected : selected / 1000))
    setIssue(null)
  }

  function openAdvanced() {
    setAdvancedBackup({ value, exact, beats, offset, countdown })
    setIssue(null)
    setAdvancedField(-1)
    setStage('advanced')
  }

  function showIssue(error: unknown) {
    const problem = timingProblem(error)
    setIssue(problem.message)
    if (stage === 'advanced' && problem.field !== 'unknown') {
      setAdvancedField(problem.field === 'exact' ? 0 : problem.field === 'beats' ? 1
        : problem.field === 'offset' ? mode === 'bpm' ? 2 : 1 : advancedCount - 1)
    }
  }

  function finishAdvanced() {
    try {
      candidate()
      setTiming(timingInput(exact, mode))
      setStage('dial')
    } catch (error) {
      showIssue(error)
    }
  }

  function candidate(override?: number) {
    const next = override === undefined ? timingInput(exact, mode) : mode === 'bpm' ? Math.round(override) : override
    const startOffsetMs = parseNumber(decimalInput(offset, 'Start offset') * 1000, 'startOffsetMs')
    const count = parseNumber(decimalInput(countdown, 'Count in'), 'countdown')
    const preset = mode === 'bpm'
      ? { ...presets.bpm, bpm: next, beatsPerCue: parsePositive(decimalInput(beats, 'Beats per cue'), 'beatsPerCue'), startOffsetMs, countdownBeats: count }
      : { ...presets.time, durationMs: next, startOffsetMs, countdownMs: count * 1000 }
    const all = parseSyncPresets({ ...presets, [mode]: preset })
    createTimeline(script.cues, mode, all)
    return all[mode]
  }

  function review() {
    apply()
  }

  function apply(override?: number) {
    try {
      const preset = candidate(override)
      if (live.applyPreset(script, mode, preset)) {
        live.begin(script, mode, parseSyncPresets({ ...presets, [mode]: preset }))
        if (location.state?.returnToPerformance) navigate(-1)
        else navigate(`/scripts/${script.id}/perform`, { replace: true })
      }
    } catch (error) {
      showIssue(error)
    }
  }

  if (stage === 'advanced' && advancedField < 0) {
    const fields: [string, string][] = mode === 'bpm'
      ? [['Exact BPM', exact], ['Beats per cue', beats]] : [['Exact seconds', exact]]
    fields.push(['Start offset', offset + ' s'], ['Count in', countdown + (mode === 'bpm' ? ' beats' : ' s')])
    return <TimingFields values={fields} choose={setAdvancedField} />
  }

  if (stage === 'options') return <TimingOptions title={script.title}
    confirm={review} tap={() => { setTap(measurement.reset()); setIssue(null); setStage('tap') }}
    advanced={openAdvanced} done={() => setStage('dial')} />

  return (
    <Page showHeader={false} headerText={stage === 'tap' ? 'Tap sync' : stage === 'advanced' ? 'Timing options' : 'Timing'}
      headerMetadata={script.title} enableSystemBarInset={false}>
      <div className="live-action-shell">
        <div className="timing-pane" role="region" aria-label="Timing controls">
          <div className={stage === 'advanced' ? 'live-copy timing-content'
            : `live-copy timing-presentation${stage === 'tap' ? ' timing-presentation-tap' : ''}`}
            data-testid={stage === 'advanced' ? undefined : 'timing-presentation'}>
            <ScreenHeading title={stage === 'advanced' ? 'Timing options' : readoutTitle}
              back={() => {
                if (stage === 'advanced') {
                  setAdvancedField(-1); return
                }
                if (stage === 'tap' && !location.search.includes('input=tap')) { setStage('dial'); return }
                if (navigationDepth()) navigate(-1)
                else navigate(`/scripts/${script.id}`, { replace: true })
              }} />
            <div className={stage === 'advanced' ? 'timing-content' : 'timing-focus'}>
            {stage !== 'advanced' && (stage !== 'tap' || !tap.boundary) &&
              <TimingReadout mode={mode} value={stage === 'tap' ? tapValue : value}
                size={stage === 'tap' ? 'medium' : 'large'} />}
            {stage === 'dial' && (
              <>
                <TimingDial mode={mode} value={value} active={active} change={setTiming} confirm={review} />
                {(value === minimum || value === maximum) && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                  {value === minimum ? 'Minimum reached' : 'Maximum reached'}
                </TextView>}
              </>
            )}
            {stage === 'advanced' && (
              <>
                {advancedField === 0 && <><label htmlFor="timing-exact">
                  <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>
                    {mode === 'bpm' ? 'EXACT BPM' : 'EXACT SECONDS'}
                  </TextView>
                </label>
                <InputTextView text={exact} onTextChange={setExact}
                  hint={mode === 'bpm' ? 'Exact BPM' : 'Exact seconds'} actionLabel="Apply value" showActionButton={false}
                  inputProps={{ id: 'timing-exact', 'aria-label': mode === 'bpm' ? 'Exact BPM' : 'Exact seconds',
                    inputMode: 'decimal', autoFocus: true, maxLength: 24, ...{ 'data-oculyr-primary': '' } }}
                  onSend={text => {
                    try { setTiming(timingInput(text, mode)) }
                    catch (error) { showIssue(error) }
                  }} /></>}
                {mode === 'bpm' && advancedField === 1 && <>
                  <label htmlFor="timing-beats">
                    <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>BEATS PER CUE</TextView>
                  </label>
                  <InputTextView text={beats} onTextChange={setBeats} hint="Beats per cue"
                    inputProps={{ id: 'timing-beats', 'aria-label': 'Beats per cue', inputMode: 'decimal', autoFocus: true, maxLength: 24, ...{ 'data-oculyr-primary': '' } }} />
                </>}
                {advancedField === (mode === 'bpm' ? 2 : 1) && <><label htmlFor="timing-offset">
                  <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>START OFFSET IN SECONDS</TextView>
                </label>
                <InputTextView text={offset} onTextChange={setOffset} hint="Start offset in seconds"
                  inputProps={{ id: 'timing-offset', 'aria-label': 'Start offset in seconds', inputMode: 'decimal', autoFocus: true, maxLength: 24, ...{ 'data-oculyr-primary': '' } }} /></>}
                {advancedField === advancedCount - 1 && <><label htmlFor="timing-countdown">
                  <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>
                    {mode === 'bpm' ? 'COUNT-IN BEATS' : 'COUNT-IN SECONDS'}
                  </TextView>
                </label>
                <InputTextView text={countdown} onTextChange={setCountdown} hint="Optional count in"
                  inputProps={{ id: 'timing-countdown', 'aria-label': 'Count in amount', inputMode: 'decimal', autoFocus: true, maxLength: 24, ...{ 'data-oculyr-primary': '' } }} /></>}
              </>
            )}
            {stage === 'tap' && (
              <>
                <TapFeedback count={tap.tapCount} uneven={tap.stability === 'variable' && !tap.boundary} />
                <TapTarget pulseMs={mode === 'bpm' ? 60_000 / value : 1800} count={tap.tapCount} tap={() => {
                  const result = measurement.tap()
                  setTap(result.snapshot)
                  setIssue(result.resetByInactivity ? 'Start tapping again.'
                    : result.accepted ? null : 'Tap not counted. Try again.')
                }} />
                {tap.boundary && <TextView as="p" textStyle={TextStyle.META1}>
                  {tap.boundary === 'above-maximum' ? 'Above' : 'Below'} permitted range.
                </TextView>}
              </>
            )}
            {(issue || live.presetIssue) && <div role="status">
              <TextView as="p" textStyle={TextStyle.META1}>{issue ?? live.presetIssue}</TextView>
            </div>}
            </div>
          </div>
        </div>
        <div className="live-action-dock">
          {stage === 'dial' && <DialActions mode={mode} confirm={review} options={() => setStage('options')} />}
          {stage === 'advanced' && <><StepNavigation index={advancedField} count={advancedCount} label="Timing fields" change={setAdvancedField} />
          <AdvancedActions done={finishAdvanced} cancel={() => {
            setTiming(advancedBackup.value)
            setExact(advancedBackup.exact)
            setBeats(advancedBackup.beats)
            setOffset(advancedBackup.offset)
            setCountdown(advancedBackup.countdown)
            setStage('dial')
          }} /></>}
          {stage === 'tap' && <TapActions
            canConfirm={tap.canConfirm}
            reset={() => { setTap(measurement.reset()); setIssue(null) }}
            confirm={() => {
              const result = measurement.confirm()
              apply(result.mode === 'bpm' ? result.bpm : result.durationMs)
            }}
            adjust={() => {
              if (tap.canConfirm) {
                const result = measurement.confirm()
                setTiming(result.mode === 'bpm' ? result.bpm : result.durationMs)
              }
              setStage('dial')
            }} />}
        </div>
      </div>
    </Page>
  )
}
