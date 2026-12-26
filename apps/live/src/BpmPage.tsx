import { ScreenHeading } from './ScreenHeading'
import { navigationDepth } from './live-navigation'
import tempoIcon from './assets/sync-waveform.svg'
import tapIcon from '@wearables-ui-toolkit/icons/svg/handindexpoint__filled.svg'
import { usePageHeaderMeasurement } from './page-layout'
import { useCallback } from 'react'
import { LivePage as Page } from './live-theme'
import { ListItem, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useLiveMaterials, useLiveShape } from './live-material'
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
  const materials = useLiveMaterials(2)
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
      <div className="bpm-setup">
        <ScreenHeading title="BPM Setup" back={() => navigationDepth() ? navigate(-1) : navigate(`/scripts/${script.id}`, { replace: true })} />
        <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Choose BPM setup">
          <ListItem className="glass-row" ref={focusPrimary} material={materials[0]} shapeProvider={shape} icon={tempoIcon} title="Set BPM" data-oculyr-primary="" onActivate={() =>
            navigate(`/scripts/${script.id}/timing`, { ...boundedNavigation(Boolean(live.session)), state: location.state })} />
          <ListItem className="glass-row" material={materials[1]} shapeProvider={shape} icon={tapIcon} title="Tap sync " onActivate={() =>
            navigate(`/scripts/${script.id}/timing?input=tap`, { ...boundedNavigation(Boolean(live.session)), state: location.state })} />
        </VerticalList>
      </div>
    </Page>
  )
}
