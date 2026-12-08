import { useEffect, useState } from 'react'
import { ButtonGroup, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { formatSessionCode } from '@oculyr/shared-types'
import { useNavigate } from 'react-router-dom'
import { useLive } from './context'
import { LiveButton, LivePage } from './live-theme'
import { boundedNavigation } from './live-navigation'

export function ReceivePage() {
  const live = useLive()
  const navigate = useNavigate()
  const [now, setNow] = useState(Date.now)
  const { ticket, script, phase } = live.receive
  const active = live.activePath === '/'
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
  const issue = live.receiveIssue ?? live.receive.error
  return <LivePage headerText="Session" enableSystemBarInset={false}>
    <div className="live-action-shell">
      <div className="receive-content live-copy">
        {ticket && phase === 'waiting' ? <>
          <TextView as="h1" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>SESSION CODE</TextView>
          <TextView as="p" textStyle={TextStyle.BODY2_EMPHASIZED} data-testid="session-code">{formatSessionCode(ticket.code)}</TextView>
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
      <div className="live-action-dock"><ButtonGroup>
        <LiveButton title={pending ? 'End session' : 'Start session'} data-oculyr-primary=""
          disabled={!pending && (!live.receiveAvailable || live.receive.cooldownUntil > now)}
          onClick={() => { if (pending) live.endSession(); else void live.startReceive() }} />
      </ButtonGroup></div>
    </div>
  </LivePage>
}
