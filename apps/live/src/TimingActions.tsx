import { Container, CornerRadius, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { FeatureIcon } from './ScreenHeading'
import { useLiveMaterial, useLiveShape } from './live-material'
import tapIcon from '@wearables-ui-toolkit/icons/svg/handindexpoint__filled.svg'
import resetIcon from '@wearables-ui-toolkit/icons/svg/arrowsrefresh__outline.svg'
import adjustIcon from '@wearables-ui-toolkit/icons/svg/sliders2horizontal__filled.svg'
import settingsIcon from './assets/settings-cog.svg'
import { ButtonGroup } from '@wearables-ui-toolkit/mrbd'
import { useCallback } from 'react'
import { LiveButton as Button } from './live-theme'
import confirmIcon from './assets/confirm-check.svg'

export function DialActions({ options, confirm, mode }: {
  options: () => void; confirm: () => void; mode: 'bpm' | 'time'
}) {
  return <ButtonGroup>
    <Button icon={confirmIcon} aria-label={mode === 'bpm' ? 'Confirm BPM' : 'Confirm duration'} onActivate={confirm} />
    <Button aria-label="Options" icon={settingsIcon} onActivate={options} />
  </ButtonGroup>
}

export function AdvancedActions(props: { done: () => void; cancel: () => void }) {
  return (
    <ButtonGroup>
      <Button title="Apply options" onActivate={props.done} />
      <Button title="Cancel" onActivate={props.cancel} />
    </ButtonGroup>
  )
}

export function TapActions(props: {
  canConfirm: boolean
  reset: () => void; confirm: () => void; adjust: () => void
}) {
  return (
    <ButtonGroup>
      <Button icon={resetIcon} title="Reset" alwaysShowText onActivate={props.reset} />
      <Button icon={confirmIcon} aria-label="Confirm" disabled={!props.canConfirm} onActivate={props.confirm} />
      <Button icon={adjustIcon} title="Adjust manually" alwaysShowText onActivate={props.adjust} />
    </ButtonGroup>
  )
}

export function TapTarget({ tap, count, pulseMs }: { pulseMs: number; tap: () => void; count: number }) {
  const material = useLiveMaterial()
  const shape = useLiveShape(CornerRadius.XXLARGE)
  const focusTap = useCallback((control: HTMLDivElement | null) => {
    control?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="tap-target">
      {count > 0 ? <span className="tap-pulse" key={count} aria-hidden="true" />
        : <span className="ready-pulse" aria-hidden="true" style={{ animationDuration: `${pulseMs}ms` }} />}
      <Container ref={focusTap} material={material} shapeProvider={shape} data-oculyr-primary="" onActivate={tap}>
        <div className="tap-face">
          <FeatureIcon source={tapIcon} />
          <TextView textStyle={TextStyle.BODY2_EMPHASIZED}>Tap</TextView>
        </div>
      </Container>
    </div>
  )
}
