import { useCallback, useEffect, useRef, useState } from 'react'
import { loadSocial, markMessagesRead, respondToFriendRequest, saveProfileDetails, sendDirectMessage, sendFriendRequest, subscribeSocialChanges } from './storage.js'
import { loadCommunityPosts } from './communityFeed.js'
import { useFriendVideos } from './friendVideos.js'
import { loadFeedPreferences } from './feedPreferences.js'
import { referenceById } from './reference.js'
import './social.css'

const blankSocial = { details: {}, friends: [], incoming: [], outgoing: [], unreadCount: 0 }
const levels = ['Beginner', 'Intermediate', 'Advanced']

export function useSocial(accountId) {
  const [data, setData] = useState(blankSocial)
  const [error, setError] = useState('')
  const version = useRef(0)
  const refresh = useCallback(async () => {
    if (!accountId) return
    const current = ++version.current
    try {
      const next = await loadSocial(accountId)
      if (current === version.current) {
        setData(next)
        setError('')
      }
    } catch {
      if (current === version.current) setError('Could not load your profile, friends, or messages.')
    }
  }, [accountId])

  useEffect(() => {
    const unsubscribe = subscribeSocialChanges(refresh)
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      version.current++
      unsubscribe()
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  return { ...data, refresh, error }
}

function displayName(user, details = user.details) {
  return details?.name || user.username
}

function Avatar({ user, details, size = '' }) {
  const photo = details?.photo
  const [url, setUrl] = useState('')
  useEffect(() => {
    setUrl('')
    if (!photo) return
    const source = URL.createObjectURL(photo)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [photo])

  return <span className={`social-avatar ${size}`} aria-hidden="true">
    {photo && url ? <img src={url} alt="" /> : displayName(user, details).slice(0, 1).toUpperCase()}
  </span>
}

function Badge({ count }) {
  return count > 0 && <span className="social-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>
}

export function SocialHeader({ profile, social, pending, Icon, onProfile, onMessages, onInvitation, onFriends }) {
  const popover = useRef(null)
  const items = [
    ...pending.map(invite => ({
      id: invite.id, from: invite.senderName, sentAt: invite.sentAt,
      summary: invite.role === 'partner' ? 'sent you a duo request' : 'sent you a review invitation',
      project: invite.projectName, open: () => onInvitation(invite),
    })),
    ...social.incoming.map(request => ({
      id: request.id, from: request.other.username, sentAt: request.sentAt,
      summary: 'sent you a friend request', open: onFriends,
    })),
  ].sort((a, b) => b.sentAt - a.sentAt)

  return <div className="header-actions social-header">
    <button className="social-icon-button" type="button" popoverTarget="dance-notifications"
      aria-label={items.length ? `Notifications (${items.length} pending)` : 'Notifications'} title="Notifications">
      <Icon name="bell" size={20} /><Badge count={items.length} />
    </button>
    <button className="social-icon-button" type="button" aria-haspopup="dialog" onClick={() => onMessages()}
      aria-label={social.unreadCount ? `Messages (${social.unreadCount} unread)` : 'Messages'} title="Messages">
      <Icon name="comment" size={20} /><Badge count={social.unreadCount} />
    </button>
    <button className="social-icon-button avatar-button" type="button" onClick={onProfile} aria-label="Profile" title="Profile">
      <Avatar user={profile} details={social.details} />
    </button>
    <section ref={popover} id="dance-notifications" popover="auto" className="notification-popover" aria-labelledby="notifications-title">
      <header><h2 id="notifications-title">Notifications</h2><span>{items.length} pending</span></header>
      {items.length ? <ul>
        {items.map(item => <li key={item.id}>
          <Avatar user={{ username: item.from }} size="avatar-small" />
          <div><p><strong>{item.from}</strong> {item.summary}.</p>{item.project && <small>{item.project}</small>}</div>
          <button className="text-button" type="button" aria-label={`Open request from ${item.from}`} onClick={() => {
            popover.current.hidePopover()
            item.open()
          }}>Open</button>
        </li>)}
      </ul> : <p className="notification-empty">You’re all caught up.</p>}
    </section>
  </div>
}

async function readAvatar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG, WebP, AVIF, or GIF under 10 MB.')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 320
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    canvas.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 320, 320)
    const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.85))
    if (!photo) throw new Error('Could not prepare that photo. Try another image.')
    return photo
  } finally {
    URL.revokeObjectURL(url)
  }
}

