import { useEffect, useState } from 'react'
import {
  InputTextView, IsolatedControl, Page, PageTransition, ScrollView,
  TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import {
  MAX_BPM, MAX_DURATION_MS, MIN_BPM, MIN_DURATION_MS,
  STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS,
  parseNumber, parsePositive, parseSyncPresets, stepBpm, stepDurationMs,
} from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import { createTimeline, TapMeasurement } from '@oculyr/sync'
import type { TapMode } from '@oculyr/sync'
import { useLive } from './context'
import { findSample } from './samples'
import { MissingPage } from './MissingPage'
import { decimalInput, dialPosition, timingInput, timingText } from './timing-values'
import { ConfirmActions, DialActions, TapActions } from './TimingActions'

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
  const presets = live.presetsFor(script)
  const [value, setValue] = useState(mode === 'bpm' ? presets.bpm.bpm : presets.time.durationMs)
  const [exact, setExact] = useState(String(mode === 'bpm' ? presets.bpm.bpm : presets.time.durationMs / 1000))
  const [beats, setBeats] = useState(String(presets.bpm.beatsPerCue))
  const [offset, setOffset] = useState(String(presets[mode].startOffsetMs / 1000))
  const [stage, setStage] = useState<'dial' | 'tap' | 'confirm'>('dial')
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
    setValue(next)
    setExact(String(mode === 'bpm' ? next : next / 1000))
    setIssue(null)
  }

  function step(direction: 'previous' | 'next') {
    setTiming(mode === 'bpm' ? stepBpm(value, direction) : stepDurationMs(value, direction))
  }

  function candidate() {
    const next = timingInput(exact, mode)
    const startOffsetMs = parseNumber(decimalInput(offset, 'Start offset') * 1000, 'startOffsetMs')
    const preset = mode === 'bpm'
      ? { ...presets.bpm, bpm: next, beatsPerCue: parsePositive(decimalInput(beats, 'Beats per cue'), 'beatsPerCue'), startOffsetMs }
      : { ...presets.time, durationMs: next, startOffsetMs }
    const all = parseSyncPresets({ ...presets, [mode]: preset })
    createTimeline(script.cues, mode, all)
    return all[mode]
  }

  function review() {
    try {
      candidate()
      setTiming(timingInput(exact, mode))
      setStage('confirm')
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Invalid timing value.')
    }
  }

  function apply(save: boolean) {
    try {
      if (live.applyPreset(script, mode, candidate(), save)) navigate(-1)
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Invalid timing value.')
    }
  }

  return (
    <PageTransition transitionKey={stage} preservePageState={false}
      initialFocus={{ selector: '[data-oculyr-primary]' }}>
    <Page headerText={stage === 'tap' ? 'Tap sync' : stage === 'confirm' ? 'Apply timing' : 'Timing'}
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
                  onValueChanged={next => { if (next !== position) step(next > position ? 'next' : 'previous') }}
                  onClick={review} />
                <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                  {value === minimum ? 'Minimum reached' : value === maximum ? 'Maximum reached' : 'Select the dial to confirm'}
                </TextView>
                <InputTextView text={exact} onTextChange={setExact}
                  hint={mode === 'bpm' ? 'Exact BPM' : 'Exact seconds'} actionLabel="Apply value"
                  inputProps={{ 'aria-label': mode === 'bpm' ? 'Exact BPM' : 'Exact seconds', inputMode: 'decimal' }}
                  onSend={text => {
                    try { setTiming(timingInput(text, mode)) }
                    catch (error) { setIssue(error instanceof Error ? error.message : 'Invalid value') }
                  }} />
                {mode === 'bpm' && <InputTextView text={beats} onTextChange={setBeats} hint="Beats per cue"
                  inputProps={{ 'aria-label': 'Beats per cue', inputMode: 'decimal' }} />}
                <InputTextView text={offset} onTextChange={setOffset} hint="Start offset in seconds"
                  inputProps={{ 'aria-label': 'Start offset in seconds', inputMode: 'decimal' }} />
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
            {stage === 'confirm' && <TextView as="p" textStyle={TextStyle.BODY2}>
              {mode === 'bpm' ? `${beats} beats per cue. ` : ''}Start offset: {offset} seconds.
              {' '}Save default stores this mode on this device, not in the cloud.
            </TextView>}
            {(issue || live.presetIssue) && <div role="status">
              <TextView as="p" textStyle={TextStyle.BODY2}>{issue ?? live.presetIssue}</TextView>
            </div>}
          </div>
        </ScrollView>
        <div className="live-action-dock">
          {stage === 'dial' && <DialActions
            minimum={value === minimum} maximum={value === maximum}
            decrease={() => step('previous')} increase={() => step('next')}
            measure={() => { setIssue(null); setStage('tap') }} />}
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
              setTiming(result.mode === 'bpm' ? result.bpm : result.durationMs)
              setStage('dial')
            }}
            adjust={() => setStage('dial')} />}
          {stage === 'confirm' && <ConfirmActions
            useOnce={() => apply(false)} save={() => apply(true)}
            adjust={() => setStage('dial')} />}
        </div>
      </div>
    </Page>
    </PageTransition>
  )
}
