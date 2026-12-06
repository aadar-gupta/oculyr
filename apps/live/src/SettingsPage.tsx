import { ListItem, Page, TextColor, TextStyle, TextView, VerticalList } from '@wearables-ui-toolkit/mrbd'
import type { DisplayPreferences } from '@oculyr/shared-types'
import { useLive } from './context'

export function SettingsPage() {
  const live = useLive()
  const display = live.display
  const update = (patch: Partial<DisplayPreferences>) => live.setDisplay(patch)
  const layoutName = display.layout === 'current' ? 'Single cue'
    : display.layout === 'current-next' ? 'Current + next' : 'Three cues'
  return (
    <Page headerText="Settings" headerMetadata="Session only" enableSystemBarInset={false}>
      <div className="live-action-shell">
      <VerticalList insetForHeader ariaLabel="Display preferences">
        <ListItem title="Layout " subtitle={layoutName} data-oculyr-primary=""
          onClick={() => update({ layout: display.layout === 'current' ? 'current-next' : display.layout === 'current-next' ? 'previous-current-next' : 'current' })} />
        <ListItem title="Text size " subtitle={display.textSize}
          onClick={() => update({ textSize: display.textSize === 'small' ? 'medium' : display.textSize === 'medium' ? 'large' : 'small' })} />
        <ListItem title="Alignment " subtitle={display.alignment}
          onClick={() => update({ alignment: display.alignment === 'left' ? 'center' : display.alignment === 'center' ? 'right' : 'left' })} />
        <ListItem title="Text colour " subtitle={display.textColour === 'pure-light' ? 'Pure Light' : 'Neural Mint'}
          onClick={() => update({ textColour: display.textColour === 'pure-light' ? 'neural-mint' : 'pure-light' })} />
        <ListItem title="Progress" showSwitch checked={display.showProgress}
          onCheckedChange={checked => update({ showProgress: checked })} />
        <ListItem title="Cue counter" showSwitch checked={display.showCueCounter}
          onCheckedChange={checked => update({ showCueCounter: checked })} />
        <ListItem title="Timing indicator" showSwitch checked={display.showTiming}
          onCheckedChange={checked => update({ showTiming: checked })} />
      </VerticalList>
        <div className="live-copy" role="status">
          <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>{live.offlineStatus}</TextView>
          {live.presetIssue && <TextView as="p" textStyle={TextStyle.META2}>{live.presetIssue}</TextView>}
        </div>
      </div>
    </Page>
  )
}