function ProfileEditor({ profile, social, dialog }) {
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function open() {
    setDraft({ name: '', bio: '', level: 'Beginner', photo: null, ...social.details })
    setError('')
    dialog.current.showModal()
  }

  function update(field, value) {
    setDraft(current => ({ ...current, [field]: value }))
  }

  async function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError('')
    try {
      update('photo', await readAvatar(file))
    } catch (failure) {
      setError(failure.message || 'Could not open that photo.')
    } finally { setBusy(false) }
  }

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await saveProfileDetails(profile.id, { ...draft, name: draft.name.trim(), bio: draft.bio.trim() })
      await social.refresh()
      dialog.current.close()
    } catch {
      setError('Could not save your profile. Try again.')
    } finally { setBusy(false) }
  }

  return <>
    <button type="button" className="primary" onClick={open}>Edit profile</button>
    <dialog ref={dialog} className="login-dialog social-dialog" aria-labelledby="edit-profile-title"
      onClose={() => setDraft(null)} onCancel={event => { if (busy) event.preventDefault() }}>
      <h2 id="edit-profile-title">Edit profile</h2>
      {draft && <form onSubmit={save}>
        <div className="profile-photo-editor">
          <Avatar user={profile} details={draft} size="avatar-large" />
          <label className="login-field">Profile photo<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" onChange={upload} disabled={busy} /></label>
          {draft.photo && <button type="button" className="text-button" onClick={() => update('photo', null)} disabled={busy}>Remove photo</button>}
        </div>
        <label className="login-field">Display name<input value={draft.name} maxLength={45}
          onChange={event => update('name', event.target.value)} placeholder={profile.username} /></label>
        <label className="login-field">Bio<textarea value={draft.bio} maxLength={240} rows="3"
          onChange={event => update('bio', event.target.value)} placeholder="Tell friends a little about your dancing." /></label>
        <label className="login-field">Dance level<select value={draft.level} onChange={event => update('level', event.target.value)}>
          {levels.map(level => <option key={level}>{level}</option>)}
        </select></label>
        {error && <p className="login-error" role="alert">{error}</p>}
        <div className="social-form-actions">
          <button type="button" className="secondary" onClick={() => dialog.current.close()} disabled={busy}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>Save profile</button>
        </div>
      </form>}
    </dialog>
  </>
}

function FriendList({ profile, social, onMessage, onVideos }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function add(event) {
    event.preventDefault()
    setBusy(true)
    setStatus('')
    setError('')
    try {
      const name = query.trim().toLowerCase()
      if (social.friends.some(friend => friend.username.toLowerCase() === name)) throw new Error('You’re already friends with this user.')
      if (social.outgoing.some(item => item.other.username.toLowerCase() === name)) throw new Error('You’ve already requested this friend.')
      if (social.incoming.some(item => item.other.username.toLowerCase() === name)) throw new Error('This person has already sent you a request. Accept it below.')
      await sendFriendRequest(profile, name)
      setQuery('')
      setStatus('Friend request sent.')
      await social.refresh()
    } catch (failure) {
      setError(failure.message || 'Could not send a friend request.')
    } finally { setBusy(false) }
  }

  async function respond(request, response) {
    setBusy(true)
    setError('')
    try {
      await respondToFriendRequest(request.id, profile.id, response)
      await social.refresh()
    } catch { setError('Could not update the friend request.') }
    finally { setBusy(false) }
  }

  return <section id="profile-friends" className="profile-section" aria-labelledby="friends-title" tabIndex={-1}>
    <h2 id="friends-title">Friends</h2>
    <div className="profile-card">
      <p className="social-muted">Add a friend by their Dance Replay username in this browser.</p>
      <form className="friend-form" onSubmit={add}>
        <label className="login-field">Friend’s username<input value={query} onChange={event => setQuery(event.target.value)}
          maxLength={32} autoCapitalize="none" autoComplete="off" placeholder="Enter a username" required /></label>
        <button type="submit" className="primary" disabled={busy || !query.trim()}>Add friend</button>
      </form>
      {status && <p role="status">{status}</p>}
      {error && <p className="login-error" role="alert">{error}</p>}
      {social.incoming.length > 0 && <ul className="social-list" aria-label="Incoming friend requests">
        {social.incoming.map(request => <li key={request.id}>
          <Avatar user={request.other} size="avatar-small" />
          <div><strong>@{request.other.username}</strong><small>Friend request</small></div>
          <div className="social-form-actions">
            <button className="secondary" type="button" disabled={busy} onClick={() => respond(request, 'ignored')}>Ignore</button>
            <button className="primary" type="button" disabled={busy} onClick={() => respond(request, 'accepted')}>Accept</button>
          </div>
        </li>)}
      </ul>}
      {social.outgoing.length > 0 && <ul className="social-list" aria-label="Sent friend requests">
        {social.outgoing.map(request => <li key={request.id}><Avatar user={request.other} size="avatar-small" />
          <div><strong>@{request.other.username}</strong><small>Request pending</small></div></li>)}
      </ul>}
      {social.friends.length > 0 ? <ul className="social-list" aria-label="Friend list">
        {social.friends.map(friend => <li key={friend.id}>
          <Avatar user={friend} details={friend.details} size="avatar-small" />
          <div><strong>{displayName(friend)}</strong><small>@{friend.username}</small></div>
          <div className="social-form-actions">
            <button className="secondary" type="button" aria-label={`View videos from ${displayName(friend)}`} onClick={() => onVideos(friend)}>View videos</button>
            <button className="secondary" type="button" onClick={() => onMessage(friend.id)}>Message</button>
          </div>
        </li>)}
      </ul> : <p className="social-muted">No friends yet.</p>}
    </div>
  </section>
}

