import { useCallback, useMemo } from 'react'
import { ListItem, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { LivePage } from './live-theme'
import { createLiveMaterial, useLiveShape } from './live-material'
import { usePageHeaderMeasurement } from './page-layout'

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
  const focusPrimary = useCallback((control: HTMLDivElement | null) => {
    control?.focus({ preventScroll: true })
  }, [])
  return (
    <LivePage ref={pageRef} showHeader={false} headerText="Timing controls" headerMetadata={title} enableSystemBarInset={false}>
      <div className="live-action-shell">
        <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Timing controls">
          <ListItem ref={focusPrimary} material={materials[0]} shapeProvider={shape} data-oculyr-primary="" title="Continue" onActivate={confirm} />
          <ListItem material={materials[1]} shapeProvider={shape} title="Tap sync" onActivate={tap} />
          <ListItem material={materials[2]} shapeProvider={shape} title="Advanced" onActivate={advanced} />
          <ListItem material={materials[3]} shapeProvider={shape} title="Done" onActivate={done} />
        </VerticalList>
      </div>
    </LivePage>
  )
}
