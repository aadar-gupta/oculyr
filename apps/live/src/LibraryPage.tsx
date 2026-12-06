import { useMemo } from 'react'
import {
  Container, IconImage, MaterialLibrary, Pager, PagerOrientation, PagerPage,
  ScrollView, StaticContainer, TextColor, TextStyle, TextView,
} from '@wearables-ui-toolkit/mrbd'
import { BRAND } from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'
import { useNavigate } from 'react-router-dom'
import speechIcon from '@wearables-ui-toolkit/icons/svg/speechbubble__filled.svg'
import songIcon from './assets/song-note.svg'
import { SAMPLE_SCRIPTS } from './samples'
import { supportsBpm } from './content-policy'
import { useLive } from './context'
import { LivePage } from './live-theme'
import { usePageHeaderMeasurement } from './page-layout'

export function LibraryPage() {
  const live = useLive()
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  return (
    <LivePage ref={pageRef} showHeader={false} headerText="Select track" headerMetadata="Local samples" enableSystemBarInset={false}>
      <Pager orientation={PagerOrientation.VERTICAL} currentPageIndex={live.libraryIndex}
        onKeyDown={event => {
          if (live.activePath !== '/' || document.hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
            || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
          event.preventDefault()
          live.focusHeader(event.key === 'ArrowRight' ? 'settings' : 'home')
        }}
        onPageChange={live.setLibraryIndex} ariaLabel="Track browser"
        requestInitialFocusOnMount useBackButtonForHome={false}>
        {SAMPLE_SCRIPTS.map((script, index) => <PagerPage key={script.id}>
          <TrackPage script={script} index={index} active={index === live.libraryIndex} headerHeight={headerHeight} />
        </PagerPage>)}
      </Pager>
    </LivePage>
  )
}

function TrackPreview({ script, direction, active }: {
  script: Script | undefined; direction: 'previous' | 'next'; active: boolean
}) {
  const material = useMemo(() => MaterialLibrary.themedPrimary({
    idleFill: BRAND.palette.graphite,
    gradientStep1: BRAND.palette.graphite,
    gradientStep2: BRAND.palette.obsidian,
    gradientStep3: BRAND.palette.obsidian,
    gradientStep4: BRAND.palette.obsidian,
    glowTint: BRAND.palette.neuralMint,
  }), [])
  return (
    <div className="library-neighbor">
      {script && <StaticContainer width="100%" material={material}
        data-testid={active ? `library-${direction}-preview` : undefined}>
        <div className="library-preview-copy">
          <span className="track-type-icon uit-color-icon-secondary" aria-hidden="true">
            <IconImage source={supportsBpm(script) ? songIcon : speechIcon} />
          </span>
          <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}
            data-testid={active ? `library-${direction}` : undefined}>{script.title}</TextView>
        </div>
      </StaticContainer>}
    </div>
  )
}

function TrackPage({ script, index, active, headerHeight }: {
  script: Script; index: number; active: boolean; headerHeight: number | undefined
}) {
  const navigate = useNavigate()
  const openTrack = () => navigate(`/scripts/${script.id}`)
  const material = useMemo(() => MaterialLibrary.themedPrimary({
    idleFill: BRAND.palette.obsidian,
    gradientStep1: BRAND.palette.graphite,
    gradientStep2: BRAND.palette.obsidian,
    gradientStep3: BRAND.palette.obsidian,
    gradientStep4: BRAND.palette.obsidian,
    glowTint: BRAND.palette.neuralMint,
  }), [])
  return (
    <ScrollView insetForHeader headerHeight={headerHeight} ariaLabel="Sample scripts">
      <div className="library-track-layout">
        <TrackPreview script={SAMPLE_SCRIPTS[index - 1]} direction="previous" active={active} />
        <Container width="100%" material={material} data-oculyr-primary={active ? '' : undefined}
          data-testid={active ? 'selected-track' : undefined}
          onClick={openTrack}>
          <div className="live-copy" style={{ padding: 'var(--uit-spacing-large)' }}>
            <div className="track-card-copy">
              <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED}>{script.title}</TextView>
              <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                {script.defaultMode === 'bpm' ? `${script.presets.bpm.bpm} BPM` : 'Manual'} · {script.cues.length} cues
              </TextView>
              <div className="track-card-type">
                <span className="track-type-icon" aria-hidden="true"><IconImage source={supportsBpm(script) ? songIcon : speechIcon} /></span>
                <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>
                  {supportsBpm(script) ? 'Song' : 'Speech'} · {script.description}
                </TextView>
              </div>
            </div>
          </div>
        </Container>
        <TrackPreview script={SAMPLE_SCRIPTS[index + 1]} direction="next" active={active} />
      </div>
    </ScrollView>
  )
}
