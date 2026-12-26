import playIcon from '@wearables-ui-toolkit/icons/svg/circleplay__filled.svg'
import tapIcon from '@wearables-ui-toolkit/icons/svg/handindexpoint__filled.svg'
import advancedIcon from '@wearables-ui-toolkit/icons/svg/sliders2horizontal__filled.svg'
import doneIcon from '@wearables-ui-toolkit/icons/svg/circlecheck__filled.svg'
import { useCallback } from 'react'
import { ListItem, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { LivePage } from './live-theme'
import { useLiveMaterials, useLiveShape } from './live-material'
import { usePageHeaderMeasurement } from './page-layout'

export function TimingOptions({ title, confirm, tap, advanced, done }: {
  title: string
  confirm: () => void
  tap: () => void
  advanced: () => void
  done: () => void
}) {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useLiveMaterials(4)
  const shape = useLiveShape()
  const focusPrimary = useCallback((control: HTMLDivElement | null) => {
    control?.focus({ preventScroll: true })
  }, [])
  return (
    <LivePage ref={pageRef} showHeader={false} headerText="Timing controls" headerMetadata={title} enableSystemBarInset={false}>
      <div className="live-action-shell">
        <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Timing controls">
          <ListItem ref={focusPrimary} material={materials[0]} shapeProvider={shape} data-oculyr-primary="" icon={playIcon} title="Continue" onActivate={confirm} />
          <ListItem material={materials[1]} shapeProvider={shape} icon={tapIcon} title="Tap sync" onActivate={tap} />
          <ListItem material={materials[2]} shapeProvider={shape} icon={advancedIcon} title="Advanced" onActivate={advanced} />
          <ListItem material={materials[3]} shapeProvider={shape} icon={doneIcon} title="Done" onActivate={done} />
        </VerticalList>
      </div>
    </LivePage>
  )
}
