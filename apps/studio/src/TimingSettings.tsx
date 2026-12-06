import { useState } from 'react'
import { MAX_DURATION_MS } from '@oculyr/shared-types'
import type { Script, SyncMode } from '@oculyr/shared-types'
import { TapMeasurement } from '@oculyr/sync'
import type { TapMode } from '@oculyr/sync'
import { useStudio } from './context'
import { editText, modeForText, modesForText } from './model'
import { NumericField } from './components'

export function TimingSettings({ script }: { script: Script }) {
  const { store } = useStudio()
  const mode = modeForText(script)
  const modes = modesForText(script)
  function update(selected: SyncMode, patch: Record<string, number>) {
    return store.mutate(state => editText(state, script.id, current => ({
      presets: { ...current.presets, [selected]: { ...current.presets[selected], ...patch } },
    })))
  }
  return (
    <>
      <section className="surface timing-settings"><h2>Oculyr Sync</h2><p className="muted">
        {script.textType === 'song' ? 'Songs use BPM or Manual.' : 'Speeches use Manual or Time.'} Each mode keeps its own saved settings.
      </p>
        <div className="mode-tabs" role="tablist" aria-label="Synchronization modes">
          {modes.map((item, index) => <button key={item} id={`mode-${item}`} role="tab"
            aria-selected={mode === item} aria-controls="timing-panel" tabIndex={mode === item ? 0 : -1}
            onClick={() => store.mutate(state => editText(state, script.id, () => ({ defaultMode: item })))}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const next = event.key === 'Home' ? modes[0]! : event.key === 'End' ? modes.at(-1)!
                : modes[(index + (event.key === 'ArrowRight' ? 1 : modes.length - 1)) % modes.length]!
              store.mutate(state => editText(state, script.id, () => ({ defaultMode: next })))
              document.getElementById(`mode-${next}`)?.focus()
            }}>{item === 'bpm' ? 'BPM' : item === 'time' ? 'Time' : 'Manual'}</button>)}
        </div>
        <div id="timing-panel" role="tabpanel" aria-labelledby={`mode-${mode}`} className="timing-fields">
          {mode === 'bpm' && <>
            <NumericField label="BPM" min={1} max={300} step={1} value={script.presets.bpm.bpm}
              apply={value => update('bpm', { bpm: Math.round(value!) })} />
            <NumericField label="Beats per cue" min={0} value={script.presets.bpm.beatsPerCue}
              apply={value => update('bpm', { beatsPerCue: value! })} />
            <NumericField label="Count-in beats" min={0} value={script.presets.bpm.countdownBeats}
              apply={value => update('bpm', { countdownBeats: value! })} />
            <NumericField label="Start offset in seconds" min={0} value={script.presets.bpm.startOffsetMs / 1000}
              apply={value => update('bpm', { startOffsetMs: value! * 1000 })} />
          </>}
          {mode === 'time' && <>
            <NumericField label="Seconds per cue" min={1} max={MAX_DURATION_MS / 1000} value={script.presets.time.durationMs / 1000}
              apply={value => update('time', { durationMs: value! * 1000 })} />
            <NumericField label="Count-in seconds" min={0} value={script.presets.time.countdownMs / 1000}
              apply={value => update('time', { countdownMs: value! * 1000 })} />
            <NumericField label="Start offset in seconds" min={0} value={script.presets.time.startOffsetMs / 1000}
              apply={value => update('time', { startOffsetMs: value! * 1000 })} />
          </>}
          {mode === 'manual' && <>
            <p className="muted">Advance only when you choose. No automatic cue timing.</p>
            <NumericField label="Starting cue" min={1} max={Math.max(1, script.cues.length)} step={1} value={script.presets.manual.startCueIndex + 1}
              apply={value => update('manual', { startCueIndex: value! - 1 })} />
            <NumericField label="Count-in seconds" min={0} value={script.presets.manual.countdownMs / 1000}
              apply={value => update('manual', { countdownMs: value! * 1000 })} />
          </>}
        </div>
        {mode !== 'manual' && <TapTool key={mode} mode={mode} apply={value => update(mode,
          mode === 'bpm' ? { bpm: Math.round(value) } : { durationMs: value })} />}
      </section>
      <section className="surface"><h2>Preview display</h2>
        <label className="field">Cue layout<select aria-label="Cue layout" value={script.display.layout} onChange={event => {
          const layout = event.target.value as Script['display']['layout']
          store.mutate(state => editText(state, script.id, current => ({ display: { ...current.display, layout } })))
        }}><option value="current">Current cue</option><option value="current-next">Current + next</option><option value="previous-current-next">Previous + current + next</option></select></label>
        <label className="field">Text size<select aria-label="Preview text size" value={script.display.textSize} onChange={event => {
          const textSize = event.target.value as Script['display']['textSize']
          store.mutate(state => editText(state, script.id, current => ({ display: { ...current.display, textSize } })))
        }}><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>
        <label className="field">Alignment<select aria-label="Preview alignment" value={script.display.alignment} onChange={event => {
          const alignment = event.target.value as Script['display']['alignment']
          store.mutate(state => editText(state, script.id, current => ({ display: { ...current.display, alignment } })))
        }}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
      </section>
    </>
  )
}

function TapTool({ mode, apply }: { mode: TapMode; apply: (value: number) => boolean }) {
  const [measurement] = useState(() => new TapMeasurement(mode))
  const [snapshot, setSnapshot] = useState(measurement.getSnapshot())
  const [message, setMessage] = useState('')
  return (
    <div className="tap-tool"><h3>Tap to sync</h3>
      <p className="muted">At least four taps. Uses up to eight recent intervals.</p>
      <div className="tap-value">{snapshot.measuredValue === null ? '—' : mode === 'bpm'
        ? `${Math.round(snapshot.measuredValue)} BPM` : `${Number((snapshot.measuredValue / 1000).toFixed(3))} seconds`}</div>
      <p className="muted">{snapshot.tapCount} taps · {snapshot.stability}</p>
      {snapshot.boundary && <p className="error-copy">Outside the permitted range. Reset or adjust the value manually.</p>}
      <div className="tap-actions">
        <button className="secondary" onClick={() => {
          const result = measurement.tap(); setSnapshot(result.snapshot)
          setMessage(result.accepted ? '' : 'Tap ignored: too close or invalid timestamp.')
        }}>Tap</button>
        <button className="secondary" onClick={() => { setSnapshot(measurement.reset()); setMessage('') }}>Reset taps</button>
        <button className="primary" disabled={!snapshot.canConfirm} onClick={() => {
          const result = measurement.confirm()
          if (apply(result.mode === 'bpm' ? result.bpm : result.durationMs)) setMessage('Measured timing applied. Fine-tune the fields above if needed.')
        }}>Apply measured value</button>
      </div>
      {message && <p className="muted" role="status">{message}</p>}
    </div>
  )
}
