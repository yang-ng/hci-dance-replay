import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { demoAttempts, demoNotes, drawDemo } from './demo.js'
import { listLocalUsers, loadReviewConnections, loadPractice, respondToReviewInvitation, saveReviewFeedback, savePractice, sendReviewInvitation, subscribeSocialChanges } from './storage.js'
import PracticeSetup, { Camera, isVideo } from './PracticeSetup.jsx'
import { referenceById, referenceClips } from './reference.js'
import ReferenceFeed from './ReferenceFeed.jsx'
import ProjectVisibility, { canPublish, visibilityLabels } from './ProjectVisibility.jsx'
import { publishCommunityPost, removeCommunityPost } from './communityFeed.js'
import { MessagesDialog, ProfilePage, SocialHeader, useSocial } from './Social.jsx'
import AccountDialog from './AccountDialog.jsx'
import danceIllustration from './assets/rehearsal.jpg'
import './styles.css'

const sampleDancers = ['Sam', 'Riley']
const speeds = [0.5, 0.75, 1, 1.5]
const modes = {
  Solo: ['You'],
  Partner: ['You', 'Partner'],
  Group: ['You', 'Dancer 2', 'Dancer 3'],
}
const sampleProject = { id: 'sample', name: 'Partner cue practice', mode: 'Partner', demo: true }
const demoPractice = { projects: [sampleProject], attempts: demoAttempts, notes: demoNotes }
const emptyPractice = { projects: [], attempts: [], notes: [] }

function restorePractice(saved) {
  if (saved.projects) return saved
  const uploads = saved.attempts.filter(attempt => !attempt.demo)
  if (!uploads.length) return { ...saved, projects: [sampleProject] }
  const previousProject = { id: 'previous', name: 'Your practice', mode: 'Partner', dancers: sampleDancers }
  return {
    ...saved,
    projects: [sampleProject, previousProject],
    attempts: saved.attempts.map(attempt => attempt.demo ? attempt : { ...attempt, projectId: previousProject.id }),
  }
}

function dancerColor(person) {
  if (person === 'Sam' || person === 'You') return 'sam'
  if (person === 'Dancer 3') return 'third'
  return 'riley'
}

const icons = {
  logo: <>
    <circle cx="13.5" cy="4.5" r="2.1" fill="currentColor" stroke="none" />
    <path d="m12.5 8-2 6m2-6-5 2-2-3m7 1 4.5 1.5 3-3.5M10.5 14l-4 3.5-1 3m5-6.5 5 2.5-1 4" />
    <path d="m3 10 1 2m15 3 2-1" />
  </>,
  play: <path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none" />,
  pause: <><path d="M9 5v14M15 5v14" strokeWidth="3" /></>,
  back: <><path d="M5 5v14m13-13-9 6 9 6z" /></>,
  forward: <><path d="M19 5v14M6 6l9 6-9 6z" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  upload: <path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4" />,
  camera: <><rect x="3" y="6" width="18" height="15" rx="2" /><path d="m8 6 1-3h6l1 3" /><circle cx="12" cy="13" r="3" /></>,
  film: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 5v14M17 5v14M3 10h4m10 0h4M3 14h4m10 0h4" /></>,
  review: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8m-4-4v4m-2-13 5 3-5 3z" /></>,
  cues: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2.5" fill="var(--icon-bg, white)" /><circle cx="15" cy="17" r="2.5" fill="var(--icon-bg, white)" /></>,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  heart: <path d="M20.8 8.6c0 4.3-8.8 9.3-8.8 9.3s-8.8-5-8.8-9.3a4.6 4.6 0 0 1 8.8-1.8 4.6 4.6 0 0 1 8.8 1.8Z" />,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
  bookmark: <path d="M6 4h12v16l-6-4-6 4Z" />,
  comment: <path d="M20 11a7 7 0 0 1-7 7H7l-4 3 1-6a7 7 0 0 1-1-4 7 7 0 0 1 7-7h3a7 7 0 0 1 7 7Z" />,
  summary: <path d="M5 20V11M12 20V4M19 20v-6" />,
  check: <path d="m5 12 5 5 9-10" />,
  loop: <path d="m16 2 4 4-4 4M4 11V9a3 3 0 0 1 3-3h13M8 22l-4-4 4-4m12-1v2a3 3 0 0 1-3 3H4" />,
}

function Icon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>
}

