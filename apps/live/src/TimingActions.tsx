import { Button, ButtonRail } from '@wearables-ui-toolkit/mrbd'
import type { TimingStep } from './timing-values'

export function DialActions(props: {
  minimum: boolean; maximum: boolean
  adjust: (step: TimingStep) => void
  confirm: () => void; measure: () => void; advanced: () => void
}) {
  return (
    <ButtonRail>
      <Button title="Continue" onClick={props.confirm} />
      <Button title="-10" disabled={props.minimum} onClick={() => props.adjust(-10)} />
      <Button title="-1" disabled={props.minimum} onClick={() => props.adjust(-1)} />
      <Button title="+1" disabled={props.maximum} onClick={() => props.adjust(1)} />
      <Button title="+10" disabled={props.maximum} onClick={() => props.adjust(10)} />
      <Button title="Tap sync" onClick={props.measure} />
      <Button title="Advanced" onClick={props.advanced} />
    </ButtonRail>
  )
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
      <Button title="Confirm" disabled={!props.canConfirm} onClick={props.confirm} />
      <Button title="Adjust manually" onClick={props.adjust} />
    </ButtonRail>
  )
}
