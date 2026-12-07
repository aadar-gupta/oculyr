import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Script } from '@oculyr/shared-types'
import { HandoffContext } from './handoff-context'
import type { HandoffStore, SendReceipt } from './handoff-store'
import { Dialog } from './components'
import { useStudio } from './context'
import { cameraScanSupported, QrScanner } from './qr-scanner'
import type { CameraState } from './qr-scanner'

function DateLabel({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString()}</time>
}
function SavedSummary({ script }: { script: Script }) {
  return <div className="handoff-summary">
    <p><strong>{script.title}</strong> · {script.textType === 'song' ? 'Song' : 'Speech'} · {script.cues.length} cues · Saved version {script.version}</p>
    <p>Selected timing: {script.defaultMode === 'bpm' ? `${script.presets.bpm.bpm} BPM, ${script.presets.bpm.beatsPerCue} beats per cue`
      : script.defaultMode === 'time' ? `${script.presets.time.durationMs / 1000} seconds per cue` : 'Manual'}</p>
    <p>Display: {script.display.layout} · {script.display.textSize} · {script.display.alignment} · {script.display.textColour}</p>
    <details><summary>All saved settings</summary>
      <p>BPM: {script.presets.bpm.bpm}; beats/cue: {script.presets.bpm.beatsPerCue}; count-in: {script.presets.bpm.countdownBeats} beats; offset: {script.presets.bpm.startOffsetMs / 1000}s.</p>
      <p>Time: {script.presets.time.durationMs / 1000}s/cue; count-in: {script.presets.time.countdownMs / 1000}s; offset: {script.presets.time.startOffsetMs / 1000}s.</p>
      <p>Manual: starts at cue {script.presets.manual.startCueIndex + 1}; count-in: {script.presets.manual.countdownMs / 1000}s.</p>
      <p>Progress: {script.display.showProgress ? 'on' : 'off'}; cue counter: {script.display.showCueCounter ? 'on' : 'off'}; timing indicator: {script.display.showTiming ? 'on' : 'off'}.</p>
      <p>All cues, blank pauses and per-cue timing overrides are included.</p>
    </details>
  </div>
}
const receiptLabels = {
  sending: 'Sending — not yet confirmed', offered: 'Offered to Live — last acknowledged',
  unknown: 'Outcome unknown — check Live or cancel', cancelled: 'Pending transfer cancelled',
  unavailable: 'Transfer no longer available for cancellation',
}