function timestamp(time) {
  const seconds = Math.floor(time)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const outcomes = [
  { id: 'aligned', label: 'Aligned' },
  { id: 'different', label: 'Different' },
]

// Self-review and Coach review save notes but don't generate a scored summary.
function hasScoredSummary(project) {
  return project.reviewMode !== 'self' && project.reviewMode !== 'coach'
}

// Only cues with a recorded outcome count toward the percentage.
function cueStats(notes) {
  const reviewed = notes.filter(note => note.outcome)
  const aligned = reviewed.filter(note => note.outcome === 'aligned').length
  return { total: notes.length, reviewed: reviewed.length, aligned, different: reviewed.length - aligned }
}

function alignedPercent(stats) {
  return stats.reviewed ? Math.round(stats.aligned / stats.reviewed * 100) : null
}

function OutcomePicker({ note, onChange }) {
  return <div className="outcome-picker" role="group" aria-label={`Outcome for ${note.dancer}'s cue at ${timestamp(note.time)}`}>
    {outcomes.map(item => <button key={item.id} type="button" className={`outcome ${item.id}`} aria-pressed={note.outcome === item.id}
      onClick={() => onChange(note.outcome === item.id ? null : item.id)}>
      {note.outcome === item.id && <Icon name="check" size={14} />}{item.label}
    </button>)}
  </div>
}

function DancerLabel({ person }) {
  return <span className="dancer-label"><span className={`dot ${dancerColor(person)}`} />{person}</span>
}

function TimelineComments({ notes, duration, onJump }) {
  const [selectedId, setSelectedId] = useState(null)
  const selected = notes.find(note => note.id === selectedId)
  const rowEnds = []
  const markers = [...notes].sort((first, second) => first.time - second.time).map(note => {
    const position = Math.max(0, Math.min(100, note.time / duration * 100))
    const availableRow = rowEnds.findIndex(end => position - end >= 12)
    const row = availableRow < 0 ? rowEnds.length : availableRow
    rowEnds[row] = position
    return { note, position, row }
  })

  return <>
    <div className="timeline-comments" aria-label="Timeline comments" role="group" style={{ '--rows': rowEnds.length }}>
      {markers.map(({ note, position, row }) => <button key={note.id} type="button" className="timeline-comment"
        style={{ '--position': `${position}%`, '--row': row }}
        aria-label={`View comment at ${timestamp(note.time)}`} aria-pressed={selectedId === note.id}
        onClick={() => {
          setSelectedId(selectedId === note.id ? null : note.id)
          onJump(note.time)
        }}>
        <Icon name="comment" size={16} />
      </button>)}
    </div>
    {selected && <div className="note timeline-comment-text" role="status">
      <strong>{timestamp(selected.time)} · {selected.authorName || selected.coachName || selected.dancer}</strong>
      <p>{selected.text}</p>
    </div>}
  </>
}

function Player({ attempt, notes = [], seek, onTime, onDuration, loop, shortcuts = false, transportAction, showCaption = true }) {
  const timelineId = useId()
  const video = useRef(null)
  const canvas = useRef(null)
  const [time, setTime] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [duration, setDuration] = useState(attempt.duration || 0)
  const [url, setUrl] = useState('')
  const clip = referenceById(attempt.referenceId)
  const videoUrl = url || clip?.src
  const [error, setError] = useState('')
  const position = useRef(0)

  useEffect(() => {
    if (!attempt.file) return
    const nextUrl = URL.createObjectURL(attempt.file)
    setUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [attempt.file])

  useEffect(() => {
    if (video.current) video.current.playbackRate = speed
  }, [speed, videoUrl])

  useEffect(() => {
    if (attempt.demo && canvas.current) drawDemo(canvas.current, time, attempt.id === 'demo-2')
  }, [attempt.demo, attempt.id, time])

  function move(next) {
    const bounded = Math.max(0, Math.min(next, duration))
    position.current = bounded
    if (video.current) video.current.currentTime = bounded
    setTime(bounded)
    onTime?.(bounded)
  }

  useEffect(() => {
    if (!seek) return
    if (seek.pause) {
      video.current?.pause()
      setPlaying(false)
    }
    move(seek.time)
  }, [seek, duration])

  useEffect(() => {
    if (!attempt.demo || !playing) return
    let request
    let previous
    function tick(now) {
      let next = position.current + (previous === undefined ? 0 : (now - previous) * speed / 1000)
      previous = now
      if (loop && next >= loop.end) next = loop.start
      move(next)
      if (next < duration) request = requestAnimationFrame(tick)
      else setPlaying(false)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [attempt.demo, playing, speed, duration, loop])

  function toggle() {
    if (attempt.demo) {
      if (!playing && position.current >= duration) move(loop?.start ?? 0)
      setPlaying(!playing)
    } else if (video.current?.paused) {
      video.current.play().catch(() => setError('Playback could not start. Try a video that plays in this browser.'))
    } else {
      video.current?.pause()
    }
  }

  function updateVideoTime(event) {
    const element = event.currentTarget
    if (loop && !element.paused && element.currentTime >= loop.end) element.currentTime = loop.start
    setTime(element.currentTime)
    onTime?.(element.currentTime)
  }

  const controls = useRef(null)
  useEffect(() => { controls.current = { toggle, move, now: () => attempt.demo ? position.current : video.current?.currentTime ?? 0 } })
  useEffect(() => {
    if (!shortcuts) return
    function onKey(event) {
      const target = event.target
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return
      if (target.closest?.('input, textarea, select, [contenteditable=true]')) return
      const { toggle: play, move: seekTo, now } = controls.current
      if (event.key === ' ' || event.key === 'k') {
        if (target.closest?.('button') && event.key === ' ') return
        event.preventDefault()
        play()
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        const step = event.shiftKey ? 1 : 1 / 30
        seekTo(now() + (event.key === 'ArrowLeft' ? -step : step))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shortcuts])

  return (
    <section className="player" aria-label={`Video player for ${attempt.name}`}>
      <div className="stage">
        {attempt.demo ? <canvas ref={canvas} width="768" height="432" aria-label="Animated sample of two dancers practicing a cue" role="img" /> :
          <video ref={video} src={videoUrl} poster={clip?.poster} playsInline preload="metadata" onTimeUpdate={updateVideoTime}
            onLoadedMetadata={event => {
              const seconds = event.currentTarget.duration
              if (!Number.isFinite(seconds)) return
              setDuration(seconds)
              onDuration?.(seconds)
            }}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
            onError={() => setError('This video could not be opened. Try another video file.')} />}
        {showCaption && <div className="stage-caption">{attempt.demo ? 'Sample replay' : attempt.name}</div>}
        {attempt.demo && <div className="stage-legend">{sampleDancers.map(person => <DancerLabel key={person} person={person} />)}</div>}
        {!error && <button className={`stage-play${playing ? ' stage-pause' : ''}`} type="button"
          onClick={toggle} aria-label={`${playing ? 'Pause' : 'Play'} ${attempt.name}`}>
          <Icon name={playing ? 'pause' : 'play'} size={25} />
        </button>}
        {error && <p className="player-error" role="alert">{error}</p>}
      </div>
      <div className="transport">
        <label className="speed">Speed <select aria-label="Playback speed" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
          {speeds.map(value => <option key={value} value={value}>{value}×</option>)}
        </select></label>
        {transportAction}
      </div>
      <div className="timeline">
        <label className="sr-only" htmlFor={timelineId}>Scrub {attempt.name}</label>
        <div className="timeline-track">
        <input id={timelineId} className="scrubber" style={{ '--played': `${duration ? time / duration * 100 : 0}%` }} type="range"
          min="0" max={duration || 1} step="0.01" disabled={!duration} value={time}
          aria-valuetext={`${timestamp(time)} of ${timestamp(duration)}`}
          onChange={event => move(Number(event.target.value))} />
        {duration > 0 && loop && <div className="timeline-markers" aria-hidden="true">
          <span className="loop-range" style={{ left: `${loop.start / duration * 100}%`, width: `${(loop.end - loop.start) / duration * 100}%` }} />
        </div>}
        </div>
        <div className="timeline-ends" aria-hidden="true"><span>{timestamp(time)}</span><span>{timestamp(duration)}</span></div>
        {duration > 0 && notes.length > 0 && <TimelineComments notes={notes} duration={duration} onJump={next => {
          video.current?.pause()
          setPlaying(false)
          move(next)
        }} />}
      </div>
    </section>
  )
}

function NoteForm({ dancer, time, draft, onSave, onClose, showCueTypes }) {
  return <form className="note-form" onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const text = data.get('text').trim()
    if (text) onSave(showCueTypes ? { type: data.get('type'), text } : { text })
  }}>
    <div className="note-form-heading"><strong>{draft ? 'Edit cue' : `Add cue at ${timestamp(time)}`}</strong><DancerLabel person={dancer} /></div>
    {showCueTypes && <label>Cue type<select name="type" defaultValue={draft?.type || 'Invitation'}>{['Invitation', 'Response', 'Closing', 'Other'].map(type => <option key={type}>{type}</option>)}</select></label>}
    <label>What did you notice?<textarea autoFocus required maxLength={280} name="text" defaultValue={draft?.text} rows="3" /></label>
    <div className="form-actions"><button className="secondary" type="button" onClick={onClose}>Cancel</button><button className="primary" type="submit">Save cue</button></div>
  </form>
}

function ReviewInvitation({ project, profile }) {
  const groupReview = project.mode === 'Group'
  const partner = project.mode === 'Partner'
  const [method, setMethod] = useState('email')
  function openInvitation(event) {
    event.preventDefault()
    const email = new FormData(event.currentTarget).get('email').trim()
    const subject = encodeURIComponent(groupReview ? 'You’re invited to a group review on Dance Replay' : partner ? 'You’re invited to a partner review on Dance Replay' : 'You’re invited to coach on Dance Replay')
    const body = encodeURIComponent(groupReview ? `Hi! Join me on Dance Replay to review “${project.name}” with our group.` : partner ? `Hi!

I’d love to invite you to review “${project.name}” with me on Dance Replay. Let’s watch our practice and share feedback as dance partners.

Thanks!` : `Hi!

I’d love to invite you to coach me on a dance! Please download and use Dance Replay, an app for watching dance recordings and leaving feedback.

Thanks!`)
    const recipient = encodeURIComponent(email).replace('%40', '@')
    window.location.href = `mailto:${recipient}?subject=${subject}&body=${body}`
  }

  return <details style={{ marginTop: 8 }}>
    <summary>{groupReview ? 'Invite a group member' : partner ? 'Invite a partner' : 'Invite a coach'}</summary>
    {profile && <div className="person-switch" role="group" aria-label="Invitation method">
      <button type="button" className={method === 'email' ? 'selected' : ''} aria-pressed={method === 'email'}
        onClick={() => setMethod('email')}>Email</button>
      <button type="button" className={method === 'account' ? 'selected' : ''} aria-pressed={method === 'account'}
        onClick={() => setMethod('account')}>Existing user</button>
    </div>}
    {method === 'account' ? <ReviewAccountInvitation project={project} profile={profile} /> :
      <form className="note-form" onSubmit={openInvitation}>
        <label className="login-field">{groupReview ? 'Group member’s email' : partner ? 'Partner’s email' : 'Coach’s email'}
          <input type="email" name="email" autoComplete="off" required />
        </label>
        <button type="submit" className="secondary">Open invitation draft</button>
      </form>}
  </details>
}

function ReviewAccountInvitation({ project, profile }) {
  const listId = useId()
  const [users, setUsers] = useState(null)
  const [query, setQuery] = useState('')
  const [recipient, setRecipient] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const search = query.trim().toLowerCase()
  const matches = search && users ? users.filter(user => user.username.toLowerCase().startsWith(search)) : []
  const expanded = searchOpen && matches.length > 0

  function chooseUser(user) {
    setRecipient(user)
    setQuery(user.username)
    setSearchOpen(false)
    setHighlight(-1)
    setMessage('')
  }

  function handleSearchKey(event) {
    if (event.key === 'Escape' && searchOpen) {
      event.preventDefault()
      event.stopPropagation()
      setSearchOpen(false)
      setHighlight(-1)
    } else if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      setSearchOpen(true)
      setHighlight(index => {
        if (!searchOpen || index < 0) return event.key === 'ArrowDown' ? 0 : matches.length - 1
        return Math.min(matches.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))
      })
    } else if (expanded && event.key === 'Enter') {
      event.preventDefault()
      if (matches[highlight]) chooseUser(matches[highlight])
    }
  }

  useEffect(() => {
    let active = true
    listLocalUsers().then(accounts => {
      if (active) setUsers(accounts.filter(user => user.id !== profile.id))
    }).catch(() => {
      if (active) setError('Could not load existing users. Try reopening this option.')
    })
    return () => { active = false }
  }, [profile.id])

  useEffect(() => {
    if (expanded && highlight >= 0) {
      document.getElementById(`${listId}-${highlight}`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [expanded, highlight, listId])

  async function submit(event) {
    event.preventDefault()
    if (!recipient || sending) return
    setSending(true)
    setMessage('')
    setError('')
    try {
      await sendReviewInvitation({ sender: profile, recipient, project })
      setRecipient(null)
      setMessage(`Invitation sent to ${recipient.username}.`)
    } catch {
      setError('Could not send the invitation. Try again.')
    } finally {
      setSending(false)
    }
  }

  return <form className="note-form" onSubmit={submit}>
    <div className="coach-user-search">
      <label className="login-field">Search by username
        <input type="text" role="combobox" aria-autocomplete="list" aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded && matches[highlight] ? `${listId}-${highlight}` : undefined}
          autoComplete="off" autoCapitalize="none" spellCheck={false} value={query} disabled={sending}
          onFocus={() => setSearchOpen(true)} onBlur={() => { setSearchOpen(false); setHighlight(-1) }}
          onKeyDown={handleSearchKey} onChange={event => {
            setQuery(event.target.value)
            setRecipient(null)
            setSearchOpen(true)
            setHighlight(-1)
            setMessage('')
          }} />
      </label>
      {expanded && <ul id={listId} className="coach-user-results" role="listbox" aria-label="Matching usernames">
        {matches.map((user, index) => <li key={user.id} id={`${listId}-${index}`} role="option" aria-selected={index === highlight}
          onPointerDown={event => event.preventDefault()} onClick={() => chooseUser(user)}>{user.username}</li>)}
      </ul>}
      {searchOpen && search && users && !matches.length && <p role="status">No such users</p>}
      {searchOpen && search && !users && !error && <p role="status">Loading users…</p>}
    </div>
    <button className="secondary" type="submit" disabled={!recipient || sending}>Send invitation</button>
    {message && <p role="status">{message}</p>}
    {error && <p className="login-error" role="alert">{error}</p>}
  </form>
}

const emptyReviewConnections = { pending: [], outgoing: [], shared: [], feedback: {} }

function ReviewInbox({ id, title, invitations, onRespond, error, ready }) {
  const titleId = useId()
  const [responding, setResponding] = useState(null)
  const [responseError, setResponseError] = useState('')

  async function respond(invite, status) {
    setResponding(invite.id)
    setResponseError('')
    try {
      await onRespond(invite, status)
    } catch (failure) {
      setResponseError(failure.message || 'Could not update the invitation. Try again.')
    } finally {
      setResponding(null)
    }
  }

  if (!invitations.length && !error && !responseError) return null
  return <section id={id} className="card summary-section" aria-labelledby={titleId} tabIndex={-1}>
    <h2 id={titleId}>{title}</h2>
    {(responseError || error) && <p role="alert">{responseError || error}</p>}
    <ul className="moment-list">
      {invitations.map(invite => <li className="moment" key={invite.id}>
        <p><strong>{invite.senderName}</strong> invited you to {invite.role === 'partner' ? 'join' : 'review'} <strong>{invite.projectName}</strong>{invite.role === 'partner' ? ' as a partner' : ' together'}.</p>
        <div className="form-actions">
          <button className="secondary" type="button" disabled={!ready || !!responding} onClick={() => respond(invite, 'ignored')}>Ignore</button>
          <button className="primary" type="button" disabled={!ready || !!responding} onClick={() => respond(invite, 'accepted')}>Accept</button>
        </div>
      </li>)}
    </ul>
  </section>
}

function CueReview({ notes, people, dancer, time, onDancer, onJump, onSave, onDelete, sharedProject, profile, collaborators, showCueTypes }) {
  const [form, setForm] = useState(null)
  const groupReview = sharedProject?.mode === 'Group'
  const partner = sharedProject?.mode === 'Partner'
  return <aside className="notes card">
    <div className="notes-header">
      <div className="notes-title"><span className="note-icon"><Icon name="comment" size={17} /></span><h2>{sharedProject ? (groupReview ? 'Group feedback' : partner ? 'Partner feedback' : 'Coach feedback') : 'Cue notes'}</h2></div>
      {sharedProject ? <>
        {sharedProject.reviewInvite ? <p>{groupReview || partner ? 'Reviewing with' : 'Coaching for'} <strong>{sharedProject.reviewInvite.senderName}</strong></p> : <>
          {collaborators.length > 0 && <p><strong>{groupReview ? 'Members' : partner ? 'Partner' : 'Coach'}:</strong> {collaborators.map(item => item.recipientName).join(', ')}</p>}
          <ReviewInvitation project={sharedProject} profile={profile} />
        </>}
      </> : <div className="person-switch" aria-label="Who is reviewing">{people.map(person =>
        <button className={person === dancer ? 'selected' : ''} key={person} type="button" aria-pressed={person === dancer} onClick={() => { onDancer(person); setForm(null) }}><DancerLabel person={person} /></button>
      )}</div>}
      {!form && <button className="primary add-cue" type="button" onClick={() => setForm({ time })}><Icon name="plus" size={16} /> Add cue at {timestamp(time)}</button>}
    </div>
    <div className="notes-body">
      {form && <NoteForm key={form.draft?.id || 'new'} dancer={dancer} time={form.time} draft={form.draft} showCueTypes={showCueTypes} onClose={() => setForm(null)} onSave={values => {
        onSave({ ...form.draft, ...values, time: form.time, id: form.draft?.id || crypto.randomUUID() })
        setForm(null)
      }} />}
      <div className="notes-meta"><span>{sharedProject ? 'Reviews' : `${dancer}’s review`}</span><span>{notes.length} {notes.length === 1 ? 'cue' : 'cues'}</span></div>
      {notes.map(note => {
        const author = note.authorName || note.coachName || ((note.sharedWithCoaches || note.sharedWithPartner || note.sharedWithGroup) ? profile?.username : null)
        return <article className={`note ${Math.abs(note.time - time) < 0.75 ? 'current' : ''}`} key={note.id}>
          <div className="note-top"><button className="note-time" type="button" onClick={() => onJump(note.time)} aria-label={`Jump to ${timestamp(note.time)} ${showCueTypes && note.type ? note.type.toLowerCase() + ' ' : ''}cue`}><Icon name="play" size={14} />{timestamp(note.time)}</button>{showCueTypes && <span>{note.type}</span>}</div>
          <p>{author && <strong>{author}: </strong>}{note.text}</p>
          {!note.readOnly && <div className="note-actions"><button type="button" aria-label={`Edit cue at ${timestamp(note.time)}`} onClick={() => setForm({ draft: note, time: note.time })}>Edit</button><button type="button" aria-label={`Delete cue at ${timestamp(note.time)}`} onClick={() => { onDelete(note.id); if (form?.draft?.id === note.id) setForm(null) }}>Delete</button></div>}
        </article>
      })}
      {notes.length === 0 && !form && <p className="empty">No cues yet.</p>}
    </div>
  </aside>
}

function CueComparison({ attempt, notes, people, showOutcomes, onOutcome }) {
  const [cueIds, setCueIds] = useState({})
  const [secondDancer, setSecondDancer] = useState(people[1] || people[0])
  const [seek, setSeek] = useState(null)
  const [loop, setLoop] = useState(null)
  const participants = [people[0], secondDancer]
  const picked = participants.map((person, index) => {
    const options = notes.filter(note => note.dancer === person)
    return options.find(note => note.id === cueIds[index]) || options[person === participants[0] && index === 1 ? 1 : 0]
  })
  const bothSelected = picked.every(Boolean)
  const start = bothSelected ? Math.min(...picked.map(note => note.time)) : 0
  const end = bothSelected ? Math.max(...picked.map(note => note.time)) : 0
  const jump = time => setSeek({ time })
  return <div className="compare-layout">
    <div className="card video-card"><Player key={attempt.id} attempt={attempt} notes={notes} seek={seek} loop={loop} /></div>
    <aside className="card compare-panel">
      <h2>Compare cues</h2>
      {participants.map((person, index) => {
        const note = picked[index]
        const options = notes.filter(item => item.dancer === person)
        return <div className="comparison-note" key={index}>
          {index === 1 && people.length > 2 ? <select aria-label="Second dancer" value={person} onChange={event => {
            setSecondDancer(event.target.value)
            setLoop(null)
          }}>{people.slice(1).map(dancer => <option key={dancer}>{dancer}</option>)}</select> : <DancerLabel person={person} />}
          {options.length > 0 ? <>
            <select aria-label={`${index === 0 ? 'First' : 'Second'} cue for ${person}`} value={note?.id || ''} onChange={event => {
              setCueIds({ ...cueIds, [index]: event.target.value })
              setLoop(null)
            }}>
              {!note && <option value="" disabled>Choose a cue</option>}
              {options.map(item => <option value={item.id} key={item.id}>{timestamp(item.time)}{item.type && ` · ${item.type}`}</option>)}
            </select>
            {note && <>
              <p>{note.text}</p>
              <button className="text-button" type="button" onClick={() => { setLoop(null); jump(note.time) }}>Jump to cue <Icon name="arrow" size={15} /></button>
              {showOutcomes && <div className="comparison-outcome"><OutcomePicker note={note} onChange={outcome => onOutcome(note, outcome)} /></div>}
            </>}
          </> : <p>No cues yet.</p>}
        </div>
      })}
      {bothSelected && <div className="comparison-result">
        <strong>{(end - start).toFixed(1)}s apart</strong>
        {end > start && <button className="secondary" type="button" aria-pressed={Boolean(loop)} onClick={() => {
          if (loop) setLoop(null)
          else { setLoop({ start, end }); jump(start) }
        }}><Icon name="loop" size={16} />{loop ? 'Stop looping' : 'Loop between cues'}</button>}
      </div>}
    </aside>
  </div>
}

function MetricCard({ title, stats }) {
  const value = alignedPercent(stats)
  return <article className="card metric">
    <h3>{title}</h3>
    {value === null ? <p className="metric-empty">No cues reviewed yet</p> : <>
      <p className="metric-value">{value}%<span> aligned</span></p>
      <p className="metric-detail">{stats.aligned} of {stats.reviewed} reviewed · <strong className={stats.different ? 'has-misunderstanding' : ''}>{stats.different} {stats.different === 1 ? 'misunderstanding' : 'misunderstandings'}</strong></p>
    </>}
    {stats.total > stats.reviewed && <p className="metric-detail">{stats.total - stats.reviewed} not reviewed</p>}
  </article>
}

const cueTypes = ['Invitation', 'Response', 'Closing', 'Other']

function AiReviewSummary({ source, enoughComments, feedback, onSave, partner }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(null)

  useEffect(() => () => {
    pending.current?.abort()
    pending.current = null
  }, [])

  async function summarize() {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setError('')
    try {
      const endpoint = new URL(partner ? 'api/partner-summary' : 'api/group-summary', window.location.origin + import.meta.env.BASE_URL)
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: source,
        signal: request.signal,
      })
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('The AI summary server is unavailable.')
      }
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not summarize these comments.')
      if (!request.signal.aborted) onSave({ source, result })
    } catch (failure) {
      if (!request.signal.aborted) setError(failure.message || 'Could not summarize these comments.')
    } finally {
      if (pending.current === request) {
        pending.current = null
        setBusy(false)
      }
    }
  }

  const commentPrompt = partner
    ? 'Leave more comments with your partner to get a summary.'
    : 'Leave more comments with your group to get a summary.'
  return <section className="card summary-section" aria-labelledby="ai-review-summary-title">
    <h2 id="ai-review-summary-title">AI summary</h2>
    {enoughComments && <p>Sends review comments to Gemini for analysis.</p>}
    <div className="form-actions">
      <button className="primary" type="button" disabled={busy || !enoughComments} onClick={summarize}>
        {busy ? 'Summarizing…' : 'Get AI summary'}
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    {feedback && <div role="status">
      <p>{feedback.summary === 'Not enough information to summarize.' ? commentPrompt : feedback.summary}</p>
      {feedback.observations.length > 0 && <ul className="moment-list">
        {feedback.observations.map((item, index) => <li className="moment" key={index}><p>{item.text}</p></li>)}
      </ul>}
    </div>}
    {!enoughComments && <p>{commentPrompt}</p>}
  </section>
}

function ReviewSummary({ project, attempt, attempts, notes, allNotes, onReview, onOutcome, onSaveSummary, sharedNotes }) {
  const scored = hasScoredSummary(project)
  const types = project.mode === 'Solo' ? [] : cueTypes.filter(type => notes.some(note => note.type === type))
  const partner = project.mode === 'Partner'
  const owner = projectDancers(project)[0]
  const authorLabels = new Map()
  const commentGroups = attempts.map((item, index) => sharedNotes.filter(note =>
    note.attempt === item.id && note.text?.trim()
  ).map(note => {
    const author = note.readOnly ? note.authorName : null
    if (!authorLabels.has(author)) authorLabels.set(author, authorLabels.size + 1)
    return {
      attempt: index + 1,
      time: note.time,
      dancer: partner ? (author || note.dancer !== owner ? 'Dancer B' : 'Dancer A') : `Dancer ${authorLabels.get(author)}`,
      text: note.text,
    }
  }))
  const source = JSON.stringify(commentGroups.flat())
  const enoughComments = commentGroups.some(comments => new Set(comments.map(note => note.dancer)).size >= 2)
  const aiSummary = <AiReviewSummary key={source} source={source} enoughComments={enoughComments} partner={partner}
    feedback={project.partnerAiSummary?.source === source ? project.partnerAiSummary.result : null}
    onSave={onSaveSummary} />
  if (partner || !attempt) return aiSummary

  return <div className="summary-layout">
    {aiSummary}
    {scored && <section className="summary-metrics" aria-label={`Cue outcomes for ${attempt.name}`}>
      <MetricCard title="All cues" stats={cueStats(notes)} />
      {types.map(type => <MetricCard key={type} title={`${type} cues`} stats={cueStats(notes.filter(note => note.type === type))} />)}
    </section>}

    <section className="card summary-section">
      <h2>Reviewed moments</h2>
      {notes.length === 0 ? <p className="empty">No cues on this attempt yet.</p> :
        <ol className="moment-list">{notes.map(note => <li key={note.id} className="moment">
          <div className="moment-meta"><span className="note-time static">{timestamp(note.time)}</span><DancerLabel person={note.dancer} />{project.mode !== 'Solo' && <span className="moment-type">{note.type}</span>}</div>
          <p>{note.text}</p>
          <div className="moment-actions">
            {scored && <OutcomePicker note={note} onChange={outcome => onOutcome(note, outcome)} />}
            <button className="text-button" type="button" onClick={() => onReview(note)}>Review moment <Icon name="arrow" size={15} /></button>
          </div>
        </li>)}</ol>}
    </section>

    {scored && attempts.length > 1 && <section className="card summary-section">
      <h2>Across attempts</h2>
      <table className="attempt-table">
        <thead><tr><th scope="col">Attempt</th><th scope="col">Cues</th><th scope="col">Reviewed</th><th scope="col">Aligned</th></tr></thead>
        <tbody>{attempts.map(item => {
          const stats = cueStats(allNotes.filter(note => note.attempt === item.id))
          const value = alignedPercent(stats)
          return <tr key={item.id} className={item.id === attempt.id ? 'current' : ''}>
            <th scope="row">{item.name}{item.id === attempt.id && <span className="sr-only"> (current)</span>}</th>
            <td>{stats.total}</td><td>{stats.reviewed}</td><td>{value === null ? '—' : `${value}%`}</td>
          </tr>
        })}</tbody>
      </table>
    </section>}
  </div>
}

const views = [
  { id: 'review', icon: 'review', label: 'Private review' },
  { id: 'cues', icon: 'cues', label: 'Compare cues' },
  { id: 'reference', icon: 'film', label: 'Compare reference' },
  { id: 'summary', icon: 'summary', label: 'Summary' },
]

function ReferencePlayer({ clip, transportAction }) {
  return <Player key={clip.id} attempt={{ id: clip.id, name: clip.name, referenceId: clip.id, duration: clip.duration }}
    transportAction={transportAction} />
}

function ReferenceLibrary({ onRecreate, onLogIn, onViewMore, onPost, ready }) {
  const [clip, setClip] = useState(null)
  const dialog = useRef(null)

  return <section className="reference-library" aria-labelledby="reference-title">
    <div className="project-bar">
      <h2 id="reference-title">Trending videos</h2>
      <div className="reference-library-actions">
        <button type="button" className="text-button view-more-clips" onClick={onViewMore}>View more</button>
        {onPost && <button type="button" className="primary" onClick={onPost}><Icon name="plus" size={17} /> Post video</button>}
      </div>
    </div>
    <div className="project-grid" aria-live="polite">
      {referenceClips.slice(0, 3).map(item => <article className="reference-card" key={item.id}>
        <button type="button" className="reference-play" aria-label={`Open ${item.name}`} aria-haspopup="dialog" onClick={() => {
          setClip(item)
          dialog.current.showModal()
        }}>
          <img src={item.poster} alt="" loading="lazy" />
          <span className="reference-play-icon"><Icon name="play" size={21} /></span>
          <span className="reference-duration">{timestamp(item.duration)}</span>
        </button>
        <div className="reference-details">
          <h3>{item.name}</h3><p>{item.style}</p>
          {onRecreate && <button type="button" className="secondary" aria-haspopup="dialog" aria-label={`Recreate ${item.name}`}
            disabled={!ready} onClick={() => onRecreate(item)}>Recreate</button>}
        </div>
      </article>)}
    </div>
    <dialog ref={dialog} className="create-dialog reference-dialog" aria-labelledby="reference-clip-title" onClose={() => setClip(null)}>
      <h2 id="reference-clip-title">{clip?.name}</h2>
      <button className="login-close" type="button" aria-label="Close reference clip" onClick={() => dialog.current.close()}>×</button>
      {clip && <>
        <ReferencePlayer clip={clip} transportAction={(onRecreate || onLogIn) && (
          <button type="button" className="secondary" aria-haspopup="dialog" disabled={Boolean(onRecreate) && !ready} onClick={() => {
            dialog.current.close()
            if (onRecreate) onRecreate(clip)
            else onLogIn()
          }}>{onRecreate ? 'Recreate' : 'Recreate by logging in'}</button>
        )} />
        <p className="reference-credit">Video by <a href={clip.source} target="_blank" rel="noreferrer">{clip.credit} on Pexels</a></p>
      </>}
    </dialog>
  </section>
}

function finiteDuration(seconds) {
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0
}

function useAttemptUrl(attempt) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!attempt.file) return
    const nextUrl = URL.createObjectURL(attempt.file)
    setUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [attempt.file])
  return attempt.file ? url : referenceById(attempt.referenceId)?.src || ''
}

