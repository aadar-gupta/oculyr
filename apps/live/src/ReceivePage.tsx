import { useEffect, useState } from 'react'
import { Container, CornerRadius, InteractableBase, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { formatSessionCode } from '@oculyr/shared-types'
import { useNavigate } from 'react-router-dom'
import { useLive } from './context'
import { useLiveMaterial, useLiveShape } from './live-material'
import { LivePage } from './live-theme'
import { regularReadout, useReadoutFit } from './use-readout-fit'
import { copySessionCode } from './copy-session-code'
import { boundedNavigation } from './live-navigation'

export function ReceivePage() {
  const live = useLive()
  const material = useLiveMaterial()
  const shape = useLiveShape(CornerRadius.LARGE)
  const navigate = useNavigate()
  const [now, setNow] = useState(Date.now)
  const { ticket, script, phase } = live.receive
  const active = live.activePath === '/receive'
  const { resumeReceive, cancelReceive, expireReceive } = live
  useEffect(() => {
    if (active) resumeReceive()
    return cancelReceive
  }, [active, resumeReceive, cancelReceive])
  useEffect(() => {
    if (active && script) navigate(`/scripts/${script.id}`, boundedNavigation())
  }, [active, script, navigate])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (!active || document.hidden) return
      const time = Date.now(); setNow(time); expireReceive()
      const deadline = ticket ? Date.parse(ticket.expiresAt) : live.receive.cooldownUntil
      if (deadline > time) timer = setTimeout(update, deadline - time)
    }
    update(); document.addEventListener('visibilitychange', update)
    return () => { if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', update) }
  }, [active, ticket, live.receive.cooldownUntil, expireReceive])
  const pending = phase === 'starting' || phase === 'waiting' || phase === 'loading'
  const unavailable = !pending && (!live.receiveAvailable || live.receive.cooldownUntil > now)
  const issue = live.receiveIssue ?? live.receive.error
  function toggleSession() {
    if (pending) live.endSession()
    else void live.startReceive()
  }

  return <LivePage headerText="Session" enableSystemBarInset={false}>
    <div className="live-action-shell receive-shell">
      <div className="receive-content live-copy">
        {ticket && phase === 'waiting' ? <>
          <TextView as="h1" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>SESSION CODE</TextView>
          <SessionCode key={ticket.id} code={formatSessionCode(ticket.code)} />
          <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
            Expires at {new Date(ticket.expiresAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
          </TextView>
        </> : <TextView as="h1" textStyle={TextStyle.BODY2_EMPHASIZED}>
          {phase === 'starting' ? 'Starting session…' : phase === 'loading' || script ? 'Loading text…' : 'Live session'}
        </TextView>}
        {issue && <div role={phase === 'idle' && !live.receiveIssue ? 'status' : 'alert'}><TextView as="p" textStyle={TextStyle.BODY2}>{issue}</TextView></div>}
        {live.receive.cooldownUntil > now && <TextView as="p" textStyle={TextStyle.META1}
          textColor={TextColor.SECONDARY} role="status">
          Try again at {new Date(live.receive.cooldownUntil).toLocaleTimeString()}
        </TextView>}
      </div>
      <div className="live-action-dock receive-dock">
        <Container material={material} shapeProvider={shape} data-oculyr-primary=""
          onActivate={toggleSession} disabled={unavailable}>
          <div className="live-copy">
            <TextView textStyle={TextStyle.BODY2_EMPHASIZED}>{pending ? 'End session' : 'Start session'}</TextView>
          </div>
        </Container>
      </div>
    </div>
  </LivePage>
}

function SessionCode({ code }: { code: string }) {
  const { viewport, readoutRef, style } = useReadoutFit(code, regularReadout)
  const [feedback, setFeedback] = useState('')
  async function copyCode() {
    setFeedback(await copySessionCode(code))
  }
  return <div className="receive-code" ref={viewport}>
    <InteractableBase as="button" type="button" className="receive-code-action" aria-label={`Copy session code ${code}`}
      onActivate={() => { void copyCode() }}>
      <TextView as="span" ref={readoutRef} textStyle={style} data-testid="session-code">
        {code}
      </TextView>
    </InteractableBase>
    <TextView as="p" aria-live="polite" aria-atomic="true" textStyle={TextStyle.META1} className="receive-copy-status">
      {feedback}
    </TextView>
  </div>
}
