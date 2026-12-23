import { useEffect, useId, useRef, useState } from 'react'

export function CardTitle({ value, label, disabled, apply }: {
  value: string; label: string; disabled: boolean; apply(value: string): string | null
}) {
  const input = useRef<HTMLInputElement>(null)
  const editing = useRef(false)
  const touch = useRef<{ time: number; x: number; y: number } | null>(null)
  const [active, setActive] = useState(false)
  const [draft, setDraft] = useState(value)
  const [issue, setIssue] = useState('')
  const help = useId()
  useEffect(() => {
    if (active) { input.current?.focus(); input.current?.select() }
  }, [active])
  function begin() {
    if (disabled || editing.current) return
    editing.current = true
    setDraft(value); setIssue(''); setActive(true)
  }
  function finish() {
    if (!editing.current) return
    if (draft === value) { editing.current = false; setActive(false); setIssue(''); return }
    const name = draft.trim()
    const problem = !name ? 'Enter a title.' : Array.from(name).length > 200 ? 'Use at most 200 characters.'
      : name === value ? null : apply(name)
    if (problem) { setIssue(problem); return }
    editing.current = false
    setActive(false); setIssue('')
  }
  return <>
    <input ref={input} className="card-title-input" aria-label={label} value={active ? draft : value}
      readOnly={!active || disabled} aria-disabled={disabled} aria-describedby={help} aria-invalid={Boolean(issue)}
      autoComplete="off" spellCheck={false}
      title="Click to edit the title"
      onFocus={begin} onClick={begin} onDoubleClick={begin}
      onPointerUp={event => {
        if (event.pointerType !== 'touch' || !event.isPrimary || active) return
        const previous = touch.current
        touch.current = { time: event.timeStamp, x: event.clientX, y: event.clientY }
        if (previous && event.timeStamp - previous.time < 400
          && Math.abs(event.clientX - previous.x) < 20 && Math.abs(event.clientY - previous.y) < 20) {
          touch.current = null; begin()
        }
      }}
      onChange={event => { setDraft(event.target.value); setIssue('') }} onBlur={finish}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape' && active) {
          event.preventDefault(); editing.current = false; setActive(false); setIssue('')
        } else if (event.key === 'Enter' || event.key === 'F2' && !active) {
          event.preventDefault()
          if (active) finish()
          else begin()
        }
      }} />
    <span id={help} className={issue ? 'card-title-issue error-copy' : 'sr-only'} role={issue ? 'alert' : undefined}>
      {issue || 'Click or focus to edit. Enter applies, Escape cancels. Enter or F2 restarts editing after cancellation.'}
    </span>
  </>
}
