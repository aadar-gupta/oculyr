import { useLiveMaterial, useLiveShape } from './live-material'
import { useCallback } from 'react'
import type { RefObject } from 'react'
import { LivePage as Page } from './live-theme'
import {
  Container, CornerRadius, IconImage, Pager, PagerOrientation, PagerPage, PaginationIndicator,
  TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import type { Script, SyncMode } from '@oculyr/shared-types'
import audioIcon from './assets/sync-waveform.svg'
import manualIcon from '@wearables-ui-toolkit/icons/svg/handindexpoint__filled.svg'
import timeIcon from '@wearables-ui-toolkit/icons/svg/clock__filled.svg'
import previousIcon from './assets/sync-chevron.svg'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { boundedNavigation } from './live-navigation'
import { modesForContent } from './content-policy'
import { timingText } from './timing-values'

export function SetupPage({ focusTarget: focusTargetRef }: { focusTarget?: RefObject<HTMLDivElement | null> }) {
  const { id } = useParams()
  const live = useLive()
  const script = live.scriptFor(id)
  if (!script) return <MissingPage />
  const modes = modesForContent(script)
  const index = modes.indexOf(live.modeFor(script))
  return (
    <Page headerText="Synchronization" headerMetadata={script.title} enableSystemBarInset={false}>
      <div className="sync-layout">
        <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}
          className="sync-track-title">{script.title.toUpperCase()}</TextView>
        <TextView as="h1" textStyle={TextStyle.BODY2_EMPHASIZED}
          textColor={TextColor.ACCENT} className="sync-heading">Synchronization</TextView>
        <Pager orientation={PagerOrientation.HORIZONTAL} currentPageIndex={index}
          onPageChange={next => {
            const mode = modes[next]
            if (mode) live.setMode(script.id, mode)
          }}
          ariaLabel="Select sync method" requestInitialFocusOnMount={false} useBackButtonForHome={false}>
          {modes.map((mode, position) => <PagerPage key={mode}>
            <ModePage script={script} mode={mode} index={position} count={modes.length}
              active={position === index} focusTarget={focusTargetRef} />
          </PagerPage>)}
        </Pager>
        <div className="sync-pagination" role="img"
          aria-label={`${modes[index] === 'bpm' ? 'BPM' : modes[index] === 'time' ? 'Time' : 'Manual'}, ${index + 1} of ${modes.length}`}>
          <PaginationIndicator mode="dots" pageCount={modes.length} currentPage={index} />
        </div>
      </div>
    </Page>
  )
}

function ModePage({ script, mode, index, count, active, focusTarget: focusTargetRef }: {
  script: Script; mode: SyncMode; index: number; count: number; active: boolean
  focusTarget?: RefObject<HTMLDivElement | null>
}) {
  const material = useLiveMaterial()
  const shape = useLiveShape(CornerRadius.MEDIUM)
  const navigate = useNavigate()
  const location = useLocation()
  const live = useLive()
  const presets = live.presetsFor(script)
  const title = mode === 'bpm' ? 'BPM' : mode === 'time' ? 'Time' : 'Manual'
  const subtitle = mode === 'bpm' ? `${Math.round(presets.bpm.bpm)} beats per minute`
    : mode === 'time' ? `${timingText(presets.time.durationMs, 'time')} per cue`
      : 'Advance cues yourself'
  const icon = mode === 'bpm' ? audioIcon : mode === 'time' ? timeIcon : manualIcon
  const focusSelected = useCallback((element: HTMLDivElement | null) => {
    if (!active) return
    if (focusTargetRef) focusTargetRef.current = live.activePath === `/scripts/${script.id}` ? element : null
    if (live.activePath === `/scripts/${script.id}`) element?.focus({ preventScroll: true })
  }, [active, live.activePath, script.id, focusTargetRef])

  function confirm() {
    if (!active || live.activePath !== `/scripts/${script.id}`) return
    if (mode === 'manual') {
      live.begin(script, 'manual')
      if (location.state?.returnToPerformance) navigate(-1)
      else navigate(`/scripts/${script.id}/perform`, boundedNavigation(Boolean(live.session)))
    } else {
      live.setMode(script.id, mode)
      navigate(`/scripts/${script.id}/${mode === 'bpm' ? 'bpm' : 'timing'}`, {
        ...boundedNavigation(Boolean(live.session)), state: location.state,
      })
    }
  }

  return (
    <Container ref={focusSelected} width="100%" material={material} shapeProvider={shape}
      data-sync-mode={title}
      data-oculyr-primary={active ? '' : undefined} onActivate={confirm}>
      <div className="sync-mode">
        <span className="sync-direction" aria-hidden="true">
          {index > 0 && <IconImage source={previousIcon} />}
        </span>
        <div className="sync-mode-copy">
          <span className="sync-mode-icon" aria-hidden="true"><IconImage source={icon} /></span>
          <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED} textColor={TextColor.ACCENT}>{title}</TextView>
          <TextView as="p" id={`sync-value-${script.id}-${mode}`} textStyle={TextStyle.BODY2}
            textColor={TextColor.SECONDARY}>{subtitle}</TextView>
        </div>
        <span className="sync-direction sync-direction-next" aria-hidden="true">
          {index < count - 1 && <IconImage source={previousIcon} />}
        </span>
      </div>
    </Container>
  )
}
