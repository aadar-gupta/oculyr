import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Copy, Play, Star } from 'lucide-react'
import type { Cue } from '@oculyr/shared-types'
import { MAX_DURATION_MS } from '@oculyr/shared-types'
import { EmptyState, NumericField, TextTypeIcon } from './components'
import { useStudio } from './context'
import { cuesFromText, duplicateText, editText, newId, TEXT_TYPE_LABELS } from './model'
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
  const [preview, setPreview] = useState(false)
  const [titleIssue, setTitleIssue] = useState('')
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
            {TEXT_TYPE_LABELS[script.textType]} · {script.cues.length} cues · {store.kind === 'cloud' ? 'Autosaves to your account' : 'Autosaves in this browser'}</p>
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
          {store.kind === 'cloud' && <Link className="secondary button-link" to="/settings" state={{ sendScriptId: script.id }}>Generate session QR</Link>}
        </div>
      </div>
      <div className="editor-layout">
        <section className="surface cue-editor">
          <h2>Your text</h2>
          <label className="field" htmlFor="script-content">Lyrics or script</label>
          <p id="script-content-help" className="muted">Each new line becomes a cue automatically. Blank lines add a pause.</p>
          <textarea id="script-content" className="script-content" aria-describedby="script-content-help"
            rows={18} placeholder="Type or paste your text here…"
            value={script.cues.map(cue => cue.text).join('\n')}
            onChange={event => {
              const text = event.target.value
              store.mutate(state => editText(state, script.id, current => ({ cues: cuesFromText(current.cues, text) })))
            }} />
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
      {preview && <Preview script={script} onClose={() => setPreview(false)} />}
    </>
  )
}
