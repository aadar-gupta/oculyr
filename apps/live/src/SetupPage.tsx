import { Button, ButtonRail, ListItem, Page, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { findSample } from './samples'

export function SetupPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const live = useLive()
  const script = findSample(id)
  if (!script) return <MissingPage />
  const mode = live.modeFor(script)
  const presets = live.presetsFor(script)
  return (
    <Page headerText={script.title} headerMetadata="Local sample" enableSystemBarInset={false}>
      <div className="live-action-shell">
        <VerticalList insetForHeader ariaLabel="Playback mode">
          <div role="radiogroup" aria-label="Playback mode">
            <ListItem
              title="BPM " subtitle={`${presets.bpm.bpm} BPM · ${presets.bpm.beatsPerCue} beats per cue`}
              data-oculyr-primary=""
              showRadioButton checked={mode === 'bpm'}
              onCheckedChange={checked => { if (checked) live.setMode(script.id, 'bpm') }}
            />
            <ListItem
              title="Time " subtitle={`${presets.time.durationMs / 1000} seconds per cue`}
              showRadioButton checked={mode === 'time'}
              onCheckedChange={checked => { if (checked) live.setMode(script.id, 'time') }}
            />
            <ListItem
              title="Manual " subtitle="Select advances one cue"
              showRadioButton checked={mode === 'manual'}
              onCheckedChange={checked => { if (checked) live.setMode(script.id, 'manual') }}
            />
          </div>
        </VerticalList>
        <div className="live-action-dock">
          <ButtonRail>
            <Button title="Start" onClick={() => navigate(`/scripts/${script.id}/start`)} />
            <Button title="Timing" disabled={mode === 'manual'} onClick={() => navigate(`/scripts/${script.id}/timing`)} />
          </ButtonRail>
        </div>
      </div>
    </Page>
  )
}
