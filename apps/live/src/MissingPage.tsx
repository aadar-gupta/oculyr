import { LiveButton, LivePage as Page } from './live-theme'
import { ButtonGroup, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { useLive } from './context'

export function MissingPage() {
  const live = useLive()
  return (
    <Page showHeader={false} headerText="Unavailable" enableSystemBarInset={false}>
      <div className="live-action-shell">
        <div className="live-copy compact-message">
          <TextView as="p" textStyle={TextStyle.BODY2}>No active text. Start a fresh session.</TextView>
        </div>
        <div className="live-action-dock"><ButtonGroup>
          <LiveButton title="New session" data-oculyr-primary="" onActivate={live.endSession} />
        </ButtonGroup></div>
      </div>
    </Page>
  )
}
