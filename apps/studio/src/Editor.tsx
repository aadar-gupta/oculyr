import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Circle, FolderInput, Save, Star } from 'lucide-react'
import type { Cue } from '@oculyr/shared-types'
import { countCueCharacters, cueLengthIssues, MAX_CUE_CHARACTERS, MAX_DURATION_MS } from '@oculyr/shared-types'
import { Dialog, EmptyState, NumericField, TextTypeIcon } from './components'
import { useStudio } from './context'
import { cuesFromText, editText, folderLabel, libraryPath, TEXT_TYPE_LABELS } from './model'
import type { StudioScript } from './model'
import { TimingSettings } from './TimingSettings'
import { LegacyDelivery } from './LegacyDelivery'

export function Editor() {
  const { id } = useParams()
  const { workspace } = useStudio()
  const script = workspace.scripts.find(script => script.id === id)
  if (!script) return <EmptyState title="Text not found"><Link to="/library">Return to your library</Link></EmptyState>
  return <EditorScreen key={script.id} script={script} />
}

function EditorScreen({ script }: { script: StudioScript }) {
  const { workspace, store } = useStudio()
  const [titleIssue, setTitleIssue] = useState('')
  const [showCounts, setShowCounts] = useState(false)
  const [moving, setMoving] = useState(false)
  const moveButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const folder = workspace.folders.find(item => item.id === script.folderId)
  const status = store.textStatus(script.id)
  const lengthIssues = useMemo(() => cueLengthIssues(script.cues), [script.cues])
  function cueChange(cueId: string, patch: Partial<Cue>) {
    return store.mutate(state => editText(state, script.id, current => ({
      cues: current.cues.map(cue => cue.id === cueId ? { ...cue, ...patch } : cue),
    })))
  }
  return (
    <>
      <nav className="editor-breadcrumb" aria-label="Editor breadcrumb"><Link to={libraryPath(script.folderId)}><ArrowLeft size={16} />{folder ? folderLabel(workspace.folders, folder.id) : 'Text library'}</Link><span aria-hidden="true">/</span><span aria-current="page">Editor</span></nav>
      <div className="editor-heading">
        <div className="editor-identity"><h1 className="sr-only">{script.title}</h1>
          <label className="sr-only" htmlFor="text-title">Text title</label>
          <input key={script.title} id="text-title" className="editor-title" aria-label="Text title" defaultValue={script.title}
            required aria-invalid={!!titleIssue} maxLength={200} onBlur={event => {
              const title = event.target.value.trim()
              if (!title) { setTitleIssue('A title is required; the previous title is still saved.'); return }
              setTitleIssue('')
              if (title !== script.title) store.mutate(state => editText(state, script.id, () => ({ title })))
            }} />
          {titleIssue && <p className="error-copy" role="alert">{titleIssue}</p>}
          <div className="editor-metadata">
            <label className="editor-type"><TextTypeIcon type={script.textType} size={16} />
              <span className="sr-only">Text type</span>
              <select className="editor-type-select" aria-label="Text type" value={script.textType}
                onChange={event => {
                  const textType = event.target.value
                  if (textType === 'song' || textType === 'speech') store.mutate(state => editText(state, script.id, () => ({ textType })))
                }}>
                <option value="song">{TEXT_TYPE_LABELS.song}</option>
                <option value="speech">{TEXT_TYPE_LABELS.speech}</option>
              </select>
            </label>
            <span className="muted type-label">{script.cues.length} cues</span>
            {folder && <span className="muted editor-folder-name">{folderLabel(workspace.folders, folder.id)}</span>}
            <button ref={moveButton} className="text-action" aria-label="Move to folder" onClick={() => setMoving(true)}>
              <FolderInput size={16} />Move
            </button>
          </div>
          <label className="sr-only" htmlFor="text-description">Description</label>
          <textarea id="text-description" className="editor-description" aria-label="Text description"
            rows={1} placeholder="Add a description…" value={script.description}
            onChange={event => {
              const description = event.target.value
              store.mutate(state => editText(state, script.id, () => ({ description })))
            }} />
        </div>
        <div className="editor-heading-actions" role="group" aria-label="Text actions">
          <button ref={saveButton} className="secondary" onClick={() => void store.saveText(script.id)}
            disabled={store.getSnapshot().status === 'saving'}><Save size={18} />{status === 'saving' ? 'Saving text…' : 'Save text'}</button>
          <button className={`icon-button favourite ${script.favourite ? 'is-favourite' : ''}`} aria-label={script.favourite ? 'Remove favourite' : 'Mark favourite'}
            aria-pressed={script.favourite} onClick={() => store.mutate(state => editText(state, script.id, current => ({ favourite: !current.favourite })))}>
            <Star size={20} fill={script.favourite ? 'currentColor' : 'none'} /></button>
          <LegacyDelivery scriptId={script.id} returnFocus={saveButton} />
          <p className="muted editor-save-state" role="status" data-state={status}>
            {status === 'saved' ? <Check size={16} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
            <span>{status === 'saving' ? 'Saving this text…' : status === 'error' ? 'This text needs attention. Retry Save text, or export and reload if it changed elsewhere.'
              : status === 'dirty' ? 'Unsaved changes to this text' : 'This text is saved to Supabase'}</span>
          </p>
        </div>
      </div>
      <div className="editor-layout">
        <section className="surface cue-editor" aria-labelledby="editor-content-heading">
          <h2 id="editor-content-heading">Your text</h2>
          <label className="sr-only" htmlFor="script-content">Lyrics or script</label>
          <p className="muted editor-content-label">Lyrics or script for your live cues.</p>
          <p id="script-content-help" className="muted">Each new line becomes a cue automatically. Blank lines add a pause. For Live, keep each line within {MAX_CUE_CHARACTERS} characters.</p>
          <p id="script-content-limit" className="sr-only">Counts use Unicode code points, including spaces. Longer lines still save unchanged.</p>
          <textarea id="script-content" className="script-content" aria-describedby="script-content-help script-content-limit"
            aria-invalid={lengthIssues.length > 0}
            aria-errormessage={lengthIssues.length > 0 ? 'script-content-errors' : undefined}
            rows={12} placeholder="Type or paste your text here…"
            value={script.cues.map(cue => cue.text).join('\n')}
            onChange={event => {
              const text = event.target.value
              store.mutate(state => editText(state, script.id, current => ({ cues: cuesFromText(current.cues, text) })))
            }} />
          {lengthIssues.length > 0 && <div id="script-content-errors" className="cue-length-errors error-copy" role="alert">
            <p>Split these lines before opening this text in Live. Nothing has been shortened or removed.</p>
            <ul>{lengthIssues.map(issue => <li key={issue.line}>
              Line {issue.line}: {issue.characters} / {MAX_CUE_CHARACTERS} characters.
            </li>)}</ul>
          </div>}
          <div className="editor-line-options">
          {script.cues.length > 0 && <details className="line-counts" onToggle={event => setShowCounts(event.currentTarget.open)}>
            <summary>Line character counts</summary>
            {showCounts && <ol aria-label="Line character counts">{script.cues.map((cue, index) => {
              const characters = countCueCharacters(cue.text)
              return <li key={cue.id} className={characters > MAX_CUE_CHARACTERS ? 'error-copy' : undefined}>
                Line {index + 1}: {characters} / {MAX_CUE_CHARACTERS}{characters > MAX_CUE_CHARACTERS && ' — split this line'}
              </li>
            })}</ol>}
          </details>}
          {script.cues.length > 0 && <details className="line-timing">
            <summary>Line timing (optional)</summary>
            <p className="muted">Leave empty to use this text's mode defaults.</p>
            {script.cues.map((cue, index) => <div key={cue.id} className="line-timing-row">
              <p className="muted">Line {index + 1}: {cue.text || 'Blank line'}</p>
              {script.textType === 'song'
                ? <NumericField label={`Cue ${index + 1} beats`} optional value={cue.beatOverride ?? null} min={0}
                  apply={value => cueChange(cue.id, { beatOverride: value })} />
                : <NumericField label={`Cue ${index + 1} seconds`} optional value={cue.durationOverrideMs == null ? null : cue.durationOverrideMs / 1000}
                  min={1} max={MAX_DURATION_MS / 1000} apply={value => cueChange(cue.id, { durationOverrideMs: value === null ? null : value * 1000 })} />}
            </div>)}
          </details>}
          </div>
        </section>
        <aside className="editor-inspector" aria-label="Text configuration">
          <TimingSettings script={script} />
        </aside>
      </div>
      {moving && <MoveTextDialog script={script} returnFocus={moveButton} onClose={() => setMoving(false)} />}
    </>
  )
}

export function MoveTextDialog({ script, onClose, returnFocus }: {
  script: StudioScript; onClose(): void; returnFocus: RefObject<HTMLElement | null>
}) {
  const { workspace, store } = useStudio()
  const [folderId, setFolderId] = useState(script.folderId ?? '')
  const [issue, setIssue] = useState('')
  const destination = useRef<HTMLSelectElement>(null)
  useEffect(() => { destination.current?.focus() }, [])
  return <Dialog title="Move text" onClose={onClose} returnFocus={returnFocus}>
    <form onSubmit={event => {
      event.preventDefault()
      if (folderId && !workspace.folders.some(folder => folder.id === folderId)) {
        setIssue('This folder is no longer available. Choose another destination.')
        return
      }
      if (folderId === (script.folderId ?? '')) { onClose(); return }
      if (store.mutate(state => editText(state, script.id, () => ({ folderId: folderId || null })))) onClose()
      else setIssue('This text could not be moved. Your previous folder is unchanged.')
    }}>
      <label className="field">Destination folder<select ref={destination} aria-label="Destination folder" value={folderId} onChange={event => { setFolderId(event.target.value); setIssue('') }}>
        <option value="">No folder</option>
        {workspace.folders.map(folder => <option key={folder.id} value={folder.id}>{folderLabel(workspace.folders, folder.id)}</option>)}
      </select></label>
      {workspace.folders.length === 0 && <p className="muted">Create a folder from the library to organize this text.</p>}
      <p className="muted">Select Move, then Save text to update this text's folder in Supabase.</p>
      {issue && <p role="alert" className="error-copy">{issue}</p>}
      <div className="form-actions">
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="primary">Move</button>
      </div>
    </form>
  </Dialog>
}