const maxFeedbackClipBytes = 50 * 1024 * 1024

async function addFeedbackClip(form, field, file, url, signal) {
  if (file) {
    if (file.size > maxFeedbackClipBytes) throw new Error('Choose videos under 50 MB each.')
    form.append(field, file)
    return
  }
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Could not read one of the videos.')
  const clip = await response.blob()
  if (clip.size > maxFeedbackClipBytes) throw new Error('Choose videos under 50 MB each.')
  const filename = new URL(url, window.location.href).pathname.split('/').at(-1)
  form.append(field, clip, filename)
}

function ReferenceFeedback({ attempt, practiceUrl, referenceFile, referenceUrl, offsets, span, feedback, onSave, onJump }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const activeRequest = useRef(null)

  useEffect(() => () => {
    activeRequest.current?.abort()
    activeRequest.current = null
  }, [])

  async function getFeedback() {
    if (activeRequest.current) return
    const controller = new AbortController()
    activeRequest.current = controller
    const { signal } = controller
    setBusy(true)
    setError('')
    try {
      const form = new FormData()
      form.set('practiceStart', String(offsets.practice))
      form.set('referenceStart', String(offsets.reference))
      await Promise.all([
        addFeedbackClip(form, 'practice', attempt.file, practiceUrl, signal),
        addFeedbackClip(form, 'reference', referenceFile, referenceUrl, signal),
      ])
      const endpoint = new URL('api/reference-feedback', window.location.origin + import.meta.env.BASE_URL)
      const response = await fetch(endpoint, { method: 'POST', body: form, signal })
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('The AI feedback server is unavailable.')
      }
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not get AI feedback.')
      if (!signal.aborted) onSave(result)
    } catch (failure) {
      if (!signal.aborted) setError(failure.message || 'Could not get AI feedback.')
      controller.abort()
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null
        setBusy(false)
      }
    }
  }

  function cancelFeedback() {
    activeRequest.current?.abort()
    activeRequest.current = null
    setBusy(false)
  }

  return <section className="card summary-section" aria-labelledby="reference-feedback-title">
    <h2 id="reference-feedback-title">AI feedback</h2>
    <p>Sends both videos to Gemini for analysis.</p>
    <div className="form-actions">
      {busy && <button className="secondary" type="button" onClick={cancelFeedback}>Cancel</button>}
      <button className="primary" type="button" disabled={busy} onClick={getFeedback}>
        {busy ? 'Analyzing videos…' : 'Get AI feedback'}
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    {feedback && <div role="status">
      <p>{feedback.summary}</p>
      {feedback.observations.length > 0 && <ul className="moment-list">
        {feedback.observations.map((item, index) => {
          const time = item.practiceTime === null ? null : item.practiceTime - offsets.practice
          return <li className="moment" key={index}>
            {time !== null && time >= 0 && time <= span && <div>
              <button className="note-time" type="button" onClick={() => onJump(time)}
                aria-label={`Jump to ${timestamp(item.practiceTime)} in the practice video`}>
                <Icon name="play" size={14} />{timestamp(item.practiceTime)}
              </button>
            </div>}
            <p>{item.text}</p>
          </li>
        })}
      </ul>}
    </div>}
  </section>
}

