import { useCallback, useEffect, useRef, useState } from 'react'
import { referenceClips } from './reference.js'
import { feedOptions, loadFeedPreferences, rankClips, saveFeedPreferences } from './feedPreferences.js'
import './reference-feed.css'

const options = feedOptions(referenceClips)

function toggleItem(items, item) {
  return items.includes(item) ? items.filter(value => value !== item) : [...items, item]
}

function InterestsDialog({ dialog, selected, setSelected, onApply, onClose }) {
  return <dialog ref={dialog} className="login-dialog feed-dialog" aria-labelledby="feed-interests-title" onClose={onClose}>
    <h2 id="feed-interests-title">What do you like to watch?</h2>
    <p className="feed-dialog-description">Pick the styles and practice formats you want to see first.</p>
    <form onSubmit={event => { event.preventDefault(); onApply(selected) }}>
      {[['Dance styles', options.styles], ['Practice formats', options.formats]].map(([label, topics]) =>
        <fieldset className="feed-interests" key={label}>
          <legend>{label}</legend>
          <div className="feed-chips">
            {topics.map(topic => <button key={topic} type="button" className="secondary" aria-pressed={selected.includes(topic)}
              onClick={() => setSelected(current => toggleItem(current, topic))}>{topic.split(':')[1]}</button>)}
          </div>
        </fieldset>
      )}
      <button type="submit" className="primary">Update my feed</button>
      <button type="button" className="secondary" onClick={() => dialog.current.close()}>Skip for now</button>
    </form>
  </dialog>
}

function FeedNote({ dialog, clip, note, onSave }) {
  return <dialog ref={dialog} className="login-dialog feed-dialog" aria-labelledby="feed-note-title">
    <h2 id="feed-note-title">Note for {clip.name}</h2>
    <p className="feed-dialog-description">Your note is saved in this browser.</p>
    <form onSubmit={event => {
      event.preventDefault()
      onSave(new FormData(event.currentTarget).get('note').trim())
      dialog.current.close()
    }}>
      <label className="login-field">What do you want to remember?
        <textarea key={clip.id} name="note" defaultValue={note} rows={4} maxLength={500} />
      </label>
      <button type="submit" className="primary">Save note</button>
      <button type="button" className="secondary" onClick={() => dialog.current.close()}>Cancel</button>
    </form>
  </dialog>
}

