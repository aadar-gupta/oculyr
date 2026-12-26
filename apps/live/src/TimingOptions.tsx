import playIcon from '@wearables-ui-toolkit/icons/svg/circleplay__filled.svg'
import tapIcon from '@wearables-ui-toolkit/icons/svg/handindexpoint__filled.svg'
import advancedIcon from '@wearables-ui-toolkit/icons/svg/sliders2horizontal__filled.svg'
import doneIcon from '@wearables-ui-toolkit/icons/svg/circlecheck__filled.svg'
import { useCallback } from 'react'
import { ListItem, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { LivePage } from './live-theme'
import { useLiveMaterials, useLiveShape } from './live-material'
import { usePageHeaderMeasurement } from './page-layout'

export function TimingFields({ values, choose }: {
  values: readonly [string, string][]; choose(index: number): void
}) {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useLiveMaterials(values.length)
  const shape = useLiveShape()
  const focusFirst = useCallback((node: HTMLDivElement | null) => node?.focus({ preventScroll: true }), [])
  return <LivePage ref={pageRef} headerText="Timing options" enableSystemBarInset={false}>
    <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Timing fields">
      {values.map(([label, value], index) => <ListItem key={label} className="glass-row"
        ref={index === 0 ? focusFirst : undefined} data-oculyr-primary={index === 0 ? '' : undefined}
        title={label + ' '} subtitle={value} material={materials[index]} shapeProvider={shape}
        onActivate={() => choose(index)} />)}
    </VerticalList>
  </LivePage>
}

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
          <ListItem className="glass-row" ref={focusPrimary} material={materials[0]} shapeProvider={shape} data-oculyr-primary="" icon={playIcon} title="Continue" onActivate={confirm} />
          <ListItem className="glass-row" material={materials[1]} shapeProvider={shape} icon={tapIcon} title="Tap sync" onActivate={tap} />
          <ListItem className="glass-row" material={materials[2]} shapeProvider={shape} icon={advancedIcon} title="Advanced" onActivate={advanced} />
          <ListItem className="glass-row" material={materials[3]} shapeProvider={shape} icon={doneIcon} title="Done" onActivate={done} />
        </VerticalList>
      </div>
    </LivePage>
  )
}
