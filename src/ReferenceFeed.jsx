import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFriendVideos } from './friendVideos.js'
import FeedPostDialog from './FeedPostDialog.jsx'
import { loadCommunityPosts, ownsCommunityPost, removeCommunityPost } from './communityFeed.js'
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

export default function ReferenceFeed({ accountId, onBack, onRecreate, ready, Icon, headingRef, startSavedId, author, startPosting, onLogIn, onFriends, friends, startFriend }) {
  const [preferences, setPreferences] = useState(() => loadFeedPreferences(accountId))
  const [queue, setQueue] = useState(() => rankClips(referenceClips, preferences))
  const [draft, setDraft] = useState(preferences.interests)
  const [tab, setTab] = useState(startFriend ? 'community' : startSavedId ? 'saved' : 'for-you')
  const [friendFilter, setFriendFilter] = useState(startFriend?.id || '')
  const friendVideos = useFriendVideos(accountId === 'guest' ? null : accountId)
  const [localVideo, setLocalVideo] = useState(null)
  const [selectedId, setSelectedId] = useState(startSavedId)
  const [communityStatus, setCommunityStatus] = useState('loading')
  const [notice, setNotice] = useState('')
  const [removeError, setRemoveError] = useState('')
  const [removing, setRemoving] = useState(false)
  const [muted, setMuted] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [videoError, setVideoError] = useState(false)
  const video = useRef(null)
  const reel = useRef(null)
  const interests = useRef(null)
  const note = useRef(null)
  const composer = useRef(null)
  const removal = useRef(null)
  const touchStart = useRef(null)
  const currentPreferences = useRef(preferences)
  const hasLoaded = useRef(false)
  const feedVersion = useRef(0)
  const canPost = accountId !== 'guest'
  const clips = useMemo(() => {
    if (tab === 'saved') return [...queue, ...friendVideos.clips].filter(item => preferences.saved.includes(item.id))
    if (tab === 'community') {
      const list = friendFilter ? friendVideos.clips.filter(item => item.friendId === friendFilter)
        : [...queue.filter(item => item.community), ...friendVideos.clips]
      return list.sort((a, b) => b.createdAt - a.createdAt)
    }
    return queue
  }, [queue, tab, preferences.saved, friendVideos.clips, friendFilter])
  const position = Math.max(0, clips.findIndex(item => item.id === selectedId))
  const waitingForSavedPost = tab === 'saved' &&
    ((selectedId?.startsWith('post-') && communityStatus === 'loading') || (selectedId?.startsWith('friend-') && friendVideos.loading))
  const clip = waitingForSavedPost ? undefined : clips[position]
  const clipFile = clip?.file
  const videoSrc = clipFile ? localVideo?.id === clip?.id ? localVideo.url : undefined : clip?.src
  const friendName = friends.find(friend => friend.id === friendFilter)
  const friendLabel = friendName?.details?.name || friendName?.username || startFriend?.username

  useEffect(() => {
    if (!clipFile) return
    const url = URL.createObjectURL(clipFile)
    setLocalVideo({ id: clip.id, url })
    return () => URL.revokeObjectURL(url)
  }, [clipFile, clip?.id])

  useEffect(() => {
    if (startPosting && canPost) composer.current.showModal()
    else if (!preferences.configured && !startSavedId && !startFriend) interests.current.showModal()
    // The entry action determines which modal to show only when the feed opens.
  }, [])

  useEffect(() => { currentPreferences.current = preferences }, [preferences])

  useEffect(() => {
    let request
    async function refresh() {
      request?.abort()
      const pending = new AbortController()
      request = pending
      const version = feedVersion.current
      try {
        const posts = await loadCommunityPosts(pending.signal)
        if (pending.signal.aborted || version !== feedVersion.current) return
        const firstLoad = !hasLoaded.current
        hasLoaded.current = true
        setQueue(current => {
          if (firstLoad) return rankClips([...posts, ...referenceClips], currentPreferences.current)
          const latest = new Map(posts.map(item => [item.id, item]))
          const known = new Set(current.map(item => item.id))
          return [...current.filter(item => !item.community || latest.has(item.id)), ...posts.filter(item => !known.has(item.id))]
        })
        setCommunityStatus('ready')
      } catch {
        if (!pending.signal.aborted) setCommunityStatus('unavailable')
      }
    }
    refresh()
    const interval = setInterval(() => { if (!document.hidden) refresh() }, 12000)
    window.addEventListener('focus', refresh)
    return () => {
      request?.abort()
      clearInterval(interval)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  useEffect(() => {
    saveFeedPreferences(accountId, preferences)
  }, [accountId, preferences])

  const move = useCallback(direction => {
    const next = clips[Math.max(0, Math.min(position + direction, clips.length - 1))]
    if (next) setSelectedId(next.id)
  }, [clips, position])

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

  const wheelMove = useRef(move)
  useEffect(() => { wheelMove.current = move }, [move])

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
      wheelMove.current(Math.sign(amount))
    }
    stage.addEventListener('wheel', handleWheel, { passive: false })
    return () => stage.removeEventListener('wheel', handleWheel)
  }, [Boolean(clip)])

  useEffect(() => {
    setPlaying(false)
    setVideoError(false)
    if (videoSrc && !document.querySelector('dialog[open]')) video.current?.play().catch(() => {})
  }, [clip?.id, videoSrc])

  function openInterests() {
    video.current?.pause()
    setDraft(preferences.interests)
    interests.current.showModal()
  }

  function applyInterests(selected) {
    const next = { ...preferences, configured: true, interests: selected }
    setPreferences(next)
    setQueue(current => rankClips(current, next))
    setTab('for-you')
    setSelectedId(null)
    interests.current.close()
  }

  function changeTab(next) {
    if (tab === next) return
    setSelectedId(null)
    setTab(next)
  }

  function openPost() {
    video.current?.pause()
    if (canPost) composer.current.showModal()
    else onLogIn()
  }

  function showPosted(post) {
    feedVersion.current++
    setCommunityStatus('ready')
    setQueue(current => [post, ...current.filter(item => item.id !== post.id)])
    setTab('community')
    setFriendFilter('')
    setSelectedId(post.id)
    setNotice('Your video is in the community feed.')
  }

  async function removePost() {
    if (!clip || removing) return
    setRemoving(true)
    setRemoveError('')
    try {
      await removeCommunityPost(accountId, clip.id)
      feedVersion.current++
      setQueue(current => current.filter(item => item.id !== clip.id))
      setSelectedId(null)
      setNotice('Your post was removed.')
      removal.current.close()
    } catch (error) {
      setRemoveError(error.message)
    } finally { setRemoving(false) }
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
        <p>Scroll, swipe, or use the controls to discover dance videos.</p>
      </div>
      <div className="feed-controls">
        <div className="feed-tabs" role="group" aria-label="Feed view">
          <button type="button" aria-pressed={tab === 'for-you'} onClick={() => changeTab('for-you')}>For you</button>
          <button type="button" aria-pressed={tab === 'community'} onClick={() => changeTab('community')}>Community</button>
          <button type="button" aria-pressed={tab === 'saved'} onClick={() => changeTab('saved')}>Saved</button>
        </div>
        <button type="button" className="feed-interests-button" aria-haspopup="dialog" onClick={openInterests}>Edit interests</button>
        <button type="button" className="primary feed-post-button" aria-haspopup="dialog" onClick={openPost}><Icon name="plus" size={17} /> Post video</button>
      </div>
    </div>

    {tab === 'community' && canPost && <div className="community-filter">
      <label>Show videos
        <select value={friendFilter} onChange={event => { setFriendFilter(event.target.value); setSelectedId(null) }}>
          <option value="">Everyone, including friends</option>
          {friends.map(friend => <option value={friend.id} key={friend.id}>{friend.details?.name || friend.username}</option>)}
        </select>
      </label>
      <button type="button" className="feed-interests-button" onClick={onFriends}>Friends list</button>
    </div>}
    {notice && <p className="feed-post-notice" role="status">{notice}</p>}
    {clip ? <section className="feed-player" aria-label="Dance video">
      <div ref={reel} className="feed-reel" onTouchStart={startSwipe} onTouchEnd={finishSwipe}
        onTouchCancel={() => { touchStart.current = null }}>
        <video key={clip.id} ref={video} src={videoSrc} poster={clip.poster} muted={muted} playsInline loop preload="metadata"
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
          {!clip.community && <button type="button" aria-haspopup="dialog" disabled={!ready} onClick={() => { video.current?.pause(); onRecreate(clip) }}>
            <span><Icon name="loop" size={21} /></span>Recreate
          </button>}
        </div>
        <div className="feed-caption" aria-live="polite">
          <p>{clip.style}</p><h2>{clip.name}</h2>
          {clip.community ? <p>Posted by {clip.author}{clip.friendsOnly && ' · Friends only'}</p> :
            <a href={clip.source} target="_blank" rel="noreferrer">{clip.credit} · Pexels</a>}
        </div>
        <button type="button" className="feed-audio" aria-pressed={!muted} onClick={() => setMuted(value => !value)}>{muted ? 'Unmute' : 'Mute'}</button>
      </div>
      <nav className="feed-navigation" aria-label="Clip navigation">
        <button type="button" className="secondary" disabled={position === 0} onClick={() => move(-1)}>Previous</button>
        <span aria-live="polite">{position + 1} of {clips.length}</span>
        <button type="button" className="primary" disabled={position === clips.length - 1} onClick={() => move(1)}>Next</button>
      </nav>
      {clip.community && !clip.friendsOnly && !clip.projectVideo && ownsCommunityPost(accountId, clip.id) && <button type="button" className="feed-remove"
        onClick={() => { video.current?.pause(); setRemoveError(''); removal.current.showModal() }}>Remove my post</button>}
      <FeedNote key={clip.id} dialog={note} clip={clip} note={preferences.notes[clip.id]}
        onSave={text => setPreferences(current => ({ ...current, notes: { ...current.notes, [clip.id]: text } }))} />
    </section> : <div className="feed-empty">
      {tab === 'community' ? <>
        {friendFilter ? <>
          <h2>{friendVideos.loading ? 'Loading shared videos…' : friendVideos.error ? 'Shared videos are unavailable' : `No videos shared by ${friendLabel || 'this friend'}`}</h2>
          {!friendVideos.loading && !friendVideos.error && <p>Friends’ videos appear here when they set a project to Friends only.</p>}
        </> : <>
          <h2>{communityStatus === 'loading' || friendVideos.loading ? 'Loading community videos…' : communityStatus === 'unavailable' ? 'Community videos are unavailable' : 'No community posts yet'}</h2>
          {communityStatus === 'ready' && !friendVideos.loading && <button type="button" className="secondary" onClick={openPost}>Post the first video</button>}
        </>}
      </> : waitingForSavedPost ? <h2>Loading your saved video…</h2> : <>
        <h2>No saved clips yet</h2><p>Save a clip to find it here.</p>
        <button type="button" className="secondary" onClick={() => changeTab('for-you')}>Back to For you</button>
      </>}
    </div>}

    {canPost && <FeedPostDialog dialog={composer} accountId={accountId} author={author} topics={options} onPosted={showPosted} onClose={() => video.current?.play().catch(() => {})} />}
    <dialog ref={removal} className="login-dialog feed-dialog" aria-labelledby="remove-post-title"
      onCancel={event => { if (removing) event.preventDefault() }}>
      <h2 id="remove-post-title">Remove this post?</h2>
      <p className="feed-dialog-description">This removes the video from other people’s feeds.</p>
      {removeError && <p className="login-error" role="alert">{removeError}</p>}
      <div className="post-fields">
        <button type="button" className="secondary" disabled={removing} onClick={() => removal.current.close()}>Cancel</button>
        <button type="button" className="primary" disabled={removing} onClick={removePost}>{removing ? 'Removing…' : 'Remove post'}</button>
      </div>
    </dialog>

    <InterestsDialog dialog={interests} selected={draft} setSelected={setDraft} onApply={applyInterests}
      onClose={() => video.current?.play().catch(() => {})} />
  </main>
}
