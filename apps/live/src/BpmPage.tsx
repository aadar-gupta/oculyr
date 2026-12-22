import { usePageHeaderMeasurement } from './page-layout'
import { useCallback, useMemo } from 'react'
import { createLiveMaterial, useLiveShape } from './live-material'
import { LivePage as Page } from './live-theme'
import { ListItem } from '@wearables-ui-toolkit/mrbd'
import { VerticalList } from '@wearables-ui-toolkit/mrbd'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLive } from './context'
import { boundedNavigation } from './live-navigation'
import { MissingPage } from './MissingPage'
import { supportsBpm } from './content-policy'

export function BpmPage() {
  const focusPrimary = useCallback((element: HTMLDivElement | null) => {
    element?.focus({ preventScroll: true })
  }, [])
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useMemo(() => Array.from({ length: 2 }, () => createLiveMaterial()), [])
  const shape = useLiveShape()
  const { id } = useParams()
  const live = useLive()
  const script = live.scriptFor(id)
  const navigate = useNavigate()
  const location = useLocation()
  if (!script) return <MissingPage />
  if (!supportsBpm(script)) return <Navigate to={`/scripts/${script.id}`} replace />
  return (
    <Page ref={pageRef} showHeader={false} headerText="BPM setup" headerMetadata={script.title} enableSystemBarInset={false}>
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Choose BPM setup">
        <ListItem ref={focusPrimary} material={materials[0]} shapeProvider={shape} title="Set BPM" data-oculyr-primary="" onActivate={() =>
          navigate(`/scripts/${script.id}/timing`, { ...boundedNavigation(Boolean(live.session)), state: location.state })} />
        <ListItem material={materials[1]} shapeProvider={shape} title="Tap sync " onActivate={() =>
          navigate(`/scripts/${script.id}/timing?input=tap`, { ...boundedNavigation(Boolean(live.session)), state: location.state })} />
      </VerticalList>
    </Page>
  )
}
