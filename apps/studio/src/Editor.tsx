import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Save, Star } from 'lucide-react'
import type { Cue } from '@oculyr/shared-types'
import { countCueCharacters, cueLengthIssues, MAX_CUE_CHARACTERS, MAX_DURATION_MS } from '@oculyr/shared-types'
import { EmptyState, NumericField, TextTypeIcon } from './components'
import { useStudio } from './context'
import { cuesFromText, editText, TEXT_TYPE_LABELS } from './model'
import type { StudioScript } from './model'
import { TimingSettings } from './TimingSettings'
import { TextQr } from './TextQr'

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
  const status = store.textStatus(script.id)
  const lengthIssues = useMemo(() => cueLengthIssues(script.cues), [script.cues])
  function cueChange(cueId: string, patch: Partial<Cue>) {
    return store.mutate(state => editText(state, script.id, current => ({
      cues: current.cues.map(cue => cue.id === cueId ? { ...cue, ...patch } : cue),
    })))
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
            {TEXT_TYPE_LABELS[script.textType]} · {script.cues.length} cues</p>
          <p role="status">{status === 'saving' ? 'Saving this text…' : status === 'error' ? 'This text needs attention. Retry Save text, or export and reload if it changed elsewhere.'
            : status === 'dirty' ? 'Unsaved changes to this text' : 'This text is saved to Supabase'}</p>
        </div>
        <div className="editor-heading-actions">
          <button className="secondary" onClick={() => void store.saveText(script.id)}
            disabled={store.getSnapshot().status === 'saving'}><Save size={18} />{status === 'saving' ? 'Saving text…' : 'Save text'}</button>
          <button className={`icon-button favourite ${script.favourite ? 'is-favourite' : ''}`} aria-label={script.favourite ? 'Remove favourite' : 'Mark favourite'}
            aria-pressed={script.favourite} onClick={() => store.mutate(state => editText(state, script.id, current => ({ favourite: !current.favourite })))}>
            <Star size={20} fill={script.favourite ? 'currentColor' : 'none'} /></button>
          <TextQr scriptId={script.id} />
        </div>
      </div>
      <div className="editor-layout">
        <section className="surface cue-editor">
          <h2>Your text</h2>
          <label className="field" htmlFor="script-content">Lyrics or script</label>
          <p id="script-content-help" className="muted">Each new line becomes a cue automatically. Blank lines add a pause.</p>
          <p id="script-content-limit" className="muted">For Live, keep each line within {MAX_CUE_CHARACTERS} characters. Counts use Unicode code points, including spaces. Longer lines still save unchanged.</p>
          <textarea id="script-content" className="script-content" aria-describedby="script-content-help script-content-limit"
            aria-invalid={lengthIssues.length > 0}
            aria-errormessage={lengthIssues.length > 0 ? 'script-content-errors' : undefined}
            rows={18} placeholder="Type or paste your text here…"
            value={script.cues.map(cue => cue.text).join('\n')}
            onChange={event => {
              const text = event.target.value
              store.mutate(state => editText(state, script.id, current => ({ cues: cuesFromText(current.cues, text) })))
            }} />
          {lengthIssues.length > 0 && <div id="script-content-errors" className="cue-length-errors error-copy" role="alert">
            <p>Split these lines before generating a new Live QR code. Nothing has been shortened or removed.</p>
            <ul>{lengthIssues.map(issue => <li key={issue.line}>
              Line {issue.line}: {issue.characters} / {MAX_CUE_CHARACTERS} characters.
            </li>)}</ul>
          </div>}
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
    </>
  )
}
