import { ListItem, Page, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLive } from './context'
import { findSample } from './samples'
import { MissingPage } from './MissingPage'
import { supportsBpm } from './content-policy'

export function BpmPage() {
  const { id } = useParams()
  const script = findSample(id)
  const live = useLive()
  const navigate = useNavigate()
  if (!script) return <MissingPage />
  if (!supportsBpm(script)) return <Navigate to={`/scripts/${script.id}`} replace />
  return (
    <Page headerText="BPM setup" headerMetadata={script.title} enableSystemBarInset={false}>
      <VerticalList insetForHeader ariaLabel="Choose BPM setup">
        <ListItem title="Set BPM" data-oculyr-primary="" onClick={() =>
          navigate(`/scripts/${script.id}/timing`, { replace: Boolean(live.session) })} />
        <ListItem title="Tap sync " subtitle="Average BPM from your taps" onClick={() =>
          navigate(`/scripts/${script.id}/timing?input=tap`, { replace: Boolean(live.session) })} />
      </VerticalList>
    </Page>
  )
}
