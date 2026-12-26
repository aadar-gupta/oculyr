import { Confirmation } from './Confirmation'
import { useState } from 'react'
import playIcon from '@wearables-ui-toolkit/icons/svg/circleplay__filled.svg'
import restartIcon from '@wearables-ui-toolkit/icons/svg/arrowsrefresh__outline.svg'
import stopIcon from '@wearables-ui-toolkit/icons/svg/mediastop__filled.svg'
import timeIcon from '@wearables-ui-toolkit/icons/svg/clock__filled.svg'
import bpmIcon from './assets/sync-waveform.svg'
import manualIcon from '@wearables-ui-toolkit/icons/svg/handindexpoint__filled.svg'
import { usePageHeaderMeasurement } from './page-layout'
import { useCallback } from 'react'
import { ListItem, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useLiveMaterials, useLiveShape } from './live-material'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useSyncExternalStore } from 'react'
import type { Script } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { LivePage } from './live-theme'
import { modesForContent } from './content-policy'

export function PerformanceControls() {
  const { id } = useParams()
  const live = useLive()
  const script = live.scriptFor(id)
  if (!script) return <MissingPage />
  if (!live.session || live.session.scriptId !== id) {
    if (live.activePath !== `/scripts/${script.id}/controls`) return null
    return <SetupPage />
  }
  return <Controls script={script} engine={live.session.engine} />
}

function Controls({ script, engine }: { script: Script; engine: PlaybackEngine }) {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useLiveMaterials(4)
  const shape = useLiveShape()
  const navigate = useNavigate()
  const location = useLocation()
  const [ending, setEnding] = useState(false)
  const live = useLive()
  const state = useSyncExternalStore(engine.subscribe.bind(engine), engine.getSnapshot.bind(engine))
  const focusPrimary = useCallback((element: HTMLDivElement | null) => {
    if (live.activePath === `/scripts/${script.id}/controls`) element?.focus({ preventScroll: true })
  }, [live.activePath, script.id])
  const ended = state.status === 'ended'
  function closeControls() {
    if (location.state?.controlsPushed) navigate(-1)
    else navigate(`/scripts/${script.id}/perform`, { replace: true })
  }
  function restart() {
    engine.restart()
    engine.start()
    closeControls()
  }
  function adjust(path: string) {
    navigate(path, { replace: true, state: { returnToPerformance: Boolean(location.state?.controlsPushed) } })
  }
  return (
    <LivePage ref={pageRef} showHeader={false} headerText="Performance controls" headerMetadata={script.title} enableSystemBarInset={false}>
      <div className="live-action-shell">
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Performance controls">
        <ListItem className="glass-row" ref={focusPrimary} material={materials[0]} shapeProvider={shape} data-oculyr-primary="" icon={ended ? restartIcon : playIcon} title={ended ? 'Restart ' : 'Resume '}
          subtitle={ended ? 'Finished' : `Cue ${state.cueIndex + 1} of ${state.cueCount}`} onActivate={() => {
          if (ended) restart()
          else { engine.resume(); closeControls() }
        }} />
        <ListItem className="glass-row" material={materials[3]} shapeProvider={shape} icon={stopIcon} title={live.library?.script ? 'End performance' : 'End session'}
          onActivate={() => { if (live.library?.script) live.endSession(); else setEnding(true) }} />
        {state.mode !== 'manual' && <ListItem className="glass-row" material={materials[1]} shapeProvider={shape} icon={state.mode === 'bpm' ? bpmIcon : timeIcon} title={state.mode === 'bpm' ? 'Adjust BPM ' : 'Adjust time '}
          subtitle={state.mode === 'bpm' ? `${state.presets.bpm.bpm} BPM` : `${state.presets.time.durationMs / 1000} seconds`}
          onActivate={() => adjust(`/scripts/${script.id}/timing`)} />}
        {modesForContent(script).filter(mode => mode !== state.mode).map(mode =>
          <ListItem className="glass-row" key={mode} material={materials[2]} shapeProvider={shape}
            icon={mode === 'bpm' ? bpmIcon : mode === 'time' ? timeIcon : manualIcon}
            title={`Use ${mode === 'bpm' ? 'BPM' : mode === 'time' ? 'Time' : 'Manual'}`}
            onActivate={() => {
              live.setMode(script.id, mode)
              adjust(`/scripts/${script.id}`)
            }} />)}
      </VerticalList>
      {ending && <Confirmation title="End session?" description="This clears the current performance and its timing changes."
        cancel={() => setEnding(false)} confirm={live.endSession} />}
      </div>
    </LivePage>
  )
}

