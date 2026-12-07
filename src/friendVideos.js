import { useEffect, useState } from 'react'
import { loadFriendVideos, subscribeSocialChanges } from './storage.js'

const empty = { clips: [], loading: false, error: false }

export function useFriendVideos(accountId) {
  const [collection, setCollection] = useState(accountId ? { ...empty, loading: true } : empty)
  useEffect(() => {
    if (!accountId) return
    let current = 0
    async function refresh() {
      const request = ++current
      try {
        const clips = await loadFriendVideos(accountId)
        if (request === current) setCollection(previous => {
          const known = new Map(previous.clips.map(clip => [clip.id, clip.file]))
          return { clips: clips.map(clip => ({ ...clip, file: known.get(clip.id) || clip.file })), loading: false, error: false }
        })
      } catch {
        if (request === current) setCollection({ ...empty, error: true })
      }
    }
    const unsubscribe = subscribeSocialChanges(refresh)
    window.addEventListener('focus', refresh)
    refresh()
    return () => {
      current++
      unsubscribe()
      window.removeEventListener('focus', refresh)
    }
  }, [accountId])
  return collection
}
