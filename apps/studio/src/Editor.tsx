import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Copy, GripVertical, Play, Plus, Star, Trash2, Upload } from 'lucide-react'
import type { Cue, Script } from '@oculyr/shared-types'
import { MAX_DURATION_MS } from '@oculyr/shared-types'
import { Dialog, EmptyState, NumericField, TextTypeIcon } from './components'
import { useStudio } from './context'
import { duplicateText, editText, linesFromText, moveCue, newId, pasteIntoCue, TEXT_TYPE_LABELS } from './model'
import type { StudioScript } from './model'
import { TimingSettings } from './TimingSettings'
import { Preview } from './Preview'

export function Editor() {
  const { id } = useParams()
  const { workspace } = useStudio()
  const script = workspace.scripts.find(script => script.id === id)
  if (!script) return <EmptyState title="Text not found"><Link to="/library">Return to your library</Link></EmptyState>
  return <EditorScreen key={script.id} script={script} />
}

function EditorScreen({ script }: { script: StudioScript }) {
  const { workspace, store } = useStudio()
  const navigate = useNavigate()
  const [importing, setImporting] = useState(false)
  const [preview, setPreview] = useState(false)
  const [titleIssue, setTitleIssue] = useState('')
  const inputs = useRef(new Map<string, HTMLTextAreaElement>())
  const pendingFocus = useRef<string | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const target = pendingFocus.current
    if (target === '__add__') add.current?.focus()
    else if (target) {
      const input = inputs.current.get(target)
      input?.focus()
      input?.setSelectionRange(input.value.length, input.value.length)
    }
    pendingFocus.current = null
  }, [script.cues])

  function cueChange(cueId: string, patch: Partial<Cue>) {
    return store.mutate(state => editText(state, script.id, current => ({
      cues: current.cues.map(cue => cue.id === cueId ? { ...cue, ...patch } : cue),
    })))
  }
  function insert(after?: string) {
    const id = newId()
    pendingFocus.current = id
    store.mutate(state => editText(state, script.id, current => {
      const index = after ? current.cues.findIndex(cue => cue.id === after) + 1 : current.cues.length
      const cues = [...current.cues]
      cues.splice(index, 0, { id, position: index, text: '', beatOverride: null, durationOverrideMs: null })
      return { cues: cues.map((cue, position) => ({ ...cue, position })) }
    }))
  }
  function paste(cueId: string, text: string, start: number, end: number) {
    const ids: string[] = []
    store.mutate(state => editText(state, script.id, current => {
      const cues = pasteIntoCue(current.cues, cueId, text, start, end, () => {
        const id = newId(); ids.push(id); return id
      })
      pendingFocus.current = ids.at(-1) ?? cueId
      return { cues }
    }))
  }
  return (
    <>
      <div className="editor-breadcrumb"><Link to="/library"><ArrowLeft size={16} />Text library</Link><span>/</span><span>Editor</span></div>
      <div className="editor-heading">
        <div><h1 className="sr-only">{script.title}</h1>
          <label className="sr-only" htmlFor="text-title">Text title</label>
          <input key={script.title} id="text-title" className="editor-title" aria-label="Text title" defaultValue={script.title}
            maxLength={200} onBlur={event => {
              const title = event.target.value.trim()
              if (!title) { setTitleIssue('A title is required; the previous title is still saved.'); return }
              setTitleIssue('')
              if (title !== script.title) store.mutate(state => editText(state, script.id, () => ({ title })))
            }} />
          {titleIssue && <p className="error-copy" role="alert">{titleIssue}</p>}
          <p className="muted type-label"><TextTypeIcon type={script.textType} size={16} />
            {TEXT_TYPE_LABELS[script.textType]} · {script.cues.length} cues · Autosaves in this browser</p>
        </div>
        <div className="editor-heading-actions">
          <button className={`icon-button favourite ${script.favourite ? 'is-favourite' : ''}`} aria-label={script.favourite ? 'Remove favourite' : 'Mark favourite'}
            aria-pressed={script.favourite} onClick={() => store.mutate(state => editText(state, script.id, current => ({ favourite: !current.favourite })))}>
            <Star size={20} fill={script.favourite ? 'currentColor' : 'none'} /></button>
          <button className="secondary" onClick={() => {
            const id = newId()
            if (store.mutate(state => duplicateText(state, script.id, id))) navigate(`/scripts/${id}`)
          }}><Copy size={16} />Duplicate</button>
          <button className="primary" onClick={() => setPreview(true)}><Play size={17} />Preview</button>
        </div>
      </div>
      <div className="editor-layout">
        <section className="surface cue-editor">
          <div className="section-heading"><div><h2>Your cues</h2><p className="muted">One line, one cue. Blank cues make room for a pause.</p></div>
            <button className="secondary" onClick={() => setImporting(true)}><Upload size={16} />Edit plain text</button></div>
          <ol className="cue-list" aria-label="Script cues">
            {script.cues.map((cue, index) => (
              <li key={cue.id} className="cue-row" data-cue-id={cue.id} onDragOver={event => event.preventDefault()}
                onDrop={event => {
                  event.preventDefault()
                  const source = event.dataTransfer.getData('text/plain')
                  if (source !== cue.id && script.cues.some(cue => cue.id === source)) store.mutate(state => moveCue(state, script.id, source, index))
                }}>
                <div className="cue-number"><span draggable aria-hidden="true" className="drag-handle" title="Drag to reorder"
                  onDragStart={event => { event.dataTransfer.setData('text/plain', cue.id); event.dataTransfer.effectAllowed = 'move' }}>
                  <GripVertical size={15} /></span><span aria-hidden="true">{index + 1}</span></div>
                <textarea aria-label={`Cue ${index + 1}`} className="cue-input" rows={2} placeholder="Intentional pause"
                  ref={element => { if (element) inputs.current.set(cue.id, element); else inputs.current.delete(cue.id) }}
                  value={cue.text} onChange={event => {
                    const text = event.target.value
                    if (/\r|\n/.test(text)) paste(cue.id, text, 0, cue.text.length)
                    else cueChange(cue.id, { text })
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      paste(cue.id, '\n', event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
                    }
                  }}
                  onPaste={event => {
                    const text = event.clipboardData.getData('text/plain')
                    if (/\r|\n/.test(text)) {
                      event.preventDefault()
                      paste(cue.id, text, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
                    }
                  }} />
                <div className="cue-actions">
                  <button className="icon-button" aria-label={`Move cue ${index + 1} up`} disabled={index === 0}
                    onClick={() => store.mutate(state => moveCue(state, script.id, cue.id, index - 1))}><ArrowUp size={16} /></button>
                  <button className="icon-button" aria-label={`Move cue ${index + 1} down`} disabled={index === script.cues.length - 1}
                    onClick={() => store.mutate(state => moveCue(state, script.id, cue.id, index + 1))}><ArrowDown size={16} /></button>
                  <button className="icon-button" aria-label={`Add cue after ${index + 1}`} onClick={() => insert(cue.id)}><Plus size={16} /></button>
                  <button className="icon-button danger" aria-label={`Delete cue ${index + 1}`} onClick={() => {
                    if (cue.text && !window.confirm(`Delete cue ${index + 1}?`)) return
                    pendingFocus.current = script.cues[index + 1]?.id ?? script.cues[index - 1]?.id ?? '__add__'
                    store.mutate(state => editText(state, script.id, current => ({
                      cues: current.cues.filter(item => item.id !== cue.id).map((item, position) => ({ ...item, position })),
                    })))
                  }}><Trash2 size={16} /></button>
                </div>
                <details className="cue-overrides"><summary>Timing overrides</summary>
                  <div className="override-fields">
                    {script.textType === 'song'
                      ? <NumericField label={`Cue ${index + 1} beats`} optional value={cue.beatOverride ?? null} min={0}
                        apply={value => cueChange(cue.id, { beatOverride: value })} />
                      : <NumericField label={`Cue ${index + 1} seconds`} optional value={cue.durationOverrideMs == null ? null : cue.durationOverrideMs / 1000}
                        min={1} max={MAX_DURATION_MS / 1000} apply={value => cueChange(cue.id, { durationOverrideMs: value === null ? null : value * 1000 })} />}
                  </div><small className="muted">Leave empty to use this text's mode defaults.</small>
                </details>
              </li>
            ))}
          </ol>
          <button ref={add} className="add-cue-button" onClick={() => insert()}><Plus size={18} />Add cue</button>
        </section>
        <aside className="editor-inspector" aria-label="Text configuration">
          <section className="surface"><h2>Text details</h2>
            <label className="field">Text type<select aria-label="Text type" value={script.textType}
              onChange={event => {
                const textType = event.target.value
                if (textType === 'song' || textType === 'speech') store.mutate(state => editText(state, script.id, () => ({ textType })))
              }}>
              <option value="song">{TEXT_TYPE_LABELS.song}</option>
              <option value="speech">{TEXT_TYPE_LABELS.speech}</option>
            </select></label>
            <label className="field">Description<textarea aria-label="Text description" rows={2} value={script.description}
              onChange={event => {
                const description = event.target.value
                store.mutate(state => editText(state, script.id, () => ({ description })))
              }} /></label>
            <label className="field">Folder<select aria-label="Text folder" value={script.folderId ?? ''}
              onChange={event => { const folderId = event.target.value || null; store.mutate(state => editText(state, script.id, () => ({ folderId }))) }}>
              <option value="">Unfiled</option>{workspace.folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></label>
          </section>
          <TimingSettings script={script} />
        </aside>
      </div>
      {importing && <PlainTextDialog script={script} onClose={() => setImporting(false)} />}
      {preview && <Preview script={script} onClose={() => setPreview(false)} />}
    </>
  )
}

function PlainTextDialog({ script, onClose }: { script: Script; onClose: () => void }) {
  const { store } = useStudio()
  const [text, setText] = useState(script.cues.map(cue => cue.text).join('\n'))
  return (
    <Dialog title="Edit plain text" onClose={onClose} wide>
      <p className="muted">Every newline becomes a cue, including blank lines. Replacing cues resets their individual timing overrides, but keeps all mode settings.</p>
      <label className="field">Lyrics or script<textarea autoFocus aria-label="Lyrics or script" rows={12} value={text} onChange={event => setText(event.target.value)} /></label>
      <div className="form-actions"><span className="muted">{text.split(/\r\n?|\n/).length} cues</span>
        <button className="secondary" onClick={onClose}>Cancel</button><button className="primary" onClick={() => {
          if (store.mutate(state => editText(state, script.id, () => ({ cues: linesFromText(text) })))) onClose()
        }}>Replace cues</button></div>
    </Dialog>
  )
}