function ReferenceComparison({ attempt, notes, mode, recreateClip, onAlign, onUpload, onFeedback }) {
  const uploadOnly = mode === 'Solo' || mode === 'Partner'
  const saved = attempt.referenceAlign
  const [selected, setSelected] = useState(() => {
    const savedClip = referenceById(saved?.clipId)?.id
    if (uploadOnly) {
      if (attempt.referenceFile) return 'upload'
      return (mode === 'Partner' && savedClip) || recreateClip?.id || 'upload'
    }
    return savedClip || recreateClip?.id || referenceClips.find(clip => clip.id !== attempt.referenceId).id
  })
  const clip = referenceById(selected)
  const referenceFile = uploadOnly ? attempt.referenceFile : null
  const referenceUrl = useAttemptUrl({ file: referenceFile, referenceId: clip?.id })
  const practiceUrl = useAttemptUrl(attempt)
  const referenceInput = useRef(null)
  const [referenceError, setReferenceError] = useState('')
  const [practiceDuration, setPracticeDuration] = useState(finiteDuration(attempt.duration) || referenceById(attempt.referenceId)?.duration || 0)
  const [referenceDuration, setReferenceDuration] = useState(clip?.duration ?? 0)
  const offsets = { practice: saved?.practice ?? 0, reference: saved?.reference?.[selected] ?? 0 }
  const [practiceSeek, setPracticeSeek] = useState(null)
  const [referenceSeek, setReferenceSeek] = useState(null)
  const span = Math.max(0, practiceDuration - offsets.practice, referenceDuration - offsets.reference)

  function seekFeedback(time) {
    setPracticeSeek({ time: offsets.practice + time, pause: true })
    setReferenceSeek({ time: offsets.reference + time, pause: true })
  }

  function chooseClip(id) {
    setSelected(id)
    setReferenceDuration(referenceById(id).duration)
    onAlign({ ...saved, clipId: id })
    setReferenceSeek(null)
  }

  function uploadReference(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!isVideo(file)) {
      setReferenceError('Choose a video file, such as an MP4 or MOV.')
      return
    }

    setReferenceError('')
    setReferenceDuration(0)
    setSelected('upload')
    setReferenceSeek(null)
    onUpload(file, { ...saved, clipId: 'upload', reference: { ...saved?.reference, upload: 0 } })
  }

  return <div className="sync-compare">
    <div className="attempt-comparison">
      <section className="card video-card">
        <div className="video-heading"><h2>Practice · {attempt.name}</h2></div>
        <Player attempt={attempt} notes={notes} seek={practiceSeek} onDuration={setPracticeDuration} showCaption={false} />
      </section>
      <section className="card video-card">
        {uploadOnly ? <>
          <div className="video-heading">
            <h2>Reference clip</h2>
            {(referenceFile || clip) && <button className="secondary" type="button" onClick={() => referenceInput.current.click()}>
              <Icon name="upload" size={17} /> Replace reference video
            </button>}
          </div>
          <input ref={referenceInput} type="file" accept="video/*,.mp4,.mov,.webm,.m4v,.ogv" hidden onChange={uploadReference} />
          {!referenceFile && !clip && <div className="empty-practice">
            <button className="secondary" type="button" onClick={() => referenceInput.current.click()}>
              <Icon name="upload" size={17} /> Upload reference video
            </button>
          </div>}
          {referenceError && <p className="status" role="status">{referenceError}</p>}
        </> : <label className="attempt-selector">Reference clip
          <select value={selected} onChange={event => chooseClip(event.target.value)}>
            {referenceClips.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {referenceUrl && <>
          <Player key={referenceUrl} attempt={{ id: selected, name: referenceFile?.name || clip?.name || 'Reference clip',
            file: referenceFile, referenceId: clip?.id, duration: clip?.duration }}
            seek={referenceSeek} onDuration={setReferenceDuration} showCaption={false} />
        </>}
        {clip && <p className="reference-credit">Video by <a href={clip.source} target="_blank" rel="noreferrer">{clip.credit} on Pexels</a></p>}
      </section>
    </div>

    {practiceUrl && referenceUrl && practiceDuration > 0 && referenceDuration > 0 &&
      <ReferenceFeedback key={referenceUrl}
        attempt={attempt} practiceUrl={practiceUrl} referenceFile={referenceFile} referenceUrl={referenceUrl}
        offsets={offsets} span={span} feedback={attempt.aiFeedback?.[selected]}
        onSave={result => onFeedback(selected, result)} onJump={seekFeedback} />}
  </div>
}

function projectDancers(project) {
  if (project.demo) return sampleDancers
  if (project.reviewMode === 'coach') return ['You', 'Coach']
  return project.dancers || modes[project.mode]
}

function AttemptThumbnail({ attempt }) {
  const url = useAttemptUrl(attempt)
  const clip = referenceById(attempt.referenceId)
  if (!attempt.file && clip) return <img src={clip.poster} alt="" loading="lazy" />
  if (!url) return null
  return <video src={`${url}#t=0.5`} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} />
}