export default function ReferenceFeed({ accountId, onBack, onRecreate, ready, Icon, headingRef, startSavedId }) {
  const [preferences, setPreferences] = useState(() => loadFeedPreferences(accountId))
  const [queue, setQueue] = useState(() => rankClips(referenceClips, preferences))
  const [draft, setDraft] = useState(preferences.interests)
  const [savedOnly, setSavedOnly] = useState(Boolean(startSavedId))
  const [index, setIndex] = useState(() => Math.max(0, queue.filter(item => preferences.saved.includes(item.id))
    .findIndex(item => item.id === startSavedId)))
  const [muted, setMuted] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [videoError, setVideoError] = useState(false)
  const video = useRef(null)
  const reel = useRef(null)
  const interests = useRef(null)
  const note = useRef(null)
  const touchStart = useRef(null)
  const clips = savedOnly ? queue.filter(item => preferences.saved.includes(item.id)) : queue
  const position = Math.min(index, clips.length - 1)
  const clip = clips[position]

  useEffect(() => {
    if (!preferences.configured) interests.current.showModal()
    // Prompt once on entry. Changing interests is available from the feed header.
  }, [])

  useEffect(() => {
    saveFeedPreferences(accountId, preferences)
  }, [accountId, preferences])

  const move = useCallback(direction => {
    setIndex(current => Math.max(0, Math.min(Math.min(current, clips.length - 1) + direction, clips.length - 1)))
  }, [clips.length])

  useEffect(() => {
    function handleKey(event) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented ||
        document.querySelector('dialog[open]') || event.target.closest?.('textarea, input, select, [contenteditable]')) return
      const direction = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key]
      if (!direction) return
      event.preventDefault()
      move(direction)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [move])

  useEffect(() => {
    const stage = reel.current
    if (!stage) return
    let amount = 0
    let advanced = false
    let lastEvent = 0
    function handleWheel(event) {
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
      event.preventDefault()
      if (event.timeStamp - lastEvent > 170) {
        advanced = false
        amount = 0
      }
      lastEvent = event.timeStamp
      if (advanced) return
      amount += event.deltaY * (event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 400 : 1)
      if (Math.abs(amount) < 36) return
      advanced = true
      move(Math.sign(amount))
    }
    stage.addEventListener('wheel', handleWheel, { passive: false })
    return () => stage.removeEventListener('wheel', handleWheel)
  }, [move, Boolean(clip)])

  useEffect(() => {
    setPlaying(false)
    setVideoError(false)
    if (!interests.current.open) video.current?.play().catch(() => {})
  }, [clip?.id])

  function openInterests() {
    video.current?.pause()
    setDraft(preferences.interests)
    interests.current.showModal()
  }

  function applyInterests(selected) {
    const next = { ...preferences, configured: true, interests: selected }
    setPreferences(next)
    setQueue(rankClips(referenceClips, next))
    setSavedOnly(false)
    setIndex(0)
    interests.current.close()
  }

  function changeTab(saved) {
    if (savedOnly === saved) return
    setIndex(0)
    setSavedOnly(saved)
  }

  function startSwipe(event) {
    const finger = event.touches[0]
    touchStart.current = event.target.closest('button, a') || event.touches.length !== 1
      ? null : { x: finger.clientX, y: finger.clientY }
  }

  function finishSwipe(event) {
    const start = touchStart.current
    touchStart.current = null
    if (!start) return
    const finger = event.changedTouches[0]
    const distance = start.y - finger.clientY
    if (Math.abs(distance) > 42 && Math.abs(distance) > Math.abs(start.x - finger.clientX)) move(Math.sign(distance))
  }

  function togglePlayback() {
    const player = video.current
    if (player.paused) player.play().catch(() => {})
    else player.pause()
  }

  function togglePreference(key) {
    setPreferences(current => ({ ...current, [key]: toggleItem(current[key], clip.id) }))
  }

  return <main className="dance-feed">
    <div className="feed-heading">
      <div>
        <button type="button" className="feed-back" onClick={onBack}>Back to clips</button>
        <h1 ref={headingRef} tabIndex={-1}>Dance feed</h1>
        <p>Scroll, swipe, or use the controls to explore reference clips.</p>
      </div>
      <div className="feed-controls">
        <div className="feed-tabs" role="group" aria-label="Feed view">
          <button type="button" aria-pressed={!savedOnly} onClick={() => changeTab(false)}>For you</button>
          <button type="button" aria-pressed={savedOnly} onClick={() => changeTab(true)}>Saved</button>
        </div>
        <button type="button" className="feed-interests-button" aria-haspopup="dialog" onClick={openInterests}>Edit interests</button>
      </div>
    </div>

    {clip ? <section className="feed-player" aria-label="Reference clip">
      <div ref={reel} className="feed-reel" onTouchStart={startSwipe} onTouchEnd={finishSwipe}
        onTouchCancel={() => { touchStart.current = null }}>
        <video key={clip.id} ref={video} src={clip.src} poster={clip.poster} muted={muted} playsInline loop preload="metadata"
          aria-label={clip.name} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setVideoError(true)} />
        {!videoError && <button type="button" className="feed-video-toggle" aria-label={playing ? 'Pause clip' : 'Play clip'}
          onClick={togglePlayback}>{!playing && <span><Icon name="play" size={25} /></span>}</button>}
        {videoError && <p className="feed-video-error" role="alert">This clip couldn’t load. You can move to the next one.</p>}
        <div className="feed-rail" role="group" aria-label="Clip actions">
          <button type="button" aria-pressed={preferences.liked.includes(clip.id)} onClick={() => togglePreference('liked')}>
            <span><Icon name="heart" size={21} /></span>{preferences.liked.includes(clip.id) ? 'Liked' : 'Like'}
          </button>
          <button type="button" aria-haspopup="dialog" onClick={() => { video.current?.pause(); note.current.querySelector('form').reset(); note.current.showModal() }}>
            <span><Icon name="comment" size={21} /></span>Note
          </button>
          <button type="button" aria-pressed={preferences.saved.includes(clip.id)} onClick={() => togglePreference('saved')}>
            <span><Icon name="bookmark" size={21} /></span>{preferences.saved.includes(clip.id) ? 'Saved' : 'Save'}
          </button>
          <button type="button" aria-haspopup="dialog" disabled={!ready} onClick={() => { video.current?.pause(); onRecreate(clip) }}>
            <span><Icon name="loop" size={21} /></span>Recreate
          </button>
        </div>
        <div className="feed-caption" aria-live="polite">
          <p>{clip.style}</p><h2>{clip.name}</h2>
          <a href={clip.source} target="_blank" rel="noreferrer">{clip.credit} · Pexels</a>
        </div>
        <button type="button" className="feed-audio" aria-pressed={!muted} onClick={() => setMuted(value => !value)}>{muted ? 'Unmute' : 'Mute'}</button>
      </div>
      <nav className="feed-navigation" aria-label="Clip navigation">
        <button type="button" className="secondary" disabled={position === 0} onClick={() => move(-1)}>Previous</button>
        <span aria-live="polite">{position + 1} of {clips.length}</span>
        <button type="button" className="primary" disabled={position === clips.length - 1} onClick={() => move(1)}>Next</button>
      </nav>
      <FeedNote key={clip.id} dialog={note} clip={clip} note={preferences.notes[clip.id]}
        onSave={text => setPreferences(current => ({ ...current, notes: { ...current.notes, [clip.id]: text } }))} />
    </section> : <div className="feed-empty"><h2>No saved clips yet</h2><p>Save a clip from For you to find it here.</p>
      <button type="button" className="secondary" onClick={() => changeTab(false)}>Back to For you</button>
    </div>}

    <InterestsDialog dialog={interests} selected={draft} setSelected={setDraft} onApply={applyInterests}
      onClose={() => video.current?.play().catch(() => {})} />
  </main>
}
