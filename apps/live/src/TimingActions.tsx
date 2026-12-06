import { Button, ButtonRail } from '@wearables-ui-toolkit/mrbd'

export function DialActions(props: {
  minimum: boolean; maximum: boolean
  decrease: () => void; increase: () => void; measure: () => void
}) {
  return (
    <ButtonRail>
      <Button title="Decrease" disabled={props.minimum} onClick={props.decrease} />
      <Button title="Increase" disabled={props.maximum} onClick={props.increase} />
      <Button title="Tap sync" onClick={props.measure} />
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

export function ConfirmActions(props: {
  useOnce: () => void; save: () => void; adjust: () => void
}) {
  return (
    <ButtonRail>
      <Button data-oculyr-primary="" title="Use once" onClick={props.useOnce} />
      <Button title="Save default" onClick={props.save} />
      <Button title="Adjust manually" onClick={props.adjust} />
    </ButtonRail>
  )
}
