import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const maxBytes = 50 * 1024 * 1024
const videoTypes = new Set(['video/mp4', 'video/webm'])
const postId = /^post-[0-9a-f-]{36}$/
const postToken = /^[0-9a-f-]{36}$/

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function send(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(data))
}

function digest(token) {
  return createHash('sha256').update(token).digest('hex')
}

function publicPost(record) {
  const { id, name, style, author, createdAt } = record
  return { id, name, style, author, createdAt, community: true, projectVideo: record.projectVideo === true, src: `/api/community-posts/${id}/video` }
}

async function readPost(directory, id) {
  try {
    return JSON.parse(await readFile(join(directory, id, 'post.json'), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function parsePost(request, id) {
  const type = request.headers['content-type']
  const token = request.headers['x-dance-owner']
  if (!videoTypes.has(type)) throw new RequestError(415, 'Choose an MP4 or WebM video.')
  if (!postToken.test(token || '')) throw new RequestError(400, 'Missing post owner key.')
  if (Number(request.headers['content-length']) > maxBytes) throw new RequestError(413, 'Choose a video under 50 MB.')

  let metadata
  try { metadata = JSON.parse(decodeURIComponent(request.headers['x-dance-post'] || '')) } catch {
    throw new RequestError(400, 'Add a title, dance style, and practice format.')
  }
  const { name, danceStyle, format, author } = metadata || {}
  const fields = [[name, 80], [danceStyle, 30], [author, 45]]
  if (fields.some(([value, max]) => typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f]/.test(value)) ||
      danceStyle.includes(' · ') || !['Solo', 'Partner', 'Group'].includes(format)) {
    throw new RequestError(400, 'Check the title, dance style, and practice format.')
  }
  return {
    id, name: name.trim(), style: `${danceStyle.trim()} · ${format}`, author: author.trim(),
    type, ownerHash: digest(token), createdAt: Date.now(), projectVideo: metadata.projectVideo === true,
  }
}

async function publish(request, directory, record) {
  const existing = await readPost(directory, record.id)
  if (existing) {
    if (existing.ownerHash === record.ownerHash) return existing
    throw new RequestError(409, 'This post already exists.')
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temporary = await mkdtemp(join(directory, '.upload-'))
  const movie = join(temporary, 'video')
  try {
    let total = 0
    let oversized = false
    const limit = new Transform({
      transform(chunk, _encoding, callback) {
        total += chunk.length
        oversized ||= total > maxBytes
        callback(null, oversized ? undefined : chunk)
      },
    })
    // Stream uploads to disk and discard additional bytes after the cap.
    await pipeline(request, limit, createWriteStream(movie, { mode: 0o600 }))
    if (oversized) throw new RequestError(413, 'Choose a video under 50 MB.')

    const file = await open(movie, 'r')
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(12), 0, 12, 0)
      const valid = record.type === 'video/mp4' ? buffer.toString('ascii', 4, 8) === 'ftyp' : buffer.readUInt32BE(0) === 0x1a45dfa3
      if (bytesRead < 12 || !valid) throw new RequestError(415, 'The selected file is not a supported MP4 or WebM video.')
    } finally { await file.close() }
    await writeFile(join(temporary, 'post.json'), JSON.stringify(record), { mode: 0o600 })
    try {
      await rename(temporary, join(directory, record.id))
    } catch (error) {
      if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error
      const winner = await readPost(directory, record.id)
      if (winner?.ownerHash === record.ownerHash) return winner
      throw new RequestError(409, 'This post already exists.')
    }
    return record
  } finally { await rm(temporary, { recursive: true, force: true }) }
}

async function sendVideo(request, response, directory, record) {
  const filename = join(directory, record.id, 'video')
  const { size } = await stat(filename)
  const headers = { 'Content-Type': record.type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }
  const range = request.headers.range
  let start = 0
  let end = size - 1
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]))
    }
    if (!match || !(match[1] || match[2]) || start >= size || start > end) {
      response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end()
      return
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  }
  response.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 })
  if (request.method === 'HEAD') response.end()
  else await pipeline(createReadStream(filename, { start, end }), response)
}

export function communityFeedMiddleware(directory = process.env.DANCE_FEED_DIR || join(homedir(), '.dance-replay', 'feed')) {
  return async (request, response, next) => {
    const pathname = request.url?.split('?')[0]
    if (pathname !== '/api/community-posts' && !pathname?.startsWith('/api/community-posts/')) return next()
    try {
      const [, , , id, resource, extra] = pathname.split('/')
      const { method } = request
      if (method === 'GET' && !id && pathname === '/api/community-posts') {
        const directories = await readdir(directory).catch(error => {
          if (error.code === 'ENOENT') return []
          throw error
        })
        const posts = await Promise.all(directories.filter(name => postId.test(name)).map(name => readPost(directory, name)))
        return send(response, 200, posts.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt).map(publicPost))
      }
      if (!postId.test(id || '') || extra !== undefined) throw new RequestError(404, 'Post not found.')
      if (method === 'PUT' && resource === undefined) {
        const record = parsePost(request, id)
        return send(response, 201, publicPost(await publish(request, directory, record)))
      }
      const record = await readPost(directory, id)
      if (!record) throw new RequestError(404, 'Post not found.')
      if ((method === 'GET' || method === 'HEAD') && resource === 'video') {
        await sendVideo(request, response, directory, record)
        return
      }
      if (method === 'DELETE' && resource === undefined) {
        if (digest(request.headers['x-dance-owner'] || '') !== record.ownerHash) throw new RequestError(403, 'Only the poster can remove this video.')
        const discarded = join(directory, `.removed-${id}`)
        await rename(join(directory, id), discarded)
        await rm(discarded, { recursive: true, force: true })
        return send(response, 200, { removed: true })
      }
      throw new RequestError(405, 'This action is not supported.')
    } catch (error) {
      if (response.destroyed || response.headersSent) return
      if (error.code === 'ENOENT') return send(response, 404, { error: 'Post not found.' })
      send(response, error.status || 500, { error: error.status ? error.message : 'The community feed could not complete this request.' })
    }
  }
}

export function communityFeedPlugin() {
  const install = server => { server.middlewares.use(communityFeedMiddleware()) }
  return { name: 'dance-replay-community-feed', configureServer: install, configurePreviewServer: install }
}
