import { ButtonRail } from '@wearables-ui-toolkit/mrbd'
import { LiveButton as Button } from './live-theme'

export function DialActions({ options, confirm, mode }: {
  options: () => void; confirm: () => void; mode: 'bpm' | 'time'
}) {
  return <ButtonRail>
    <Button icon="/confirm-check.svg" aria-label={mode === 'bpm' ? 'Confirm BPM' : 'Confirm duration'} onClick={confirm} />
    <Button title="Options" icon="/settings-cog.svg" onClick={options} />
  </ButtonRail>
}

export function AdvancedActions(props: { done: () => void; cancel: () => void; save: () => void }) {
  return (
    <ButtonRail>
      <Button title="Apply options" onClick={props.done} />
      <Button title="Save default" onClick={props.save} />
      <Button title="Cancel" onClick={props.cancel} />
    </ButtonRail>
  )
}

export function TapActions(props: {
  canConfirm: boolean
  tap: () => void; reset: () => void; confirm: () => void; adjust: () => void
}) {
  return (
    <ButtonRail>
      <Button data-oculyr-primary="" title="Tap" onClick={props.tap} />
      <Button title="Reset" onClick={props.reset} />
      <Button icon="/confirm-check.svg" aria-label="Confirm" disabled={!props.canConfirm} onClick={props.confirm} />
      <Button title="Adjust manually" onClick={props.adjust} />
    </ButtonRail>
  )
}