export function ProfilePage({ profile, social, headingRef, onBack, onBrowse, onMessages, onFriendVideos, onSignOut, signingOut }) {
  const dialog = useRef(null)
  const feed = loadFeedPreferences(profile.id)
  const [communityPosts, setCommunityPosts] = useState([])
  const friendVideos = useFriendVideos(profile.id)
  const hasSavedPosts = feed.saved.some(id => id.startsWith('post-'))
  useEffect(() => {
    if (!hasSavedPosts) return
    const request = new AbortController()
    loadCommunityPosts(request.signal).then(setCommunityPosts).catch(() => {})
    return () => request.abort()
  }, [hasSavedPosts])
  const sharedClips = new Map([...communityPosts, ...friendVideos.clips].map(clip => [clip.id, clip]))
  const saved = feed.saved.map(id => referenceById(id) || sharedClips.get(id)).filter(Boolean)
  const styles = feed.interests.filter(topic => topic.startsWith('style:')).map(topic => topic.split(':')[1])
  return <main className="profile-page">
    <button type="button" className="text-button profile-back" onClick={onBack}>Back to projects</button>
    <h1 ref={headingRef} tabIndex={-1}>Profile</h1>
    {social.error && <p className="login-error" role="alert">{social.error}</p>}
    <section className="profile-card" aria-label="Your information">
      <div className="profile-identity">
        <Avatar user={profile} details={social.details} size="avatar-large" />
        <div><h2>{displayName(profile, social.details)}</h2><p className="social-muted">@{profile.username}</p></div>
        <div className="profile-actions">
          <ProfileEditor profile={profile} social={social} dialog={dialog} />
          <button type="button" className="secondary" onClick={onSignOut} disabled={signingOut}>Log out</button>
        </div>
      </div>
      <div className="profile-description">
        {social.details.bio && <p className="profile-bio">{social.details.bio}</p>}
        <p className="social-muted">{social.details.level || 'Beginner'} dancer</p>
        {styles.length > 0 && <ul className="profile-tags" aria-label="Dance interests">{styles.map(style => <li key={style}>{style}</li>)}</ul>}
      </div>
    </section>
    <section className="profile-section" aria-labelledby="profile-saved-title">
      <div className="profile-section-heading"><h2 id="profile-saved-title">Saved dances</h2>
        {saved.length > 0 && <button type="button" className="text-button" onClick={() => onBrowse()}>Browse dances</button>}
      </div>
      {saved.length > 0 ? <div className="profile-saved">
        {saved.map(clip => <button type="button" className="saved-dance" key={clip.id} onClick={() => onBrowse(clip.id)}>
          {clip.poster ? <img src={clip.poster} alt="" loading="lazy" /> : <span className="saved-post-label">Community video</span>}
          <strong>{clip.name}</strong><small>{clip.style}</small>
        </button>)}
      </div> : <div className="profile-empty">
        <strong>No saved dances yet</strong><p className="social-muted">Save a clip in the Dance Feed to keep it here.</p>
        <button type="button" className="primary" onClick={() => onBrowse()}>Browse dances</button>
      </div>}
    </section>
    <FriendList profile={profile} social={social} onMessage={onMessages} onVideos={onFriendVideos} />
  </main>
}

