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
  tap: () => void; reset: () => void; confirm: () => void; adjust: () => void
}) {
  const focusTap = useCallback((control: { getElement(): HTMLElement | null } | null) => {
    control?.getElement()?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="tap-action-groups">
      <ButtonGroup>
        <Button ref={focusTap} data-oculyr-primary="" title="Tap" onActivate={props.tap} />
        <Button title="Reset" onActivate={props.reset} />
      </ButtonGroup>
      <ButtonGroup>
        <Button icon={confirmIcon} aria-label="Confirm" disabled={!props.canConfirm} onActivate={props.confirm} />
        <Button title="Adjust manually" onActivate={props.adjust} />
      </ButtonGroup>
    </div>
  )
}
