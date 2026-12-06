import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { PlaybackEngine } from '@oculyr/sync'
import type { Script } from '@oculyr/shared-types'
import { Dialog } from './components'
import { useStudio } from './context'
import { editText, modeForText, nowIso } from './model'

export function Preview({ script, onClose }: { script: Script; onClose: () => void }) {
  return <PlaybackPreview key={`${script.id}:${script.textType}:${modeForText(script)}`} script={script} onClose={onClose} />
}

function PlaybackPreview({ script, onClose }: { script: Script; onClose: () => void }) {
  const [engine] = useState(() => {
    try { return new PlaybackEngine({ cues: script.cues, mode: modeForText(script), presets: script.presets }) }
    catch { return null }
  })
  return engine ? <PreviewEngine script={script} engine={engine} onClose={onClose} />
    : <Dialog title="Preview unavailable" onClose={onClose}><p>Check the saved start offset and timing settings for this text.</p></Dialog>
}

function PreviewEngine({ script, engine, onClose }: { script: Script; engine: PlaybackEngine; onClose: () => void }) {
  const { store } = useStudio()
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const read = useCallback(() => engine.getSnapshot(), [engine])
  const state = useSyncExternalStore(subscribe, read)
  const recorded = useRef(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function cancel() { if (timer !== undefined) clearTimeout(timer); timer = undefined }
    function schedule() {
      if (document.hidden || !['playing', 'countdown'].includes(engine.getSnapshot().status)) { cancel(); return }
      if (timer === undefined) timer = setTimeout(() => { timer = undefined; engine.tick(); schedule() }, 100)
    }
    function hidden() { if (document.hidden) engine.pause(); schedule() }
    function leaving() { engine.pause(); cancel() }
    const unsubscribe = engine.subscribe(schedule)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', leaving)
    schedule()
    return () => {
      unsubscribe(); cancel()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', leaving)
      engine.stop()
    }
  }, [engine])
  useEffect(() => {
    if (state.status === 'ended' && !recorded.current) {
      recorded.current = true
      store.mutate(workspace => editText(workspace, script.id, () => ({ lastPerformedAt: nowIso() })))
    }
  }, [state.status, store, script.id])
  const ended = state.status === 'ended'
  const manual = state.mode === 'manual'
  const title = ended ? 'Restart preview' : state.status === 'idle' ? 'Start preview'
    : state.status === 'paused' ? 'Resume preview' : manual ? 'Next cue' : 'Pause preview'
  return (
    <Dialog title="Playback preview" onClose={onClose} wide>
      <p className="muted">Desktop rehearsal using Oculyr Sync. Not the Meta simulator or a physical-glasses test.</p>
      <div className={`preview-stage preview-size-${script.display.textSize}`} style={{ textAlign: script.display.alignment }}>
        <div className="preview-brand"><img src="/oculyr-wordmark.webp" alt="Oculyr" width={384} height={75} /><span>Preview</span></div>
        <p className="preview-status" role="status">{state.status === 'countdown'
          ? `Count in ${state.countdownBeatsRemaining ?? Math.ceil(state.countdownRemainingMs / 1000)}`
          : ended ? 'Finished' : state.status}</p>
        {script.display.layout === 'previous-current-next' && state.previousCue && <p className="preview-previous">{state.previousCue.text || 'Pause'}</p>}
        <p className={`preview-current ${script.display.textColour === 'neural-mint' ? 'mint-cue' : ''}`}>{state.currentCue?.text || (state.currentCue ? 'Pause' : 'No cues')}</p>
        {script.display.layout !== 'current' && state.nextCue && <p className="preview-upcoming">{state.nextCue.text || 'Pause'}</p>}
        {script.display.showCueCounter && <p className="preview-counter">Cue {Math.max(0, state.cueIndex + 1)} of {state.cueCount}</p>}
        {script.display.showProgress && <progress aria-label="Preview progress" value={state.progress} max={1} />}
      </div>
      <div className="preview-controls">
        <button className="secondary" disabled={state.cueIndex <= 0} onClick={() => engine.previous()}>Previous cue</button>
        <button className="primary" disabled={!state.cueCount} onClick={() => {
          if (ended) { recorded.current = false; engine.restart() }
          else engine.select()
        }}>{state.status === 'playing' && !manual ? <Pause size={17} /> : <Play size={17} />}{title}</button>
        <button className="secondary" disabled={!state.cueCount} onClick={() => { recorded.current = false; engine.restart() }}><RotateCcw size={16} />Restart</button>
        <button className="secondary" onClick={() => engine.stop()}>Stop</button>
      </div>
    </Dialog>
  )
}