function SessionSender({ handoff }: { handoff: HandoffStore }) {
  const { workspace, store } = useStudio()
  const state = useSyncExternalStore(handoff.subscribe, handoff.getSnapshot)
  const location = useLocation()
  const [selected, setSelected] = useState(() => {
    const value: unknown = (location.state as { sendScriptId?: unknown } | null)?.sendScriptId
    return typeof value === 'string' && workspace.scripts.some(script => script.id === value) ? value : ''
  })
  const [input, setInput] = useState('')
  const [now, setNow] = useState(Date.now)
  const [cancel, setCancel] = useState<SendReceipt | null>(null)
  const [camera, setCamera] = useState<CameraState>('stopped')
  const [cameraIssue, setCameraIssue] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const scanner = useRef<QrScanner | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const reviewButton = useRef<HTMLButtonElement>(null)
  const saved = store.savedScript?.(selected) ?? null
  useEffect(() => {
    const instance = new QrScanner(video.current!, value => {
      setInput(value); handoff.dismissReview(); setCameraIssue('Session QR read. Review the saved text before sending.')
      inputRef.current?.focus()
    }, setCameraIssue, setCamera)
    scanner.current = instance
    function hidden() { if (document.hidden || location.pathname !== '/settings') instance.stop() }
    function leaving() { instance.stop() }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', leaving)
    return () => {
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', leaving)
      instance.dispose(); scanner.current = null; handoff.dismissReview()
    }
  }, [handoff, location.pathname])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (document.hidden) return
      const time = Date.now()
      setNow(time)
      if (state.cooldownUntil > time || (state.review && Date.parse(state.review.candidate.expiresAt) > time)
        || state.receipts.some(receipt => Date.parse(receipt.expiresAt) > time)) timer = setTimeout(update, 1000)
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => { if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', update) }
  }, [state.cooldownUntil, state.review, state.receipts])
  const wait = Math.max(0, Math.ceil((state.cooldownUntil - now) / 1000))
  const disabled = state.busy !== null || wait > 0
  const feedback = <>
    {state.error && <p role="alert" className="error-copy">{state.error}</p>}
    {wait > 0 && <p role="status">Session cooldown: {wait} seconds remaining.</p>}
  </>
  return <section className="surface handoff-settings" aria-label="Send to Live" aria-busy={state.busy !== null}>
    <h2>Send to Live</h2>
    <p className="muted">Send one saved text and its settings for one session. Live receives no library access. Only use a session code or QR from your own intended Live session.</p>
    {!workspace.scripts.length && <p>Create a cloud text in your <Link to="/library">text library</Link> first.</p>}
    <form onSubmit={event => { event.preventDefault(); scanner.current?.stop(); void handoff.lookup(selected, input) }}>
      <label className="field">Text for this session<select value={selected} onChange={event => { setSelected(event.target.value); handoff.dismissReview() }}>
        <option value="">Choose a saved text</option>
        {workspace.scripts.map(script => <option key={script.id} value={script.id}>{script.title}{store.savedScript?.(script.id) ? '' : ' (save required)'}</option>)}
      </select></label>
      {selected && !saved && <p role="status">This text has unsaved, loading or conflicting changes. Save successfully before reviewing a session.</p>}
      {saved && <p className="muted">{saved.title} · Saved version {saved.version} · {saved.cues.length} cues</p>}
      <label className="field">Live session code or QR payload
        <input ref={inputRef} required maxLength={128} autoComplete="off" spellCheck={false} value={input}
          placeholder="ABCD-EF23" onChange={event => { setInput(event.target.value); handoff.dismissReview() }} />
      </label>
      <video ref={video} className="handoff-camera" muted playsInline aria-label="Session QR camera preview" hidden={camera === 'stopped'} />
      {camera !== 'stopped' && <p role="status">{camera === 'requesting' ? 'Requesting camera permission…' : 'Scanning locally. Camera frames are not uploaded.'}</p>}
      {cameraIssue && <p role="status">{cameraIssue}</p>}
      {!cameraScanSupported() && <p className="muted">Camera QR scanning is unavailable in this browser. Enter the session code or paste its QR payload.</p>}
      <div className="form-actions">
        {cameraScanSupported() && <button className="secondary" type="button" disabled={disabled} onClick={() => {
          if (scanner.current?.active) scanner.current.stop()
          else { setCameraIssue(''); void scanner.current?.start() }
        }}>{camera === 'stopped' ? 'Scan session QR' : 'Stop camera'}</button>}
        {selected && !saved && <button className="secondary" type="button" disabled={disabled} onClick={() => void store.flush()}>Save text changes</button>}
        <button ref={reviewButton} className="primary" disabled={disabled || !saved || !input.trim()}>Review session</button>
      </div>
    </form>
    {!state.review && !cancel && feedback}
    {state.message && <p role="status">{state.message}</p>}
    {state.busy && <p role="status">{state.busy === 'lookup' ? 'Reviewing session…' : state.busy === 'send' ? 'Sending reviewed saved version…' : 'Cancelling pending transfer…'}</p>}
    {!!state.receipts.length && <h3 className="handoff-heading">Transfers in this sign-in</h3>}
    <ul className="handoff-receipts">{state.receipts.map(receipt => <li key={receipt.id} aria-label={`${receipt.title}, version ${receipt.version}`}>
      <h3>{receipt.title}</h3>
      <p>{receiptLabels[receipt.state]}</p>
      <p className="muted">Saved version {receipt.version} · Receive window ends <DateLabel value={receipt.expiresAt} />.</p>
      <p className="muted">Receipt status is not live playback status. Live may already have received the text.</p>
      {now >= Date.parse(receipt.expiresAt) && <p>Receive window expired. Already delivered text cannot be recalled.</p>}
      {['offered', 'unknown'].includes(receipt.state) && <div className="form-actions">
        <button className="secondary danger" disabled={disabled || now >= Date.parse(receipt.expiresAt)} onClick={() => setCancel(receipt)}>Cancel pending transfer</button>
      </div>}
    </li>)}</ul>
    {state.review && <Dialog title="Send this saved text?" returnFocus={inputRef} onClose={() => handoff.dismissReview()}>
      <p>Only this saved snapshot will be offered to the Live session. Later Studio edits and Live timing adjustments stay separate.</p>
      <SavedSummary script={state.review.script} />
      <p>Code expires <DateLabel value={state.review.candidate.expiresAt} />.</p>
      {now >= Date.parse(state.review.candidate.expiresAt) && <p role="alert" className="error-copy">This session code expired. Start a fresh session in Live.</p>}
      {feedback}
      <div className="form-actions"><button className="secondary" onClick={() => handoff.dismissReview()}>Cancel</button>
        <button className="primary" disabled={disabled || now >= Date.parse(state.review.candidate.expiresAt)}
          onClick={() => { void handoff.send().then(ok => { if (ok) setInput('') }) }}>Send saved text</button></div>
    </Dialog>}
    {cancel && <Dialog title="Cancel pending transfer?" returnFocus={inputRef} onClose={() => setCancel(null)}>
      <p>Cancel the undelivered snapshot of <strong>{cancel.title}</strong>? This cannot erase a text already received by Live or stop offline playback. Use End session in Live for local cleanup.</p>
      {feedback}
      <div className="form-actions"><button className="secondary" onClick={() => setCancel(null)}>Keep transfer</button>
        <button className="secondary danger" disabled={disabled} onClick={() => {
          void handoff.cancel(cancel.id).then(ok => { if (ok) setCancel(null) })
        }}>Confirm cancellation</button></div>
    </Dialog>}
  </section>
}

export function HandoffSettings() {
  const handoff = useContext(HandoffContext)
  return handoff ? <SessionSender handoff={handoff} /> : <section className="surface">
    <h2>Send to Live</h2><p className="muted">Sending requires a verified cloud account and a saved cloud text. Local writing is not uploaded or shared automatically.</p>
  </section>
}
