import { useCallback, useMemo } from 'react'
import { createLiveMaterial, useLiveShape } from './live-material'
import { LivePage as Page } from './live-theme'
import { ListItem, TextColor, TextStyle, TextView, VerticalList } from '@wearables-ui-toolkit/mrbd'
import type { DisplayPreferences } from '@oculyr/shared-types'
import { useLive } from './context'
import { usePageHeaderMeasurement } from './page-layout'

export function SettingsPage() {
  const focusPrimary = useCallback((element: HTMLDivElement | null) => {
    element?.focus({ preventScroll: true })
  }, [])
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useMemo(() => Array.from({ length: 8 }, () => createLiveMaterial()), [])
  const shape = useLiveShape()
  const live = useLive()
  const display = live.display
  const update = (patch: Partial<DisplayPreferences>) => live.setDisplay(patch)
  const layoutName = display.layout === 'current' ? 'Single cue'
    : display.layout === 'current-next' ? 'Current + next' : 'Three cues'
  return <Page ref={pageRef} headerText="Settings" headerMetadata="Session only" enableSystemBarInset={false}>
    <div className="live-action-shell">
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Display preferences">
        <ListItem ref={focusPrimary} material={materials[0]} shapeProvider={shape} title="Layout " subtitle={layoutName}
          onActivate={() => update({ layout: display.layout === 'current' ? 'current-next' : display.layout === 'current-next' ? 'previous-current-next' : 'current' })} />
        <ListItem material={materials[1]} shapeProvider={shape} title="Text size " subtitle={display.textSize}
          onActivate={() => update({ textSize: display.textSize === 'small' ? 'medium' : display.textSize === 'medium' ? 'large' : 'small' })} />
        <ListItem material={materials[2]} shapeProvider={shape} title="Alignment " subtitle={display.alignment}
          onActivate={() => update({ alignment: display.alignment === 'left' ? 'center' : display.alignment === 'center' ? 'right' : 'left' })} />
        <ListItem material={materials[3]} shapeProvider={shape} title="Text colour " subtitle={display.textColour === 'pure-light' ? 'Pure Light' : 'Neural Mint'}
          onActivate={() => update({ textColour: display.textColour === 'pure-light' ? 'neural-mint' : 'pure-light' })} />
        <ListItem material={materials[4]} shapeProvider={shape} title="Progress" showSwitch checked={display.showProgress}
          onActivate={() => update({ showProgress: !display.showProgress })} />
        <ListItem material={materials[5]} shapeProvider={shape} title="Cue counter" showSwitch checked={display.showCueCounter}
          onActivate={() => update({ showCueCounter: !display.showCueCounter })} />
        <ListItem material={materials[6]} shapeProvider={shape} title="Timing indicator" showSwitch checked={display.showTiming}
          onActivate={() => update({ showTiming: !display.showTiming })} />
        <ListItem material={materials[7]} shapeProvider={shape} title="Playback status" showSwitch checked={live.showPlaybackStatus}
          onActivate={() => live.setShowPlaybackStatus(!live.showPlaybackStatus)} />
      </VerticalList>
      <div className="live-action-dock">
        <div className="settings-status" role="status">
          <TextView as="p" textStyle={TextStyle.META3} textColor={TextColor.SECONDARY}>{live.offlineStatus}</TextView>
        </div>
      </div>
    </div>
  </Page>
}
