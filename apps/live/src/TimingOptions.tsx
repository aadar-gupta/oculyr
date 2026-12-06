import { usePageHeaderMeasurement } from './page-layout'
import { useMemo } from 'react'
import { ListItem, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { LivePage } from './live-theme'
import { createLiveMaterial, useLiveShape } from './live-material'

export function TimingOptions({ title, confirm, tap, advanced, done }: {
  title: string
  confirm: () => void
  tap: () => void
  advanced: () => void
  done: () => void
}) {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useMemo(() => Array.from({ length: 4 }, () => createLiveMaterial()), [])
  const shape = useLiveShape()
  return (
    <LivePage ref={pageRef} showHeader={false} headerText="Timing controls" headerMetadata={title} enableSystemBarInset={false}>
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Timing controls">
        <ListItem material={materials[0]} shapeProvider={shape} data-oculyr-primary="" title="Continue" onClick={confirm} />
        <ListItem material={materials[1]} shapeProvider={shape} title="Tap sync" onClick={tap} />
        <ListItem material={materials[2]} shapeProvider={shape} title="Advanced" onClick={advanced} />
        <ListItem material={materials[3]} shapeProvider={shape} title="Done" onClick={done} />
      </VerticalList>
    </LivePage>
  )
}