function friendVideoKey(practice) {
  const shared = new Set(practice.projects.filter(project => project.visibility === 'friends').map(project => project.id))
  return JSON.stringify([Array.from(shared), practice.attempts.filter(attempt => shared.has(attempt.projectId)).map(attempt => attempt.id)])
}

function ProjectCard({ project, attempts, cueCount, onOpen }) {
  const canvas = useRef(null)
  useEffect(() => {
    if (project.demo) drawDemo(canvas.current, 4.5, false)
  }, [project.demo])
  const cover = attempts[0]
  return <article className="project-card">
    <button type="button" className={`project-cover ${project.demo ? 'demo-cover' : ''}`} onClick={onOpen} tabIndex={-1} aria-hidden="true">
      {project.demo ? <canvas ref={canvas} width="768" height="432" /> : cover ? <AttemptThumbnail attempt={cover} /> : <Icon name="film" size={38} />}
      <span className="project-mode">{project.demo ? 'Sample · Partner' : project.mode}</span>
    </button>
    <div className="project-details">
      <h3>{project.name}</h3>
      {project.reviewInvite && <p>{project.reviewInvite.role === 'group' ? 'Group review with' : project.reviewInvite.role === 'partner' ? 'Partner review with' : 'Coaching for'} {project.reviewInvite.senderName}</p>}
      <p>{attempts.length} {attempts.length === 1 ? 'attempt' : 'attempts'} · {cueCount} {cueCount === 1 ? 'cue' : 'cues'}
        {!project.demo && !project.reviewInvite && ` · ${visibilityLabels[project.visibility || 'private']}`}</p>
      <button type="button" className="secondary" onClick={onOpen}>Open project <Icon name="arrow" size={16} /><span className="sr-only"> {project.name}</span></button>
    </div>
  </article>
}

export default function App() {
  const [profile, setProfile] = useState(null)
  return <Workspace key={profile?.id || 'demo'} profile={profile} onAccountLogin={setProfile} onSignOut={() => setProfile(null)} />
}

