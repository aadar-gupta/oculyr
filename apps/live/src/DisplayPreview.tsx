import { useLayoutEffect, useRef } from 'react'
import { ButtonGroup, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { LiveButton } from './live-theme'
import { useLive } from './context'
import { FittedCue } from './FittedCue'

export type DisplayField = 'layout' | 'alignment' | 'textSize' | 'textColour'
const choices = {
  layout: ['current', 'current-next', 'previous-current-next'],
  alignment: ['left', 'center', 'right'],
  textSize: ['small', 'medium', 'large'],
  textColour: ['pure-light', 'neural-mint'],
} as const
const titles = { layout: 'Layout', alignment: 'Alignment', textSize: 'Text size', textColour: 'Text colour' }
const labels = {
  current: 'Single cue', 'current-next': 'Current + next', 'previous-current-next': 'Three cues',
  left: 'Left', center: 'Centre', right: 'Right', small: 'Small', medium: 'Medium', large: 'Large',
  'pure-light': 'Pure Light', 'neural-mint': 'Neural Mint',
}

export function DisplayPreview({ field, close }: { field: DisplayField; close(): void }) {
  const { display, setDisplay } = useLive()
  const dialog = useRef<HTMLDialogElement>(null)
  const first = useRef<ButtonHandle>(null)
  const values: readonly string[] = choices[field]
  const value = display[field]
  const size = display.textSize === 'large' ? TextStyle.HEADING1
    : display.textSize === 'medium' ? TextStyle.HEADING2 : TextStyle.BODY2_EMPHASIZED
  function step(direction: number) {
    setDisplay({ [field]: values[(values.indexOf(value) + direction + values.length) % values.length] })
  }
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    first.current?.getElement()?.focus({ preventScroll: true })
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="live-help-dialog" aria-label={titles[field]}
    onCancel={event => { event.preventDefault(); close() }}>
    <div className="live-help-copy">
      <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED}>{titles[field]}</TextView>
      <div className={`display-preview reading-cues reading-cues-${display.layout}`} style={{ textAlign: display.alignment }}>
        {display.layout === 'previous-current-next' && <div className="previous-cue-block">
          <FittedCue text="The lights fade." maximum={TextStyle.META1} />
        </div>}
        <div className="current-cue-block" data-mint={display.textColour === 'neural-mint'}>
          <FittedCue primary text="I take a breath and step into the light." maximum={size} />
        </div>
        {display.layout !== 'current' && <div className="next-cue-block">
          <FittedCue text="The room falls quiet." maximum={TextStyle.META1} />
        </div>}
      </div>
      <div className="preview-choice" aria-live="polite">
        {field === 'textColour' && choices.textColour.map(colour =>
          <span key={colour} className="colour-swatch" data-mint={colour === 'neural-mint'} data-selected={value === colour} />)}
        <TextView textStyle={TextStyle.META1} textColor={TextColor.ACCENT}>{labels[value]}</TextView>
      </div>
      <ButtonGroup>
        <LiveButton title="Previous" onActivate={() => step(-1)} />
        <LiveButton ref={first} title="Next" onActivate={() => step(1)} />
        <LiveButton title="Done" onActivate={close} />
      </ButtonGroup>
    </div>
  </dialog>
}
