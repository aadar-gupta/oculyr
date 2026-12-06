import { useLayoutEffect, useRef } from 'react'
import { ButtonGroup, Panel, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { LiveButton } from './live-theme'

export function HelpPopup({ open, title, body, close }: {
  open: boolean; title: string; body: string; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    else if (!open && element.open) element.close()
  }, [open])
  return (
    <dialog ref={dialog} className="live-help-dialog" aria-label={`${title} help`}
      onCancel={event => { event.preventDefault(); close() }}>
      <Panel width="100%" focusable={false}>
        <div className="live-help-copy">
          <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED}>{title}</TextView>
          <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{body}</TextView>
          <ButtonGroup><LiveButton title="Close help" onClick={close} /></ButtonGroup>
        </div>
      </Panel>
    </dialog>
  )
}
