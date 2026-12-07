const endpoint = '/api/community-posts'
const ownerPrefix = 'dance-replay:post-owner:'
export const maxPostBytes = 50 * 1024 * 1024
export const postVideoTypes = ['video/mp4', 'video/webm']

async function readResponse(response) {
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('The community feed needs a running Dance Replay server.')
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Could not connect to the community feed.')
  return data
}

export async function loadCommunityPosts(signal) {
  const posts = await readResponse(await fetch(endpoint, { signal, cache: 'no-store' }))
  if (!Array.isArray(posts)) throw new Error('Could not load the community feed.')
  return posts
}

function ownerKey(accountId, id) {
  return `${ownerPrefix}${accountId}:${id}`
}

export function ownsCommunityPost(accountId, id) {
  if (!accountId) return false
  try { return !!localStorage.getItem(ownerKey(accountId, id)) } catch { return false }
}

export async function publishCommunityPost(accountId, intent, file, metadata, signal) {
  localStorage.setItem(ownerKey(accountId, intent.id), intent.token)
  return readResponse(await fetch(`${endpoint}/${intent.id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type,
      'X-Dance-Owner': intent.token,
      'X-Dance-Post': encodeURIComponent(JSON.stringify(metadata)),
    },
    body: file,
    signal,
  }))
}

export async function removeCommunityPost(accountId, id) {
  const key = ownerKey(accountId, id)
  const token = localStorage.getItem(key)
  if (!token) throw new Error('You can only remove a post you published from this browser.')
  const response = await fetch(`${endpoint}/${id}`, { method: 'DELETE', headers: { 'X-Dance-Owner': token } })
  if (response.status !== 404) await readResponse(response)
  localStorage.removeItem(key)
}
