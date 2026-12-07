import { useEffect, useRef, useState } from 'react'
import { maxPostBytes, postVideoTypes, publishCommunityPost } from './communityFeed.js'

export default function FeedPostDialog({ dialog, accountId, author, topics, onPosted, onClose }) {
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [playable, setPlayable] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const form = useRef(null)
  const intent = useRef(null)
  const active = useRef(null)

  useEffect(() => () => active.current?.abort(), [])

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function chooseVideo(event) {
    const selected = event.target.files?.[0]
    intent.current = null
    setError('')
    setPreview('')
    setFile(null)
    setPlayable(false)
    if (!selected) return
    if (!postVideoTypes.includes(selected.type) || !selected.size || selected.size > maxPostBytes) {
      setError('Choose an MP4 or WebM video up to 50 MB.')
      event.target.value = ''
      return
    }
    setFile(selected)
  }

  function reset() {
    form.current?.reset()
    intent.current = null
    setError('')
    setFile(null)
    setPreview('')
    setPlayable(false)
  }

  async function post(event) {
    event.preventDefault()
    if (active.current || !file || !playable) return
    const data = new FormData(event.currentTarget)
    const name = data.get('name').trim()
    if (!name) {
      setError('Enter a title for your video.')
      return
    }
    const controller = new AbortController()
    active.current = controller
    intent.current ||= { id: `post-${crypto.randomUUID()}`, token: crypto.randomUUID() }
    setError('')
    setPosting(true)
    try {
      const clip = await publishCommunityPost(accountId, intent.current, file, {
        name, danceStyle: data.get('danceStyle'), format: data.get('format'), author,
      }, controller.signal)
      onPosted(clip)
      dialog.current.close()
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message || 'Could not post your video. Try again.')
    } finally {
      if (!controller.signal.aborted) setPosting(false)
      active.current = null
    }
  }

  return <dialog ref={dialog} className="login-dialog feed-dialog post-dialog" aria-labelledby="post-video-title"
    onClose={() => { reset(); onClose() }} onCancel={event => { if (posting) event.preventDefault() }}>
    <h2 id="post-video-title">Post a dance video</h2>
    <p className="feed-dialog-description">Anyone who can open this Dance Replay site can watch your post.</p>
    <form ref={form} onSubmit={post}>
      <label className="login-field">Video (MP4 or WebM, up to 50 MB)
        <input type="file" accept="video/mp4,video/webm" required onChange={chooseVideo} disabled={posting} />
      </label>
      {preview && <video src={preview} controls playsInline preload="metadata" aria-label="Preview your post"
        onLoadedMetadata={() => setPlayable(true)} onError={() => { setPlayable(false); setError('This video cannot play in this browser. Choose another file.') }} />}
      <label className="login-field">Title<input name="name" required maxLength={80} placeholder="Give your dance a title" disabled={posting} /></label>
      <div className="post-fields">
        <label className="login-field">Dance style<select name="danceStyle" disabled={posting}>
          {topics.styles.map(topic => <option key={topic}>{topic.split(':')[1]}</option>)}<option>Other</option>
        </select></label>
        <label className="login-field">Practice format<select name="format" disabled={posting}>
          {topics.formats.map(topic => <option key={topic}>{topic.split(':')[1]}</option>)}
        </select></label>
      </div>
      {error && <p className="login-error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={posting || !playable}>{posting ? 'Posting…' : 'Post video'}</button>
      <button className="secondary" type="button" disabled={posting} onClick={() => dialog.current.close()}>Cancel</button>
    </form>
  </dialog>
}
