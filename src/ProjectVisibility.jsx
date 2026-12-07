import { useId, useRef, useState } from 'react'
import { maxPostBytes, postVideoTypes } from './communityFeed.js'

const descriptions = {
  private: 'Keep your recordings out of the feed.',
  friends: 'Accepted friends in this browser can watch your recordings in Community.',
  public: 'Publish one recording to Community and For you for anyone on this Dance Replay server.',
}

export const visibilityLabels = { private: 'Private', friends: 'Friends only', public: 'Public' }

export function canPublish(attempt) {
  const file = attempt?.file
  return file?.size > 0 && file.size <= maxPostBytes && postVideoTypes.includes(file.type.split(';')[0])
}

export default function ProjectVisibility({ project, attempts, onSave, ready }) {
  const [selection, setSelection] = useState(project.visibility || 'private')
  const [attemptId, setAttemptId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef(null)
  const title = useId()
  const eligible = attempts.filter(canPublish)
  const current = project.visibility || 'private'
  const publishNew = selection === 'public' && !project.publicPostId
  const selected = eligible.find(attempt => attempt.id === attemptId) || eligible[0]

  async function submit(event) {
    event.preventDefault()
    if (busy || (publishNew && !selected)) return
    setBusy(true)
    setError('')
    try {
      await onSave(selection, selected)
      dialog.current.close()
    } catch (failure) {
      setError(failure.message || 'Could not change visibility. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button type="button" className="secondary" aria-haspopup="dialog" disabled={!ready}
      aria-label={`Visibility: ${visibilityLabels[current]}`} onClick={() => {
        setSelection(current)
        setAttemptId('')
        setError('')
        dialog.current.showModal()
      }}>{visibilityLabels[current]}</button>
    <dialog ref={dialog} className="login-dialog visibility-dialog" aria-labelledby={title} onCancel={event => { if (busy) event.preventDefault() }}>
      <h2 id={title}>Project visibility</h2>
      <p className="feed-dialog-description">Choose who can see this project’s videos in the feed. Review notes and access for invited reviewers are managed in the project.</p>
      <form onSubmit={submit}>
        <fieldset className="visibility-options">
          <legend className="sr-only">Who can watch?</legend>
          {Object.entries(visibilityLabels).map(([value, label]) => <label key={value}>
            <input type="radio" name="visibility" value={value} checked={selection === value}
              disabled={busy} onChange={() => setSelection(value)} />
            <span><strong>{label}</strong><small>{descriptions[value]}</small></span>
          </label>)}
        </fieldset>
        {publishNew && (selected ? <label className="login-field">Recording to publish
          <select value={selected.id} disabled={busy} onChange={event => setAttemptId(event.target.value)}>
            {eligible.map(attempt => <option key={attempt.id} value={attempt.id}>{attempt.name}</option>)}
          </select>
        </label> : <p className="social-muted">Add an MP4 or WebM recording up to 50 MB to publish this project.</p>)}
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || selection === current || (publishNew && !selected)}>{busy ? 'Saving…' : 'Save visibility'}</button>
        <button type="button" className="secondary" onClick={() => dialog.current.close()} disabled={busy}>Cancel</button>
      </form>
    </dialog>
  </>
}
