import { useEffect, useState } from 'react'
import {
  InputTextView, IsolatedControl, Page, PageTransition, ScrollView,
  TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  MAX_BPM, MAX_DURATION_MS, MIN_BPM, MIN_DURATION_MS,
  STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS,
  parseNumber, parsePositive, parseSyncPresets,
} from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import { createTimeline, TapMeasurement } from '@oculyr/sync'
import type { TapMode } from '@oculyr/sync'
import { useLive } from './context'
import { findSample } from './samples'
import { MissingPage } from './MissingPage'
import { adjustTiming, decimalInput, dialPosition, timingInput, timingText } from './timing-values'
import type { TimingStep } from './timing-values'
import { AdvancedActions, DialActions, TapActions } from './TimingActions'

export function TimingPage() {
  const { id } = useParams()
  const live = useLive()
  const script = findSample(id)
  if (!script) return <MissingPage />
  const mode = live.modeFor(script)
  if (mode === 'manual') return (
    <Page headerText="Manual mode" enableSystemBarInset={false}>
      <ScrollView insetForHeader tabIndex={0} ariaLabel="Manual timing">
        <div className="live-copy"><TextView textStyle={TextStyle.BODY2}>Manual playback does not use a timer.</TextView></div>
      </ScrollView>
    </Page>
  )
  return <TimingEditor key={`${script.id}:${mode}:${live.preparationId}`} script={script} mode={mode} />
}

