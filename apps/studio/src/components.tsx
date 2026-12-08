import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { MessageCircle, Music2, X } from 'lucide-react'
import type { TextType } from '@oculyr/shared-types'
import { useStudio } from './context'

export function TextTypeIcon({ type, size = 20 }: { type: TextType; size?: number }) {
  return type === 'song' ? <Music2 size={size} aria-hidden="true" data-text-type="song" />
    : <MessageCircle size={size} aria-hidden="true" data-text-type="speech" />
}

export function Dialog(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; returnFocus?: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = ref.current!
    if (!element.open) element.showModal()
    return () => {
      if (element.open) element.close()
      props.returnFocus?.current?.focus()
    }
  }, [props.returnFocus])
  return (
    <dialog ref={ref} className={`studio-dialog ${props.wide ? 'wide-dialog' : ''}`}
      aria-labelledby={titleId} onClose={() => { if (!ref.current?.open) props.onClose() }}>
      <div className="dialog-heading"><h2 id={titleId}>{props.title}</h2>
        <button className="icon-button" aria-label="Close dialog" onClick={() => ref.current?.close()}><X size={20} /></button>
      </div>
      {props.children}
    </dialog>
  )
}

export function NameDialog(props: { title: string; initial?: string; onClose: () => void; onSubmit: (name: string) => boolean }) {
  const [name, setName] = useState(props.initial ?? '')
  const [issue, setIssue] = useState('')
  const { store } = useStudio()
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <form onSubmit={event => {
        event.preventDefault()
        if (props.onSubmit(name.trim())) props.onClose()
        else setIssue(store.getSnapshot().error ?? 'Unable to apply this change.')
      }}>
        <label className="field">Name<input autoFocus required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
        {issue && <p role="alert" className="error-copy">{issue}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={props.onClose}>Cancel</button>
          <button className="primary" type="submit">Save</button></div>
      </form>
    </Dialog>
  )
}

export function NumericField(props: {
  label: string; value: number | null; min?: number; max?: number; step?: number | 'any'
  optional?: boolean; apply: (value: number | null) => boolean
}) {
  const [issue, setIssue] = useState('')
  return (
    <label className="field">{props.label}
      <input key={String(props.value)} type="number" aria-label={props.label} defaultValue={props.value ?? ''}
        aria-invalid={!!issue}
        min={props.min} max={props.max} step={props.step ?? 'any'} placeholder={props.optional ? 'Use default' : undefined}
        onInput={() => setIssue('')}
        onBlur={event => {
          const text = event.currentTarget.value.trim()
          const value = text === '' && props.optional ? null : Number(text)
          if ((!text && !props.optional) || (value !== null && (!Number.isFinite(value)
            || (props.min !== undefined && value < props.min) || (props.max !== undefined && value > props.max)))) {
            setIssue('Enter a value within the permitted range. This field has not been saved.')
            return
          }
          if (value === props.value) return
          if (!props.apply(value)) setIssue('Invalid value. This field has not been saved.')
        }} />
      {issue && <span className="error-copy" role="alert">{issue}</span>}
    </label>
  )
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty-state"><h3>{title}</h3><div className="muted">{children}</div></div>
}

