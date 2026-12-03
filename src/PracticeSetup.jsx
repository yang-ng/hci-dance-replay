import { useEffect, useRef, useState } from 'react'

const formats = [
  { id: 'Solo', count: '1', reviewMode: 'self' },
  { id: 'Partner', count: '2', reviewMode: 'partner' },
  { id: 'Group', count: '3+', reviewMode: 'group' },
]

export function isVideo(file) {
  return file?.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|ogv)$/i.test(file?.name || '')
}

export function Camera({ Icon, onUse }) {
  const preview = useRef(null)
  const stream = useRef(null)
  const recorder = useRef(null)
  const request = useRef(0)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [capture, setCapture] = useState(null)
  const [url, setUrl] = useState('')
  const [duration, setDuration] = useState(0)

  useEffect(() => () => {
    request.current += 1
    if (recorder.current?.state === 'recording') recorder.current.stop()
    stream.current?.getTracks().forEach(track => track.stop())
  }, [])

  useEffect(() => {
    if (!capture) return
    const objectUrl = URL.createObjectURL(capture)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [capture])

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Camera recording is unavailable in this browser. You can upload a recording instead.')
      return
    }
    const ticket = ++request.current
    setCapture(null)
    setUrl('')
    setError('')
    setStatus('requesting')
    setDuration(0)
    let media
    try {
      media = await navigator.mediaDevices.getUserMedia({ video: true })
      if (ticket !== request.current) {
        media.getTracks().forEach(track => track.stop())
        return
      }
      stream.current = media
      preview.current.srcObject = media
      const recording = new MediaRecorder(media)
      const chunks = []
      recorder.current = recording
      recording.ondataavailable = event => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recording.onerror = () => {
        if (ticket !== request.current) return
        media.getTracks().forEach(track => track.stop())
        setError('The recording stopped unexpectedly. Try again or upload a recording.')
        setStatus('idle')
      }
      recording.onstop = () => {
        media.getTracks().forEach(track => track.stop())
        if (ticket !== request.current) return
        if (!chunks.length) {
          setError('The camera did not produce a recording. Try again.')
          setStatus('idle')
          return
        }
        const type = recording.mimeType || chunks[0].type
        const extension = type.includes('mp4') ? 'mp4' : 'webm'
        setDuration((performance.now() - startedAt) / 1000)
        setCapture(new File(chunks, `Camera recording.${extension}`, { type }))
        setStatus('preview')
      }
      recording.start()
      const startedAt = performance.now()
      setStatus('recording')
    } catch {
      media?.getTracks().forEach(track => track.stop())
      if (ticket !== request.current) return
      setError('The camera could not be started. Check camera access or upload a recording.')
      setStatus('idle')
    }
  }

  return <div className="camera-setup">
    <video ref={preview} playsInline muted autoPlay hidden={status !== 'recording'} aria-label="Live camera preview" />
    {url && <video src={url} playsInline controls aria-label="Recorded practice preview" />}
    {error && <p className="login-error" role="alert">{error}</p>}
    <div className="camera-actions">
      {status === 'recording' ? <button type="button" className="primary" onClick={() => {
        setStatus('processing')
        recorder.current.stop()
      }}>Stop recording</button> :
        <button type="button" className={capture ? 'secondary' : 'primary'} disabled={status === 'requesting' || status === 'processing'} onClick={start}>
          <Icon name="camera" />{status === 'requesting' ? 'Opening camera…' : capture ? 'Record again' : 'Start camera recording'}
        </button>}
      {capture && <button type="button" className="primary" onClick={() => onUse(capture, duration)}>Use this recording</button>}
    </div>
  </div>
}

export default function PracticeSetup({ dialog, Icon, onCreate, recreateClip }) {
  return <dialog ref={dialog} className="create-dialog practice-setup" aria-labelledby="create-title">
    <p className="eyebrow">New project</p>
    <h2 id="create-title">{recreateClip ? `Recreate ${recreateClip.name}` : 'Start a practice'}</h2>
    <button type="button" className="login-close" onClick={() => dialog.current.close()} aria-label="Close practice setup">×</button>
    <div className="setup-formats">
      {formats.map(item => <button key={item.id} type="button" className={`setup-option ${item.id.toLowerCase()}`} onClick={() => {
        onCreate(recreateClip?.name || `${item.id} practice`, item.id,
          recreateClip ? 'reference' : item.reviewMode, recreateClip?.id)
        dialog.current.close()
      }}>
        <span className="setup-icon" aria-hidden="true">{item.count}</span>
        <strong>{item.id} practice</strong>
        <Icon name="arrow" size={17} />
      </button>)}
    </div>
  </dialog>
}
