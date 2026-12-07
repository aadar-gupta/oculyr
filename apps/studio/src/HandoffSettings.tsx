import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Script } from '@oculyr/shared-types'
import { HandoffContext } from './handoff-context'
import type { OfferReceipt, OfferStore } from './offer-store'
import { Dialog } from './components'
import { useStudio } from './context'
import { SessionQr } from './SessionQr'

function SavedSummary({ script }: { script: Script }) {
  return <div className="handoff-summary">
    <p><strong>{script.title}</strong> · {script.textType === 'song' ? 'Song' : 'Speech'} · {script.cues.length} cues · Saved version {script.version}</p>
    <p>Selected timing: {script.defaultMode === 'bpm' ? `${script.presets.bpm.bpm} BPM, ${script.presets.bpm.beatsPerCue} beats per cue`
      : script.defaultMode === 'time' ? `${script.presets.time.durationMs / 1000} seconds per cue` : 'Manual'}</p>
    <p>Display: {script.display.layout} · {script.display.textSize} · {script.display.alignment} · {script.display.textColour}</p>
    <details><summary>All saved settings and text</summary>
      <p>BPM: {script.presets.bpm.bpm}; beats/cue: {script.presets.bpm.beatsPerCue}; count-in: {script.presets.bpm.countdownBeats} beats; offset: {script.presets.bpm.startOffsetMs / 1000}s.</p>
      <p>Time: {script.presets.time.durationMs / 1000}s/cue; count-in: {script.presets.time.countdownMs / 1000}s; offset: {script.presets.time.startOffsetMs / 1000}s.</p>
      <p>Manual: starts at cue {script.presets.manual.startCueIndex + 1}; count-in: {script.presets.manual.countdownMs / 1000}s.</p>
      <p>Progress: {script.display.showProgress ? 'on' : 'off'}; cue counter: {script.display.showCueCounter ? 'on' : 'off'}; timing indicator: {script.display.showTiming ? 'on' : 'off'}.</p>
      <p>All cues, blank pauses and per-cue timing overrides are included.</p>
      <pre className="session-text">{script.cues.map(cue => cue.text).join('\n')}</pre>
    </details>
  </div>
}
const labels = {
  ready: 'Ready to claim — last checked', claimed: 'Claimed — not playback status',
  cancelled: 'Offer cancelled', expired: 'Receive window expired', unknown: 'Issuance outcome unknown',
}
function SessionGenerator({ handoff }: { handoff: OfferStore }) {
  const { workspace, store } = useStudio()
  const state = useSyncExternalStore(handoff.subscribe, handoff.getSnapshot)
  const location = useLocation()
  const [selected, setSelected] = useState(() => {
    const id: unknown = (location.state as { sendScriptId?: unknown } | null)?.sendScriptId
    return typeof id === 'string' && workspace.scripts.some(script => script.id === id) ? id : ''
  })
  const [visible, setVisible] = useState<string | null>(null)
  const [cancel, setCancel] = useState<OfferReceipt | null>(null)
  const [now, setNow] = useState(Date.now)
  const reviewButton = useRef<HTMLButtonElement>(null)
  const section = useRef<HTMLElement>(null)
  const saved = store.savedScript?.(selected) ?? null
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (document.hidden) { setVisible(null); return }
      handoff.expire()
      const time = Date.now(); setNow(time)
      if (state.cooldownUntil > time || state.receipts.some(item => item.state === 'ready')) timer = setTimeout(update, 1000)
    }
    function leaving() { setVisible(null) }
    update()
    document.addEventListener('visibilitychange', update); window.addEventListener('pagehide', leaving)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', update); window.removeEventListener('pagehide', leaving)
    }
  }, [handoff, state.cooldownUntil, state.receipts])
  useEffect(() => () => { handoff.dismissReview(); handoff.forgetQrs() }, [handoff])
  const wait = Math.max(0, Math.ceil((state.cooldownUntil - now) / 1000))
  const disabled = state.busy !== null || wait > 0
  const feedback = <>
    {state.error && <p role="alert" className="error-copy">{state.error}</p>}
    {wait > 0 && <p role="status">Session cooldown: {wait} seconds remaining.</p>}
  </>
  return <section ref={section} tabIndex={-1} className="surface handoff-settings" aria-label="Send to Live" aria-busy={state.busy !== null}>
    <h2>Generate session QR</h2>
    <p className="muted">Share one saved text and its settings for one session, without library access. Later Studio edits and Live timing changes stay separate.</p>
    <p>Anyone who copies or photographs this QR can claim the text first before expiry or cancellation. Show it only to your intended reader.</p>
    <p className="muted">Live scanning is delivered in the next checkpoint. Camera access is unsupported inside glasses web apps; the scanner targets supporting phone/desktop browsers.</p>
    {!workspace.scripts.length && <p>Create a cloud text in your <Link to="/library">text library</Link> first.</p>}
    <form onSubmit={event => { event.preventDefault(); handoff.review(selected) }}>
      <label className="field">Text for this session<select value={selected} onChange={event => { setSelected(event.target.value); handoff.dismissReview() }}>
        <option value="">Choose a saved text</option>
        {workspace.scripts.map(script => <option key={script.id} value={script.id}>{script.title}{store.savedScript?.(script.id) ? '' : ' (save required)'}</option>)}
      </select></label>
      {selected && !saved && <p role="status">This text has unsaved, loading or conflicting changes. Save successfully before reviewing a session.</p>}
      {saved && <p className="muted">{saved.title} · Saved version {saved.version} · {saved.cues.length} cues</p>}
      <div className="form-actions">
        {selected && !saved && <button className="secondary" type="button" disabled={disabled} onClick={() => void store.flush()}>Save text changes</button>}
        <button ref={reviewButton} className="primary" disabled={disabled || !saved}>Review session QR</button>
      </div>
    </form>
    {feedback}
    {state.busy && <p role="status">{state.busy === 'issue' ? 'Generating one saved snapshot…' : state.busy === 'status' ? 'Checking offer status…' : 'Cancelling undelivered offer…'}</p>}
    {!!state.receipts.length && <h3 className="handoff-heading">Offers in this sign-in</h3>}
    <p className="muted">Hide only conceals the QR; it does not cancel it. Leaving this screen or reloading forgets local QR copies. Status and cancellation are explicit, not live playback monitoring.</p>
    <ul className="handoff-receipts">{state.receipts.map(receipt => {
      const canShow = receipt.state === 'ready' && handoff.qrPayload(receipt.id) !== null
      return <li key={receipt.id} aria-label={`${receipt.title}, version ${receipt.version}`}>
        <h3>{receipt.title}</h3><p>{labels[receipt.state]}</p>
        <p>Saved version {receipt.version}{receipt.expiresAt && <> · Expires <time dateTime={receipt.expiresAt}>{new Date(receipt.expiresAt).toLocaleString()}</time></>}.</p>
        {visible === receipt.id && canShow && <SessionQr store={handoff} id={receipt.id} />}
        {receipt.state === 'ready' && !canShow && <p>Local QR copy forgotten. It cannot be recovered; cancel this offer before generating a new QR.</p>}
        {receipt.state === 'claimed' && <p>Already delivered text cannot be recalled or stopped from Studio. End session in Live clears its local session.</p>}
        {['ready', 'unknown'].includes(receipt.state) && <div className="form-actions">
          {canShow && <button className="secondary" onClick={() => setVisible(visible === receipt.id ? null : receipt.id)}>{visible === receipt.id ? 'Hide QR' : 'Show QR'}</button>}
          <button className="secondary" disabled={disabled} onClick={() => { void handoff.manage(receipt.id, 'status') }}>Check status</button>
          <button className="secondary danger" disabled={disabled} onClick={() => setCancel(receipt)}>Cancel offer</button>
        </div>}
      </li>
    })}</ul>
    {state.review && <Dialog title="Generate QR for this saved text?" returnFocus={reviewButton} onClose={() => handoff.dismissReview()}>
      <p>Review the exact saved version. The generated QR authorizes one complete immutable snapshot for ten minutes, not an ongoing account connection.</p>
      <SavedSummary script={state.review} />
      <p>Anyone who copies or photographs the QR can claim first. Cancellation cannot recall a delivered text.</p>
      <div className="form-actions"><button className="secondary" onClick={() => handoff.dismissReview()}>Back</button>
        <button className="primary" disabled={disabled} onClick={() => { void handoff.issue().then(ok => {
          if (ok) setVisible(handoff.getSnapshot().receipts[0]?.id ?? null)
        }) }}>Generate session QR</button></div>
    </Dialog>}
    {cancel && <Dialog title="Cancel undelivered offer?" returnFocus={section} onClose={() => setCancel(null)}>
      <p>Cancel the offer for <strong>{cancel.title}</strong>? This cannot erase already delivered text or stop offline playback. The server may report that it was already claimed.</p>
      {state.error && <p role="alert" className="error-copy">{state.error}</p>}
      <div className="form-actions"><button className="secondary" onClick={() => setCancel(null)}>Keep offer</button>
        <button className="secondary danger" disabled={disabled} onClick={() => { void handoff.manage(cancel.id, 'cancel').then(ok => { if (ok) setCancel(null) }) }}>Confirm cancellation</button></div>
    </Dialog>}
  </section>
}
export function HandoffSettings() {
  const handoff = useContext(HandoffContext)
  return handoff ? <SessionGenerator handoff={handoff} /> : <section className="surface">
    <h2>Generate session QR</h2><p className="muted">Sending requires a verified cloud account and a saved cloud text. Local writing is not uploaded or shared automatically.</p>
  </section>
}