function TimingEditor({ script, mode }: { script: Script; mode: TapMode }) {
  const live = useLive()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const presets = live.presetsFor(script)
  const [value, setValue] = useState(mode === 'bpm' ? presets.bpm.bpm : presets.time.durationMs)
  const [exact, setExact] = useState(String(mode === 'bpm' ? presets.bpm.bpm : presets.time.durationMs / 1000))
  const [beats, setBeats] = useState(String(presets.bpm.beatsPerCue))
  const [offset, setOffset] = useState(String(presets[mode].startOffsetMs / 1000))
  const [stage, setStage] = useState<'dial' | 'tap' | 'advanced'>(() => search.get('input') === 'tap' ? 'tap' : 'dial')
  const [countdown, setCountdown] = useState(String(mode === 'bpm' ? presets.bpm.countdownBeats : presets.time.countdownMs / 1000))
  const [advancedBackup, setAdvancedBackup] = useState({ value, exact, beats, offset, countdown })
  const [issue, setIssue] = useState<string | null>(null)
  const [measurement] = useState(() => new TapMeasurement(mode))
  const [tap, setTap] = useState(measurement.getSnapshot())
  const active = live.activePath === `/scripts/${script.id}/timing`
  const choices = mode === 'bpm' ? STANDARD_BPM_VALUES : STANDARD_DURATION_VALUES_MS
  const position = dialPosition(value, choices)
  const minimum = mode === 'bpm' ? MIN_BPM : MIN_DURATION_MS
  const maximum = mode === 'bpm' ? MAX_BPM : MAX_DURATION_MS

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

  function step(delta: TimingStep) {
    setTiming(adjustTiming(value, mode, delta))
  }

  function openAdvanced() {
    setAdvancedBackup({ value, exact, beats, offset, countdown })
    setIssue(null)
    setStage('advanced')
  }

  function finishAdvanced() {
    try {
      candidate()
      setTiming(timingInput(exact, mode))
      setStage('dial')
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Invalid timing value.')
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
    apply(false)
  }

  function apply(save: boolean, override?: number) {
    try {
      const preset = candidate(override)
      if (live.applyPreset(script, mode, preset, save)) {
        live.begin(script, mode, parseSyncPresets({ ...presets, [mode]: preset }))
        navigate(`/scripts/${script.id}/perform`, { replace: true })
      }
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Invalid timing value.')
    }
  }

  return (
    <PageTransition transitionKey={stage} preservePageState={false}
      initialFocus={{ selector: '[data-oculyr-primary]' }}>
    <Page headerText={stage === 'tap' ? 'Tap sync' : stage === 'advanced' ? 'Timing options' : 'Timing'}
      headerMetadata={script.title} enableSystemBarInset={false}>
      <div className="live-action-shell">
        <ScrollView insetForHeader tabIndex={0} ariaLabel="Timing controls">
          <div className="live-copy timing-content">
            <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED}>
              {stage === 'tap' ? tap.measuredValue === null ? 'Waiting for taps' : timingText(tap.measuredValue, mode) : timingText(value, mode)}
            </TextView>
            {stage === 'dial' && (
              <>
                <IsolatedControl data-oculyr-primary=""
                  value={position} minimumValue={0} maximumValue={choices.length - 1}
                  incrementPercentage={1 / (choices.length - 1)} animated={false}
                  role="slider" aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={value}
                  aria-label={mode === 'bpm' ? 'BPM dial' : 'Duration dial'}
                  aria-valuetext={timingText(value, mode)}
                  onValueChanged={next => { if (next !== position) step(next > position ? 1 : -1) }}
                  onClick={review} />
                <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                  {value === minimum ? 'Minimum reached' : value === maximum ? 'Maximum reached'
                    : mode === 'bpm' ? 'Whole-number BPM' : 'Buttons move between standard time stops'}
                </TextView>
              </>
            )}
            {stage === 'advanced' && (
              <>
                <label htmlFor="timing-exact">
                  <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>
                    {mode === 'bpm' ? 'EXACT BPM' : 'EXACT SECONDS'}
                  </TextView>
                </label>
                <InputTextView text={exact} onTextChange={setExact}
                  hint={mode === 'bpm' ? 'Exact BPM' : 'Exact seconds'} actionLabel="Apply value"
                  inputProps={{ id: 'timing-exact', 'aria-label': mode === 'bpm' ? 'Exact BPM' : 'Exact seconds',
                    inputMode: 'decimal', ...{ 'data-oculyr-primary': '' } }}
                  onSend={text => {
                    try { setTiming(timingInput(text, mode)) }
                    catch (error) { setIssue(error instanceof Error ? error.message : 'Invalid value') }
                  }} />
                {mode === 'bpm' && <>
                  <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                    BPM is rounded to the nearest whole number.
                  </TextView>
                  <label htmlFor="timing-beats">
                    <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>BEATS PER CUE</TextView>
                  </label>
                  <InputTextView text={beats} onTextChange={setBeats} hint="Beats per cue"
                    inputProps={{ id: 'timing-beats', 'aria-label': 'Beats per cue', inputMode: 'decimal' }} />
                  <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                    How many beats each cue stays visible. Fractional beats are supported.
                  </TextView>
                </>}
                <label htmlFor="timing-offset">
                  <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>START OFFSET IN SECONDS</TextView>
                </label>
                <InputTextView text={offset} onTextChange={setOffset} hint="Start offset in seconds"
                  inputProps={{ id: 'timing-offset', 'aria-label': 'Start offset in seconds', inputMode: 'decimal' }} />
                <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                  0 starts at the beginning of the text.
                </TextView>
                <label htmlFor="timing-countdown">
                  <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>
                    {mode === 'bpm' ? 'COUNT-IN BEATS' : 'COUNT-IN SECONDS'}
                  </TextView>
                </label>
                <InputTextView text={countdown} onTextChange={setCountdown} hint="Optional count in"
                  inputProps={{ id: 'timing-countdown', 'aria-label': 'Count in amount', inputMode: 'decimal' }} />
                <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                  0 starts immediately. Set a count-in only when you need one.
                </TextView>
              </>
            )}
            {stage === 'tap' && (
              <>
                <TextView as="p" textStyle={TextStyle.BODY2}>{tap.tapCount} taps · {tap.stability}</TextView>
                <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                  {tap.intervalsMs.length} of 8 recent intervals
                </TextView>
                {tap.boundary && <TextView as="p" textStyle={TextStyle.BODY2}>
                  {tap.boundary === 'above-maximum' ? 'Above' : 'Below'} permitted range. Reset or adjust manually.
                </TextView>}
              </>
            )}
            {(issue || live.presetIssue) && <div role="status">
              <TextView as="p" textStyle={TextStyle.BODY2}>{issue ?? live.presetIssue}</TextView>
            </div>}
          </div>
        </ScrollView>
        <div className="live-action-dock">
          {stage === 'dial' && <DialActions
            minimum={value === minimum} maximum={value === maximum}
            adjust={step} confirm={review} advanced={openAdvanced}
            measure={() => { setIssue(null); setStage('tap') }} />}
          {stage === 'advanced' && <AdvancedActions done={finishAdvanced} save={() => apply(true)} cancel={() => {
            setTiming(advancedBackup.value)
            setExact(advancedBackup.exact)
            setBeats(advancedBackup.beats)
            setOffset(advancedBackup.offset)
            setCountdown(advancedBackup.countdown)
            setStage('dial')
          }} />}
          {stage === 'tap' && <TapActions
            canConfirm={tap.canConfirm}
            tap={() => {
              const result = measurement.tap()
              setTap(result.snapshot)
              setIssue(result.resetByInactivity ? 'Start tapping again.'
                : result.accepted ? null : 'Tap not counted. Try again.')
            }}
            reset={() => { setTap(measurement.reset()); setIssue(null) }}
            confirm={() => {
              const result = measurement.confirm()
              apply(false, result.mode === 'bpm' ? result.bpm : result.durationMs)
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
    </PageTransition>
  )
}
