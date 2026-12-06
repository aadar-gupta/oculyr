import { ListItem, Page, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { findSample } from './samples'
import { modesForContent } from './content-policy'

export function SetupPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const live = useLive()
  const script = findSample(id)
  if (!script) return <MissingPage />
  const modes = modesForContent(script)
  return (
    <Page headerText="Sync method" headerMetadata={script.title} enableSystemBarInset={false}>
      <VerticalList insetForHeader ariaLabel="Select sync method">
        {modes.includes('bpm') && <ListItem title="BPM " subtitle="Set tempo or measure taps" data-oculyr-primary="" onClick={() => {
          live.setMode(script.id, 'bpm')
          navigate(`/scripts/${script.id}/bpm`, { replace: Boolean(live.session) })
        }} />}
        <ListItem title="Manual " subtitle="Advance cues yourself" data-oculyr-primary={modes[0] === 'manual' ? '' : undefined} onClick={() => {
          live.begin(script, 'manual')
          navigate(`/scripts/${script.id}/perform`, { replace: Boolean(live.session) })
        }} />
        {modes.includes('time') && <ListItem title="Time " subtitle="Set duration per cue" onClick={() => {
          live.setMode(script.id, 'time')
          navigate(`/scripts/${script.id}/timing`, { replace: Boolean(live.session) })
        }} />}
      </VerticalList>
    </Page>
  )
}
