const storagePrefix = 'dance-replay:reference-feed:'

export function clipTopics(clip) {
  const [style, format] = clip.style.split(' · ')
  return [`style:${style}`, `format:${format}`]
}

export function feedOptions(clips) {
  const topics = clips.flatMap(clipTopics)
  return {
    styles: [...new Set(topics.filter(topic => topic.startsWith('style:')))].sort(),
    formats: [...new Set(topics.filter(topic => topic.startsWith('format:')))],
  }
}

export function rankClips(clips, preferences) {
  const affinities = new Map()
  const liked = new Set(preferences.liked)
  const saved = new Set(preferences.saved)
  for (const clip of clips) {
    const engagement = Number(liked.has(clip.id)) + Number(saved.has(clip.id)) * 2
    if (!engagement) continue
    for (const topic of clipTopics(clip)) affinities.set(topic, (affinities.get(topic) || 0) + engagement)
  }

  const interests = new Set(preferences.interests)
  const scored = clips.map(clip => {
    const [style, format] = clipTopics(clip)
    const score = Number(interests.has(style)) * 10 + Number(interests.has(format)) * 5
      + Math.min(3, affinities.get(style) || 0) + Math.min(1, affinities.get(format) || 0)
    return { clip, score }
  })
  return scored.sort((a, b) => b.score - a.score).map(item => item.clip)
}

export function loadFeedPreferences(accountId) {
  const initial = { configured: false, interests: [], liked: [], saved: [], notes: {} }
  try {
    const stored = JSON.parse(localStorage.getItem(storagePrefix + accountId))
    return stored ? { ...initial, ...stored } : initial
  } catch {
    return initial
  }
}

export function saveFeedPreferences(accountId, preferences) {
  try {
    localStorage.setItem(storagePrefix + accountId, JSON.stringify(preferences))
  } catch {
    // The current feed remains usable when browser storage is unavailable.
  }
}
