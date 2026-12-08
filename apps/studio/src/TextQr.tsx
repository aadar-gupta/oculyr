import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { QrCode } from 'lucide-react'
import { cueLengthIssues, MAX_CUE_CHARACTERS } from '@oculyr/shared-types'
import { HandoffContext } from './handoff-context'
import type { OfferReceipt, OfferStore } from './offer-store'
import { Dialog } from './components'
import { useStudio } from './context'
import { SessionQr } from './SessionQr'

const labels = {
  ready: 'Ready to claim — last checked', claimed: 'Claimed — not playback status',
  cancelled: 'Offer cancelled', expired: 'Receive window expired', unknown: 'Issuance outcome unknown',
}
function TextGenerator({ scriptId, handoff }: { scriptId: string; handoff: OfferStore }) {
  const { store, workspace } = useStudio()
  const state = useSyncExternalStore(handoff.subscribe, handoff.getSnapshot)
  const [open, setOpen] = useState(false)
  const [visible, setVisible] = useState<string | null>(null)
  const [cancel, setCancel] = useState<OfferReceipt | null>(null)
  const [now, setNow] = useState(Date.now)
  const button = useRef<HTMLButtonElement>(null)
  const receipts = state.receipts.filter(receipt => receipt.scriptId === scriptId)
  const saved = store.savedScript?.(scriptId) ?? null
  const current = workspace.scripts.find(script => script.id === scriptId)
  const tooLong = current ? cueLengthIssues(current.cues).length > 0 : false
  const wait = Math.max(0, Math.ceil((state.cooldownUntil - now) / 1000))
  const disabled = state.busy !== null || wait > 0
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (document.hidden) { setVisible(null); return }
      handoff.expire()
      const time = Date.now(); setNow(time)
      if (open && (state.cooldownUntil > time || state.receipts.some(item => item.scriptId === scriptId && item.state === 'ready'))) {
        timer = setTimeout(update, 1000)
      }
    }
    function leaving() { setVisible(null) }
    update()
    document.addEventListener('visibilitychange', update); window.addEventListener('pagehide', leaving)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', update); window.removeEventListener('pagehide', leaving)
    }
  }, [handoff, open, scriptId, state.cooldownUntil, state.receipts])
  useEffect(() => () => { handoff.dismissReview(); handoff.forgetQrs() }, [handoff, scriptId])
  function generate() {
    handoff.expire()
    setCancel(null); setOpen(true)
    const pending = handoff.getSnapshot().receipts.find(receipt => receipt.scriptId === scriptId && ['ready', 'unknown'].includes(receipt.state))
    if (pending) { setVisible(pending.id); return }
    if (disabled || tooLong) return
    handoff.review(scriptId)
    void handoff.issue().then(ok => {
      if (ok) setVisible(handoff.getSnapshot().receipts.find(receipt => receipt.scriptId === scriptId)?.id ?? null)
    })
  }
  function close() { setOpen(false); setVisible(null); setCancel(null) }
  return <>
    <div className="text-qr-action">
      <button ref={button} className="primary"
        aria-describedby={tooLong ? 'text-qr-length-issue' : undefined}
        disabled={state.busy !== null || ((!saved || tooLong) && receipts.length === 0)}
        onClick={generate}><QrCode size={17} />Generate QR code</button>
      {!saved && <p className="muted">Save this text successfully before generating a QR code.</p>}
      {tooLong && <p id="text-qr-length-issue" className="error-copy">
        Split lines over {MAX_CUE_CHARACTERS} characters to generate a new QR. Existing offers keep their original snapshot.
      </p>}
    </div>
    {open && <Dialog title="Session QR code" returnFocus={button} onClose={close}>
      <div className="text-qr-content" aria-busy={state.busy !== null}>
        <p>Shares only this text's saved version and timing for one session. Display settings are handled in Live.</p>
        <p>Anyone who copies or photographs this QR can claim the text first before expiry or cancellation. Show it only to your intended reader.</p>
        <p className="muted">Closing this popup hides the QR; it does not cancel the offer. Leaving the text forgets the local QR copy. Status is not playback monitoring.</p>
        {state.error && <p role="alert" className="error-copy">{state.error}</p>}
        {wait > 0 && <p role="status">Session cooldown: {wait} seconds remaining.</p>}
        {state.busy && <p role="status">{state.busy === 'issue' ? 'Generating saved text QR…' : state.busy === 'status' ? 'Checking offer status…' : 'Cancelling undelivered offer…'}</p>}
        <ul className="handoff-receipts">{receipts.map(receipt => {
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
        {cancel && <section aria-label="Confirm offer cancellation">
          <h3>Cancel undelivered offer?</h3>
          <p>Cancel the offer for <strong>{cancel.title}</strong>? This cannot erase already delivered text or stop offline playback. The server may report that it was already claimed.</p>
          <div className="form-actions"><button className="secondary" onClick={() => setCancel(null)}>Keep offer</button>
            <button className="secondary danger" disabled={disabled} onClick={() => { void handoff.manage(cancel.id, 'cancel').then(ok => { if (ok) setCancel(null) }) }}>Confirm cancellation</button></div>
        </section>}
        {!receipts.some(receipt => ['ready', 'unknown'].includes(receipt.state)) && !state.busy && <div className="form-actions">
          <button className="primary" disabled={disabled || !saved || tooLong} onClick={generate}>Generate new QR code</button>
        </div>}
        <p className="muted">Live's session scanner/player is a separate checkpoint. Glasses web apps do not support camera access.</p>
      </div>
    </Dialog>}
  </>
}
export function TextQr({ scriptId }: { scriptId: string }) {
  const handoff = useContext(HandoffContext)
  return handoff ? <TextGenerator key={scriptId} scriptId={scriptId} handoff={handoff} /> : null
}