export function MessagesDialog({ profile, social, friendId, setFriendId, dialog, open, onClose, onFriends }) {
  const friend = social.friends.find(item => item.id === friendId)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const history = useRef(null)
  const unread = friend?.messages.filter(item => item.recipientId === profile.id && !item.read) || []
  const unreadIds = unread.map(item => item.id).join(',')

  useEffect(() => {
    if (!open || !unreadIds) return
    markMessagesRead(profile.id, unread).then(social.refresh).catch(() => {})
  }, [open, profile.id, unreadIds, social.refresh])

  useEffect(() => {
    if (open && history.current) history.current.scrollTop = history.current.scrollHeight
  }, [open, friend?.id, friend?.messages.length])

  async function submit(event) {
    event.preventDefault()
    if (!friend || !draft.trim()) return
    setSending(true)
    setError('')
    try {
      await sendDirectMessage(profile.id, friend.id, draft)
      setDraft('')
      await social.refresh()
    } catch (failure) {
      setError(failure.message || 'Could not send your message.')
    } finally { setSending(false) }
  }

  return <dialog ref={dialog} className="login-dialog social-dialog messages-dialog" aria-labelledby="messages-title"
    onClose={() => { setDraft(''); setError(''); onClose() }} onCancel={event => { if (sending) event.preventDefault() }}>
    <h2 id="messages-title">Messages</h2>
    <button className="login-close" type="button" aria-label="Close messages" onClick={() => dialog.current.close()} disabled={sending}>×</button>
    <p className="social-muted">Chat with friends who have an account in this browser.</p>
    {social.error && <p className="login-error" role="alert">{social.error}</p>}
    {social.friends.length ? <div className="messages-layout">
      <ul className="conversations" aria-label="Conversations">
        {social.friends.map(item => {
          const count = item.messages.filter(entry => entry.recipientId === profile.id && !entry.read).length
          return <li key={item.id}><button type="button" aria-current={friendId === item.id ? 'true' : undefined} disabled={sending}
            onClick={() => { setFriendId(item.id); setDraft(''); setError('') }}>
            <Avatar user={item} details={item.details} size="avatar-small" /><span>{displayName(item)}</span>
            {count > 0 && <small>{count} unread</small>}
          </button></li>
        })}
      </ul>
      {friend ? <section className="conversation" aria-label={`Conversation with ${displayName(friend)}`}>
        <h3>{displayName(friend)}</h3>
        <div className="message-history" ref={history} role="log" aria-label="Message history">
          {friend.messages.length ? friend.messages.map(item => <p key={item.id}
            className={item.senderId === profile.id ? 'message-bubble outgoing' : 'message-bubble'}>
            <span className="sr-only">{item.senderId === profile.id ? 'You' : displayName(friend)}: </span>{item.text}</p>) :
            <p className="social-muted">Start the conversation with a message.</p>}
        </div>
        <form className="message-compose" onSubmit={submit}>
          <label className="login-field">Message<textarea rows="2" maxLength={1000} value={draft} onChange={event => setDraft(event.target.value)} /></label>
          <button type="submit" className="primary" disabled={sending || !draft.trim()}>Send</button>
        </form>
        {error && <p className="login-error" role="alert">{error}</p>}
      </section> : <p className="social-muted">Choose a friend to open a conversation.</p>}
    </div> : <div className="profile-empty"><p className="social-muted">Add a friend to start messaging.</p>
      <button type="button" className="primary" onClick={() => { dialog.current.close(); onFriends() }}>Find friends</button></div>}
  </dialog>
}
