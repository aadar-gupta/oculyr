import glassesIcon from '@wearables-ui-toolkit/icons/svg/eyeglasses__outline.svg'
import { Confirmation } from './Confirmation'
import layoutIcon from '@wearables-ui-toolkit/icons/svg/rectanglesplitstack__filled.svg'
import sizeIcon from '@wearables-ui-toolkit/icons/svg/textformat__outline.svg'
import alignmentIcon from '@wearables-ui-toolkit/icons/svg/alignleft__outline.svg'
import colourIcon from '@wearables-ui-toolkit/icons/svg/paintpalette__filled.svg'
import progressIcon from '@wearables-ui-toolkit/icons/svg/progress__outline.svg'
import counterIcon from '@wearables-ui-toolkit/icons/svg/listnumber__outline.svg'
import timingIcon from '@wearables-ui-toolkit/icons/svg/clock__filled.svg'
import statusIcon from '@wearables-ui-toolkit/icons/svg/mediaplaypause__filled.svg'
import privacyIcon from '@wearables-ui-toolkit/icons/svg/documentbadgeshield__filled.svg'
import termsIcon from '@wearables-ui-toolkit/icons/svg/document__filled.svg'
import sunIcon from './assets/visibility-sun.svg'
import moonIcon from './assets/visibility-moon.svg'
import { useNavigate } from 'react-router-dom'
import { boundedNavigation } from './live-navigation'
import { SurroundingsContext } from './surroundings-context'
import { DisplayPreview, type DisplayField } from './DisplayPreview'
import { useCallback, useContext, useState } from 'react'
import { LivePage as Page } from './live-theme'
import { ListItem, TextColor, TextStyle, TextView, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useLiveMaterials, useLiveShape } from './live-material'
import type { DisplayPreferences } from '@oculyr/shared-types'
import { useLive } from './context'
import { usePageHeaderMeasurement } from './page-layout'
export { LegalPage } from './LegalPage'

export function SettingsPage({ toggleSurroundings }: { toggleSurroundings(): void }) {
  const [confirming, setConfirming] = useState(false)
  const [field, setField] = useState<DisplayField | null>(null)
  const dark = useContext(SurroundingsContext) === 'dark'
  const focusPrimary = useCallback((element: HTMLDivElement | null) => {
    element?.focus({ preventScroll: true })
  }, [])
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const navigate = useNavigate()
  const materials = useLiveMaterials(13)
  const shape = useLiveShape()
  const live = useLive()
  const canDisconnect = live.library?.phase === 'connected' || live.library?.phase === 'error'
  const display = live.display
  const update = (patch: Partial<DisplayPreferences>) => live.setDisplay(patch)
  const layoutName = display.layout === 'current' ? 'Single cue'
    : display.layout === 'current-next' ? 'Current + next' : 'Three cues'
  return <Page ref={pageRef} headerText="Settings" enableSystemBarInset={false}>
    <div className="live-action-shell">
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Display preferences">
        <ListItem className="glass-row" ref={focusPrimary} material={materials[0]} shapeProvider={shape}
          title="Surroundings " subtitle={dark ? 'Dark' : 'Light'} icon={dark ? moonIcon : sunIcon}
          aria-description={dark ? 'Select for brighter text in light surroundings.' : 'Select for softer text in dark surroundings.'}
          onActivate={toggleSurroundings} />
        <ListItem className="glass-row" material={materials[1]} shapeProvider={shape} icon={layoutIcon} title="Layout " subtitle={layoutName}
          onActivate={() => setField('layout')} />
        <ListItem className="glass-row" material={materials[2]} shapeProvider={shape} icon={sizeIcon} title="Text size " subtitle={display.textSize}
          onActivate={() => setField('textSize')} />
        <ListItem className="glass-row" material={materials[3]} shapeProvider={shape} icon={alignmentIcon} title="Alignment " subtitle={display.alignment}
          onActivate={() => setField('alignment')} />
        <ListItem className="glass-row" material={materials[4]} shapeProvider={shape} icon={colourIcon} title="Text colour " subtitle={display.textColour === 'pure-light' ? 'Pure Light' : 'Neural Mint'}
          onActivate={() => setField('textColour')} />
        <ListItem className="glass-row" material={materials[5]} shapeProvider={shape} icon={progressIcon} title="Progress" showSwitch checked={display.showProgress}
          onActivate={() => update({ showProgress: !display.showProgress })} />
        <ListItem className="glass-row" material={materials[6]} shapeProvider={shape} icon={counterIcon} title="Cue counter" showSwitch checked={display.showCueCounter}
          onActivate={() => update({ showCueCounter: !display.showCueCounter })} />
        <ListItem className="glass-row" material={materials[7]} shapeProvider={shape} icon={timingIcon} title="Timing indicator" showSwitch checked={display.showTiming}
          onActivate={() => update({ showTiming: !display.showTiming })} />
        <ListItem className="glass-row" material={materials[8]} shapeProvider={shape} icon={statusIcon} title="Playback status" showSwitch checked={live.showPlaybackStatus}
          onActivate={() => live.setShowPlaybackStatus(!live.showPlaybackStatus)} />
        <ListItem className="glass-row" material={materials[11]} shapeProvider={shape} icon={timingIcon} title="Beat indicator" showSwitch checked={live.showBeats}
          onActivate={() => live.setShowBeats(!live.showBeats)} />
        {canDisconnect && <ListItem className="glass-row" material={materials[12]} shapeProvider={shape}
          icon={glassesIcon} title="Disconnect glasses" onActivate={() => setConfirming(true)} />}
        <ListItem className="glass-row" material={materials[9]} shapeProvider={shape} icon={privacyIcon} title="Privacy Policy"
          onActivate={() => navigate('/privacy', boundedNavigation())} />
        <ListItem className="glass-row" material={materials[10]} shapeProvider={shape} icon={termsIcon} title="Terms of Service"
          onActivate={() => navigate('/terms', boundedNavigation())} />
      </VerticalList>
      <div className="live-action-dock">
        <div className="settings-status" role="status">
          <TextView as="p" textStyle={TextStyle.META3} textColor={TextColor.SECONDARY}>{live.offlineStatus}</TextView>
        </div>
      </div>
      {canDisconnect && confirming && <Confirmation title="Disconnect glasses?"
        description="This ends library playback and removes the remembered connection. You’ll need a new code to reconnect."
        cancel={() => setConfirming(false)} confirm={live.disconnectGlasses} />}
      {field && <DisplayPreview field={field} close={() => setField(null)} />}
    </div>
  </Page>
}
