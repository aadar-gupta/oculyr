import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Panel, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { LiveButton } from './live-theme'
import { StepNavigation } from './StepNavigation'

export function HelpPopup({ open, title, body, close }: {
  open: boolean; title: string; body: string; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<ButtonHandle>(null)
  const pages = useMemo(() => {
    const result: string[] = []
    let line = ''
    for (const word of body.split(/\s+/)) {
      if (line && (line + ' ' + word).length > 70) { result.push(line); line = word }
      else line += (line ? ' ' : '') + word
    }
    if (line) result.push(line)
    return result
  }, [body])
  const [page, setPage] = useState(0)
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) {
      element.showModal()
      closeButton.current?.getElement()?.focus({ preventScroll: true })
    }
    else if (!open && element.open) element.close()
  }, [open])
  return (
    <dialog ref={dialog} className="live-help-dialog" aria-label={`${title} help`}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
      }}
      onCancel={event => { event.preventDefault(); close() }}>
      <Panel width="100%" focusable={false}>
        <div className="live-help-copy">
          <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED} textColor={TextColor.ACCENT}>{title}</TextView>
          <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{pages[page] ?? pages[0]}</TextView>
          <StepNavigation index={page} count={pages.length} label="Help" change={setPage}>
            <LiveButton ref={closeButton} title="Close" aria-label="Close help" onActivate={close} />
          </StepNavigation>
        </div>
      </Panel>
    </dialog>
  )
}
