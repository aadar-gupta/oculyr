import { Button, ButtonRail, ListItem, Page, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { useLive } from './context'
import { findSample } from './samples'
import { MissingPage } from './MissingPage'

export function StartPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const live = useLive()
  const script = findSample(id)
  if (!script) return <MissingPage />
  const countdown = live.countdownFor(script)
  const mode = live.modeFor(script)
  return (
    <Page headerText="Ready" headerMetadata={script.title} enableSystemBarInset={false}>
      <div className="live-action-shell">
        <VerticalList insetForHeader ariaLabel="Start options">
          <ListItem
            title="Count in "
            subtitle={countdown ? mode === 'bpm' ? '4 beats' : '3 seconds' : 'Off'}
            showSwitch checked={countdown} data-oculyr-primary=""
            onCheckedChange={enabled => live.setCountdown(script, enabled)}
          />
        </VerticalList>
        <div className="live-action-dock">
          <ButtonRail>
            <Button title="Begin" onClick={() => {
              live.begin(script)
              navigate(`/scripts/${script.id}/perform`, { replace: true })
            }} />
          </ButtonRail>
        </div>
      </div>
    </Page>
  )
}
