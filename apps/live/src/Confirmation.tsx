import { useLayoutEffect, useRef } from 'react'
import { ButtonGroup, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { LiveButton } from './live-theme'

export function Confirmation({ title, description, cancel, confirm }: {
  title: string; description: string; cancel: () => void; confirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const safe = useRef<ButtonHandle>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    safe.current?.getElement()?.focus({ preventScroll: true })
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="live-help-dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); cancel() }}>
    <div className="live-help-copy">
      <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED}>{title}</TextView>
      <TextView as="p" textStyle={TextStyle.META1}>{description}</TextView>
      <ButtonGroup>
        <LiveButton ref={safe} title="Cancel" onActivate={cancel} />
        <LiveButton title="Confirm" onActivate={confirm} />
      </ButtonGroup>
    </div>
  </dialog>
}