function Workspace({ profile, onAccountLogin, onSignOut }) {
  const [accountMode, setAccountMode] = useState('login')
  const [signingOut, setSigningOut] = useState(false)
  const accountId = profile?.id
  const social = useSocial(accountId)
  const messages = useRef(null)
  const [messagesOpen, setMessagesOpen] = useState(false)
  const [friendId, setFriendId] = useState(null)
  const [focusSection, setFocusSection] = useState(null)
  const [feedStart, setFeedStart] = useState(null)
  const [feedPosting, setFeedPosting] = useState(false)
  const [feedFriend, setFeedFriend] = useState(null)
  const [deletingProject, setDeletingProject] = useState(false)
  const [reviewConnections, setReviewConnections] = useState(emptyReviewConnections)
  const [invitationError, setInvitationError] = useState('')
  const coachRequest = useRef(0)
  const initialPractice = profile ? emptyPractice : demoPractice
  const [practice, setPractice] = useState(initialPractice)
  const [ready, setReady] = useState(false)
  const [message, setMessage] = useState('')
  const [deletedCue, setDeletedCue] = useState(null)
  const [page, setPage] = useState(profile ? 'dashboard' : 'welcome')
  const [projectId, setProjectId] = useState(sampleProject.id)
  const [activeId, setActiveId] = useState(null)
  const [view, setView] = useState('review')
  const [dancer, setDancer] = useState(sampleDancers[0])
  const [filter, setFilter] = useState('All')
  const [time, setTime] = useState(0)
  const [seek, setSeek] = useState(null)
  const pageHeading = useRef(null)
  const feedReturn = useRef(null)
  const upload = useRef(null)
  const recorder = useRef(null)
  const attemptDialog = useRef(null)
  const [recording, setRecording] = useState(false)
  const dialog = useRef(null)
  const login = useRef(null)
  const [recreateSource, setRecreateSource] = useState(null)
  const persisted = useRef(initialPractice)

  useEffect(() => {
    let active = true
    loadPractice(accountId).then(saved => {
      if (active && saved) {
        const restored = restorePractice(saved)
        persisted.current = restored
        setPractice(restored)
      }
    }).catch(() => {
      if (active) setMessage('Browser storage is unavailable. Changes may only last for this session.')
    }).finally(() => {
      if (active) setReady(true)
    })
    return () => { active = false }
  }, [accountId])

  useEffect(() => {
    if (!ready || persisted.current === practice) return
    let active = true
    const notify = Boolean(accountId) && friendVideoKey(practice) !== friendVideoKey(persisted.current)
    savePractice(practice, accountId, notify).then(() => {
      if (active) persisted.current = practice
    }).catch(() => {
      if (active) setMessage('Your changes could not be saved. Keep this tab open to continue this session.')
    })
    return () => { active = false }
  }, [practice, ready, accountId])

  const refreshReviewConnections = useCallback(async () => {
    if (!accountId) return
    const request = ++coachRequest.current
    try {
      const connections = await loadReviewConnections(accountId)
      if (request === coachRequest.current) {
        setReviewConnections(connections)
        setInvitationError('')
      }
    } catch {
      if (request === coachRequest.current) setInvitationError('Could not load review invitations.')
    }
  }, [accountId])

  useEffect(() => {
    refreshReviewConnections()
    window.addEventListener('focus', refreshReviewConnections)
    const unsubscribe = subscribeSocialChanges(refreshReviewConnections)
    return () => {
      unsubscribe()
      coachRequest.current++
      window.removeEventListener('focus', refreshReviewConnections)
    }
  }, [page, refreshReviewConnections])

  async function respondToInvite(invite, status) {
    await respondToReviewInvitation(invite.id, profile, status)
    if (status === 'accepted') setFilter('All')
    await refreshReviewConnections()
  }

  useEffect(() => {
    if (feedReturn.current?.page === page) {
      window.scrollTo(0, feedReturn.current.scroll)
      const returnButton = document.querySelector('.view-more-clips') || pageHeading.current
      returnButton?.focus({ preventScroll: true })
      feedReturn.current = null
      return
    }
    if (page === 'welcome') return
    pageHeading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [page])

  useEffect(() => {
    if (!signingOut) return
    // Give the review screen a commit to save any pending reference cue before switching workspaces.
    const exit = setTimeout(onSignOut, 0)
    return () => clearTimeout(exit)
  }, [signingOut, onSignOut])

  useEffect(() => {
    if (!focusSection) return
    document.getElementById(focusSection.id)?.focus()
    setFocusSection(null)
  }, [focusSection])

  function showFriends() {
    setPage('profile')
    setFocusSection({ id: 'profile-friends' })
  }

  function showInvitation(invite) {
    setPage('dashboard')
    setFocusSection({ id: `review-invites-${invite.role}` })
  }

  function openMessages(recipientId = null) {
    setFriendId(recipientId)
    setMessagesOpen(true)
    messages.current.showModal()
    social.refresh()
  }

  function openLogin() {
    setAccountMode('login')
    login.current.showModal()
  }

  const projects = [...practice.projects, ...reviewConnections.shared.map(item => item.project)]
  const project = projects.find(item => item.id === projectId) || sampleProject
  const sharedInvite = project.reviewInvite
  const collaborators = reviewConnections.outgoing.filter(invite => invite.projectId === project.id)
  const guestFeedback = (sharedInvite ? [sharedInvite, ...(reviewConnections.shared.find(item => item.project.id === project.id)?.otherMembers || [])] : collaborators)
    .flatMap(invite => (reviewConnections.feedback[invite.id] || [])
      .filter(note => !note.deleted)
      .map(note => ({ ...note, authorName: invite.recipientName || note.coachName, readOnly: invite.id !== sharedInvite?.id })))
  const participants = projectDancers(project)
  const projectAttempts = selected => selected.reviewInvite
    ? reviewConnections.shared.find(item => item.project.id === selected.id)?.attempts || []
    : practice.attempts.filter(attempt => selected.demo ? attempt.demo : attempt.projectId === selected.id)
  const group = projectAttempts(project)
  const attempt = group.find(item => item.id === activeId) || group[0]
  const attemptNotes = practice.notes.filter(note => note.attempt === attempt?.id).sort((a, b) => a.time - b.time)
  const solo = project.mode === 'Solo'
  const recreateClip = referenceById(project.recreateClipId)
  const showReferencePreview = view === 'reference' && Boolean(recreateClip)
  const coachReview = view === 'coach'
  const partnerReview = view === 'partner'
  const groupReview = view === 'group'
  const personalReview = (project.mode === 'Partner' || project.mode === 'Group') && view === 'review'
  const sharedReview = coachReview || partnerReview || groupReview
  const showReviewInvitation = sharedReview && !sharedInvite
  const reviewView = view === 'review' || sharedReview
  const canAddAttempt = ready && !sharedInvite && !project.demo && reviewView && group.length < 2
  const attemptButtons = group.length > 1 && <div className="project-filters" role="group" aria-label="Attempts">
    {group.map(item => <button key={item.id} type="button" aria-pressed={attempt?.id === item.id}
      onClick={() => selectAttempt(item.id, view)}>{item.name}</button>)}
  </div>
  const reviewer = coachReview ? 'Coach' : partnerReview ? (sharedInvite ? 'Partner' : 'You') : groupReview ? 'You' : personalReview ? participants[0] : dancer
  const localReviewNotes = attemptNotes.filter(note => note.dancer === reviewer &&
    (coachReview ? !note.sharedWithPartner : partnerReview ? note.sharedWithPartner : groupReview ? note.sharedWithGroup : !note.sharedWithCoaches && !note.sharedWithPartner && !note.sharedWithGroup))
  const ownerComments = sharedInvite
    ? reviewConnections.shared.find(item => item.project.id === project.id)?.dancerComments || []
    : []
  const visibleOwnerComments = ownerComments
    .filter(note => note.attempt === attempt?.id)
    .map(note => ({ ...note, authorName: sharedInvite.senderName, readOnly: true }))
  const dancerNotes = (sharedReview
    ? [...localReviewNotes, ...visibleOwnerComments, ...guestFeedback.filter(note => note.attempt === attempt?.id)]
    : localReviewNotes).sort((first, second) => first.time - second.time)
  const filtered = projects.filter(item => filter === 'All' || item.mode === filter)

  function openProject(selected, initialView = 'review') {
    setProjectId(selected.id)
    setDancer(projectDancers(selected)[0])
    selectAttempt(null, ({ partner: 'partner', coach: 'coach', group: 'group' })[selected.reviewInvite?.role] || initialView)
    setPage('review')
  }

  function openFeed(clipId = null, compose = false, friend = null) {
    setFeedPosting(compose)
    setFeedFriend(friend)
    setFeedStart(typeof clipId === 'string' ? clipId : null)
    feedReturn.current = { page, scroll: window.scrollY }
    setPage('feed')
  }

  function startPractice(clip = null) {
    setRecreateSource(clip)
    dialog.current.showModal()
  }

  function createProject(name, mode, reviewMode, recreateClipId) {
    const next = { id: crypto.randomUUID(), name, mode, reviewMode, visibility: 'private', ...(recreateClipId && { recreateClipId }) }
    setPractice(current => ({ ...current, projects: [...current.projects, next] }))
    openProject(next, recreateClipId ? 'reference' : 'review')
  }

  function selectAttempt(id, nextView = 'review') {
    setActiveId(id)
    setSeek(null)
    setTime(0)
    setView(nextView)
  }

  function addVideo(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!isVideo(file)) {
      setMessage('Choose a video file, such as an MP4 or MOV.')
      return
    }
    addAttempt(file)
  }

  function openRecorder() {
    setRecording(true)
    recorder.current.showModal()
  }

  function addAttempt(file, duration) {
    if (!canAddAttempt) return
    const id = crypto.randomUUID()
    const next = {
      id,
      projectId: project.id,
      file,
      duration,
    }
    setPractice(current => {
      const count = current.attempts.filter(item => item.projectId === project.id).length
      if (count >= 2) return current
      return { ...current, attempts: [...current.attempts, { ...next, name: `Attempt ${count + 1}` }] }
    })
    setMessage('')
    selectAttempt(id, view)
  }

  async function writeFeedback(note) {
    try {
      await saveReviewFeedback(sharedInvite.id, accountId, note)
      await refreshReviewConnections()
    } catch {
      setMessage('Could not save review feedback. Try again.')
    }
  }

  function updateCue(note) {
    const next = { ...note, attempt: attempt.id, dancer: reviewer }
    if (sharedInvite) {
      writeFeedback(next)
      return
    }
    setPractice(current => {
      const previous = current.notes.find(item => item.id === next.id)
      const saved = {
        ...next,
        sharedWithCoaches: previous ? previous.sharedWithCoaches === true : coachReview,
        sharedWithGroup: previous ? previous.sharedWithGroup === true : groupReview,
        sharedWithPartner: previous ? previous.sharedWithPartner === true : partnerReview,
      }
      return {
        ...current,
        notes: previous ? current.notes.map(item => item.id === next.id ? saved : item) : [...current.notes, saved],
      }
    })
  }

  function deleteCue(id) {
    if (sharedInvite) {
      writeFeedback({ id, deleted: true })
      return
    }
    setDeletedCue(practice.notes.find(note => note.id === id) || null)
    setPractice(current => ({ ...current, notes: current.notes.filter(note => note.id !== id) }))
  }

  function undoDelete() {
    const note = deletedCue
    setDeletedCue(null)
    if (note) setPractice(current => ({ ...current, notes: [...current.notes, note] }))
  }

  useEffect(() => {
    if (!deletedCue) return
    const timer = setTimeout(() => setDeletedCue(null), 7000)
    return () => clearTimeout(timer)
  }, [deletedCue])

  function setOutcome(note, outcome) {
    setPractice(current => ({
      ...current,
      notes: current.notes.map(item => item.id === note.id ? { ...item, outcome } : item),
    }))
  }

  function reviewMoment(note) {
    const isCoachNote = solo && note.dancer === 'Coach'
    const isPartnerNote = project.mode === 'Partner' && note.sharedWithPartner
    setView(note.sharedWithGroup ? 'group' : isCoachNote ? 'coach' : isPartnerNote ? 'partner' : 'review')
    if (!isCoachNote && !isPartnerNote) setDancer(note.dancer)
    setSeek({ time: note.time })
    setTime(note.time)
  }

  async function changeVisibility(visibility, selected) {
    let publicPostId = project.publicPostId
    let published = false
    if (visibility === 'public' && !publicPostId) {
      if (!canPublish(selected)) throw new Error('Choose a supported practice recording to publish.')
      const intent = { id: `post-${crypto.randomUUID()}`, token: crypto.randomUUID() }
      const file = selected.file.slice(0, selected.file.size, selected.file.type.split(';')[0])
      const result = await publishCommunityPost(accountId, intent, file, {
        name: Array.from(project.name).slice(0, 80).join('').slice(0, 80),
        danceStyle: 'Practice', format: project.mode,
        author: social.details.name || profile.username, projectVideo: true,
      })
      publicPostId = result.id
      published = true
    } else if (visibility !== 'public' && publicPostId) {
      await removeCommunityPost(accountId, publicPostId)
      publicPostId = null
    }

    const next = {
      ...practice,
      projects: practice.projects.map(item => item.id !== project.id ? item : {
        ...item, visibility, publicPostId, sharedAt: visibility === 'friends' ? Date.now() : undefined,
      }),
    }
    try {
      await savePractice(next, accountId, friendVideoKey(practice) !== friendVideoKey(next))
    } catch {
      if (published) {
        try { await removeCommunityPost(accountId, publicPostId) } catch {
          throw new Error('The video was posted, but the project could not be saved and automatic removal failed.')
        }
      }
      throw new Error('Could not save the project visibility. Try again.')
    }
    persisted.current = next
    setPractice(next)
    setMessage(`Project visibility set to ${visibilityLabels[visibility].toLowerCase()}.`)
  }

  async function deleteProject() {
    if (project.demo || !ready || deletingProject) return
    if (!window.confirm(`Delete “${project.name}” and all its recordings and cue notes? This cannot be undone.`)) return

    if (project.publicPostId) {
      setDeletingProject(true)
      try { await removeCommunityPost(accountId, project.publicPostId) } catch (failure) {
        setMessage(failure.message || 'Could not remove the published video. Try again.')
        return
      } finally { setDeletingProject(false) }
    }

    setPractice(current => {
      const attemptIds = new Set(current.attempts.filter(item => item.projectId === project.id).map(item => item.id))
      return {
        ...current,
        projects: current.projects.filter(item => item.id !== project.id),
        attempts: current.attempts.filter(item => !attemptIds.has(item.id)),
        notes: current.notes.filter(note => !attemptIds.has(note.attempt)),
      }
    })
    setDeletedCue(null)
    setPage('dashboard')
  }

  function saveReferenceUpload(id, referenceFile, referenceAlign) {
    setPractice(current => ({
      ...current,
      attempts: current.attempts.map(item => {
        if (item.id !== id) return item
        const aiFeedback = { ...item.aiFeedback }
        delete aiFeedback.upload
        return { ...item, referenceFile, referenceAlign, aiFeedback }
      }),
    }))
  }

  function savePartnerSummary(partnerAiSummary) {
    setPractice(current => ({
      ...current,
      projects: current.projects.map(item => item.id === project.id ? { ...item, partnerAiSummary } : item),
    }))
  }

  function saveReferenceFeedback(id, clipId, result) {
    setPractice(current => ({
      ...current,
      attempts: current.attempts.map(item => item.id === id
        ? { ...item, aiFeedback: { ...item.aiFeedback, [clipId]: result } }
        : item),
    }))
  }

  function saveAlignment(id, referenceAlign) {
    setPractice(current => ({
      ...current,
      attempts: current.attempts.map(item => item.id === id ? { ...item, referenceAlign } : item),
    }))
  }

  function changeView(id) {
    if (id === view) return
    setView(id)
    setSeek(null)
    setTime(0)
  }

  return (
    <div className={`app-shell page-${page}`}>
      <header className="site-header">
        <button className="brand" type="button" onClick={() => setPage('welcome')}><span className="brand-icon"><Icon name="logo" size={23} /></span><span>Dance <strong>Replay</strong></span></button>
        {profile && <SocialHeader profile={profile} social={social} pending={reviewConnections.pending} Icon={Icon}
          onProfile={() => setPage('profile')} onMessages={openMessages} onInvitation={showInvitation} onFriends={showFriends} />}
      </header>

      {page === 'welcome' && <main className="welcome">
        <div className="welcome-content">
          <h1>Dance better with <span className="welcome-app-name">Dance Replay</span></h1>
          <div className="welcome-actions">
            {profile ? <button type="button" className="primary" onClick={() => setPage('dashboard')}>Open workspace <Icon name="arrow" /></button> :
              <button type="button" className="primary" aria-haspopup="dialog" onClick={openLogin}>Log in <Icon name="arrow" /></button>}
          </div>
        </div>
        <img className="welcome-image" src={danceIllustration} alt="A cartoon stick figure dancing" width="1448" height="1086" />
        <ReferenceLibrary onRecreate={profile ? startPractice : undefined} onLogIn={profile ? undefined : openLogin} onViewMore={openFeed} ready={ready} />
      </main>}

      {page === 'dashboard' && <main className="dashboard">
        <div className="dashboard-heading">
          <h1 ref={pageHeading} tabIndex={-1}>Review your dance practice</h1>
        </div>
        {accountId && <>
          <ReviewInbox id="review-invites-coach" title="Coach invitations" invitations={reviewConnections.pending.filter(invite => invite.role === 'coach')}
            onRespond={respondToInvite} error={invitationError} ready={ready} />
          <ReviewInbox id="review-invites-group" title="Group invitations" invitations={reviewConnections.pending.filter(invite => invite.role === 'group')}
            onRespond={respondToInvite} ready={ready} />
          <ReviewInbox id="review-invites-partner" title="Partner invitations" invitations={reviewConnections.pending.filter(invite => invite.role === 'partner')}
            onRespond={respondToInvite} ready={ready} />
        </>}
        {message && <div className="status" role="status">{message}</div>}
        <button className="start-practice" type="button" disabled={!ready} onClick={() => startPractice()}>
          <span className="start-icon"><Icon name="plus" size={26} /></span>
          <span><strong>Start a practice</strong></span>
        </button>
        <div className="project-bar"><h2>Your projects</h2>
          <div className="project-filters" aria-label="Filter projects">{['All', ...Object.keys(modes)].map(item =>
            <button type="button" aria-pressed={filter === item} key={item} onClick={() => setFilter(item)}>{item}</button>
          )}</div>
        </div>
        <div className="project-grid">
          {ready && filtered.map(item => {
            const attempts = projectAttempts(item)
            const ids = new Set(attempts.map(attempt => attempt.id))
            return <ProjectCard key={item.id} project={item} attempts={attempts} cueCount={practice.notes.filter(note => ids.has(note.attempt)).length} onOpen={() => openProject(item)} />
          })}
        </div>
        {ready && filtered.length === 0 && <p className="project-empty">No {filter === 'All' ? '' : `${filter.toLowerCase()} `}projects yet.</p>}
        <ReferenceLibrary onRecreate={startPractice} onViewMore={openFeed} onPost={profile ? () => openFeed(null, true) : undefined} ready={ready} />
      </main>}

      {page === 'profile' && profile && <ProfilePage profile={profile} social={social} headingRef={pageHeading}
        onBack={() => setPage('dashboard')} onBrowse={openFeed} onMessages={openMessages}
        onFriendVideos={friend => openFeed(null, false, friend)}
        onSignOut={() => { setPage('welcome'); setSigningOut(true) }} signingOut={signingOut} />}

      {page === 'feed' && <ReferenceFeed startFriend={feedFriend} friends={social.friends} startSavedId={feedStart} startPosting={feedPosting} accountId={accountId || 'guest'} Icon={Icon} headingRef={pageHeading} ready={ready}
        author={social.details.name || profile?.username} onLogIn={openLogin} onFriends={showFriends}
        onBack={() => setPage(feedReturn.current?.page || 'welcome')} onRecreate={profile || feedReturn.current?.page === 'dashboard' ? startPractice : openLogin} />}

      {page === 'review' && <main className="workspace">
        {!project.demo && !sharedInvite && <dialog ref={attemptDialog} className="create-dialog practice-setup" aria-labelledby="add-attempt-title">
          <h2 id="add-attempt-title">Add attempt</h2>
          <button className="login-close" type="button" aria-label="Close add attempt" onClick={() => attemptDialog.current.close()}>×</button>
          <div className="form-actions">
            <button className="primary" type="button" onClick={() => {
              attemptDialog.current.close()
              upload.current.click()
            }}><Icon name="upload" size={17} /> Choose video</button>
            <button className="secondary" type="button" onClick={() => {
              attemptDialog.current.close()
              openRecorder()
            }}>Record now</button>
          </div>
        </dialog>}
        {!project.demo && !sharedInvite && <dialog ref={recorder} className="create-dialog practice-setup"
          aria-labelledby="project-record-title" onClose={() => setRecording(false)}>
          <h2 id="project-record-title">Record your practice (video only)</h2>
          <button className="login-close" type="button" aria-label="Close recorder" onClick={() => recorder.current.close()}>×</button>
          {recording && <Camera Icon={Icon} onUse={(file, duration) => {
            addAttempt(file, duration)
            recorder.current.close()
          }} />}
        </dialog>}
        <input ref={upload} type="file" accept="video/*,.mp4,.mov,.webm,.m4v,.ogv" hidden onChange={addVideo} />
        <button className="text-button back-projects" type="button" onClick={() => setPage('dashboard')}><Icon name="arrow" size={17} /> All projects</button>
        <header className="workspace-header">
          <div className="page-title"><p className="eyebrow">{sharedInvite ? (sharedInvite.role === 'group' ? 'Group review' : sharedInvite.role === 'partner' ? 'Partner review' : 'Coach review') : project.demo ? 'Sample practice' : `${project.mode} practice`}</p><h1 ref={pageHeading} tabIndex={-1}>{project.name}</h1></div>
          {!project.demo && !sharedInvite && <div className="project-header-actions">
            {profile && <ProjectVisibility key={project.id} project={project} attempts={group} onSave={changeVisibility} ready={ready && !deletingProject} />}
            <button type="button" className="secondary" disabled={!ready || deletingProject} onClick={deleteProject}>Delete project</button>
          </div>}
        </header>
        {message && <div className="status" role="status">{message}</div>}
        {!sharedInvite && <nav className="views" aria-label="Review views">{views.flatMap(tab => {
          if (solo && tab.id === 'summary') return []
          if (tab.id === 'cues' && solo) return [{ id: 'coach', icon: 'comment', label: 'Coach reviews' }]
          if (tab.id === 'cues' && project.mode === 'Partner') return [{ id: 'partner', icon: 'comment', label: 'Partner reviews' }]
          if (tab.id === 'cues' && project.mode === 'Group') return [{ id: 'group', icon: 'comment', label: 'Group review' }]
          return [tab]
        }).map(tab =>
          <button type="button" className={view === tab.id ? 'active' : ''} aria-current={view === tab.id ? 'page' : undefined} key={tab.id} onClick={() => changeView(tab.id)}><Icon name={tab.icon} size={17} /><span>{tab.label}</span></button>
        )}</nav>}
        {!solo && view === 'summary' ? <ReviewSummary project={project} attempt={attempt} attempts={group} notes={attemptNotes} allNotes={practice.notes}
          sharedNotes={[...practice.notes.filter(note => project.mode === 'Partner' ? note.sharedWithPartner : note.sharedWithGroup), ...guestFeedback]}
          onReview={reviewMoment} onOutcome={setOutcome} onSaveSummary={savePartnerSummary} /> : !attempt ? <div className={showReferencePreview ? 'attempt-comparison' : showReviewInvitation ? 'review-layout' : 'summary-layout'}>
          <section className="card empty-practice">
            <span className="start-icon"><Icon name="film" size={24} /></span>
            <h2>{sharedInvite ? 'No practice recording yet' : 'Add your first attempt'}</h2>
            {!sharedInvite && (!reviewView
              ? <button className="secondary" type="button" onClick={() => changeView('review')}>Go to Private review</button>
              : <div className="form-actions">
                <button className="primary" type="button" disabled={!canAddAttempt} onClick={() => upload.current.click()}><Icon name="upload" size={17} /> Choose video</button>
                <button className="secondary" type="button" disabled={!canAddAttempt} onClick={openRecorder}>Record now</button>
              </div>)}
          </section>
          {showReviewInvitation && <aside className="notes card">
            <div className="notes-header">
              <div className="notes-title">
                <span className="note-icon"><Icon name="comment" size={17} /></span>
                <h2>{groupReview ? 'Group feedback' : partnerReview ? 'Partner feedback' : 'Coach feedback'}</h2>
              </div>
              <ReviewInvitation project={project} profile={profile} />
            </div>
          </aside>}
          {showReferencePreview && <section className="card video-card">
            <div className="video-heading"><h2>Compare reference</h2><small>{recreateClip.name}</small></div>
            <ReferencePlayer clip={recreateClip} />
          </section>}
        </div> : <>
          {attemptButtons && <div className="attempt-selector"><span>Attempt</span>{attemptButtons}</div>}
          {reviewView && <div className="review-layout" key={view}>
            <div className="card video-card">
              <div className="video-heading">
                <h2>{attempt.name}</h2>
                {canAddAttempt && <button className="secondary" type="button" aria-haspopup="dialog"
                  onClick={() => attemptDialog.current.showModal()}><Icon name="plus" size={16} /> Add attempt</button>}
              </div>
              <Player key={attempt.id} attempt={attempt} notes={dancerNotes} seek={seek} onTime={setTime} shortcuts />
            </div>
            <CueReview key={attempt.id} notes={dancerNotes} people={personalReview ? participants.slice(0, 1) : participants} dancer={reviewer} time={time} onDancer={setDancer} onJump={time => setSeek({ time })} onSave={updateCue}
              sharedProject={sharedReview ? project : null} profile={profile} collaborators={collaborators} showCueTypes={!solo && !personalReview}
              onDelete={deleteCue} />
          </div>}
          {view === 'cues' && project.mode !== 'Partner' && project.mode !== 'Group' && <CueComparison key={attempt.id} attempt={attempt} notes={attemptNotes} people={participants} showOutcomes={hasScoredSummary(project)} onOutcome={setOutcome} />}
          {view === 'reference' && <ReferenceComparison key={attempt.id} attempt={attempt} notes={attemptNotes} mode={project.mode} recreateClip={recreateClip}
            onAlign={alignment => saveAlignment(attempt.id, alignment)}
            onUpload={(file, alignment) => saveReferenceUpload(attempt.id, file, alignment)}
            onFeedback={(clipId, result) => saveReferenceFeedback(attempt.id, clipId, result)} />}
        </>}
      </main>}
      {deletedCue && <div className="toast" role="status">Cue at {timestamp(deletedCue.time)} deleted <button type="button" onClick={undoDelete}>Undo</button></div>}
      {profile && <MessagesDialog profile={profile} social={social} friendId={friendId} setFriendId={setFriendId}
        dialog={messages} open={messagesOpen} onClose={() => setMessagesOpen(false)} onFriends={showFriends} />}
      <AccountDialog dialog={login} mode={accountMode} onModeChange={setAccountMode} onContinue={onAccountLogin} />
      <PracticeSetup dialog={dialog} Icon={Icon} onCreate={createProject} recreateClip={recreateSource} />
    </div>
  )
}
