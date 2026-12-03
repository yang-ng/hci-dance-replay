function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('dance-replay-local', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('practice')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

async function readRecord(key) {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('practice').objectStore('practice').get(key)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

async function readRecordsWithPrefix(prefix) {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`)
      const request = db.transaction('practice').objectStore('practice').getAll(range)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

async function writeRecord(method, key, value) {
  const db = await openDatabase()
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('practice', 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      transaction.objectStore('practice')[method](value, key)
    })
  } finally {
    db.close()
  }
}

function workspaceKey(accountId) {
  return accountId ? `workspace:${accountId}` : 'workspace'
}

export function loadPractice(accountId) {
  return readRecord(workspaceKey(accountId))
}

export function savePractice(practice, accountId) {
  return writeRecord('put', workspaceKey(accountId), practice)
}

export function validUsername(username) {
  return /^[a-z0-9_.-]{3,32}$/i.test(username) && username.toLowerCase() !== 'demo'
}

async function passwordHash(password, salt, iterations) {
  const input = new TextEncoder().encode(password)
  const key = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveBits'])
  const hash = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256)
  return new Uint8Array(hash)
}

export async function createLocalAccount(username, password) {
  if (!validUsername(username) || password.length < 8 || password.length > 128) throw new Error('Invalid account details')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iterations = 600_000
  const hash = await passwordHash(password, salt, iterations)
  const profile = { id: crypto.randomUUID(), username }
  try {
    await writeRecord('add', `account:${username.toLowerCase()}`, { profile, salt, iterations, hash })
    return profile
  } catch (error) {
    if (error?.name === 'ConstraintError') return null
    throw error
  }
}

export async function authenticateLocalAccount(username, password) {
  if (!validUsername(username) || !password || password.length > 128) return null
  const record = await readRecord(`account:${username.toLowerCase()}`)
  if (!record) return null
  const candidate = await passwordHash(password, record.salt, record.iterations)
  let difference = 0
  for (let i = 0; i < candidate.length; i++) difference |= candidate[i] ^ record.hash[i]
  return difference === 0 ? record.profile : null
}

export async function listLocalUsers() {
  const accounts = await readRecordsWithPrefix('account:')
  return accounts.map(({ profile }) => profile)
}

function invitationRecord(invitation) {
  const [, recipientId, senderId, projectId] = invitation.id.split(':')
  return { status: 'pending', role: 'coach', ...invitation, recipientId, senderId, projectId }
}

function changeInvitation(id, update) {
  return openDatabase().then(async db => {
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('practice', 'readwrite')
        const store = transaction.objectStore('practice')
        const request = store.get(id)
        request.onsuccess = () => {
          const next = update(request.result && invitationRecord(request.result))
          if (next) store.put(next, id)
        }
        transaction.oncomplete = resolve
        transaction.onabort = () => reject(transaction.error)
      })
    } finally {
      db.close()
    }
  })
}

export function sendReviewInvitation({ sender, recipient, project }) {
  const id = `coach-invite:${recipient.id}:${sender.id}:${project.id}`
  return changeInvitation(id, existing => existing && existing.status !== 'ignored' ? null : {
    id,
    senderName: sender.username,
    recipientName: recipient.username,
    projectName: project.name,
    role: project.mode === 'Group' ? 'group' : project.mode === 'Partner' ? 'partner' : 'coach',
    sentAt: Date.now(),
    status: 'pending',
  })
}

export async function respondToReviewInvitation(invitationId, profile, status) {
  if (status === 'accepted') {
    const record = await readRecord(invitationId)
    if (!record) throw new Error('This invitation is no longer available.')
    const invite = invitationRecord(record)
    if (invite.recipientId !== profile.id) throw new Error('This invitation is no longer available.')
    if (invite.status === 'pending') {
      const practice = await loadPractice(invite.senderId)
      if (!practice?.projects?.some(project => project.id === invite.projectId)) {
        throw new Error('This project is no longer available. You can ignore the invitation.')
      }
    }
  }
  return changeInvitation(invitationId, invitation => {
    if (invitation?.recipientId !== profile.id || invitation.status !== 'pending') return null
    return { ...invitation, status, recipientName: profile.username }
  })
}

export async function loadReviewConnections(accountId) {
  const all = (await readRecordsWithPrefix('coach-invite:')).map(invitationRecord)
  const incoming = all.filter(item => item.recipientId === accountId)
  const outgoing = all.filter(item => item.senderId === accountId && item.status === 'accepted')
  const accepted = incoming.filter(item => item.status === 'accepted')
  const workspaces = new Map()
  const shared = await Promise.all(accepted.map(async invite => {
    if (!workspaces.has(invite.senderId)) workspaces.set(invite.senderId, loadPractice(invite.senderId))
    const practice = await workspaces.get(invite.senderId)
    const project = practice?.projects?.find(item => item.id === invite.projectId)
    if (!project) return null
    const attempts = practice.attempts.filter(attempt => attempt.projectId === project.id)
    const attemptIds = new Set(attempts.map(attempt => attempt.id))
    const sharedField = invite.role === 'group' ? 'sharedWithGroup' : invite.role === 'partner' ? 'sharedWithPartner' : 'sharedWithCoaches'
    const dancerComments = practice.notes.filter(note => note[sharedField] === true && attemptIds.has(note.attempt))
    return {
      project: { ...project, id: invite.id, reviewInvite: invite },
      attempts,
      dancerComments,
      otherMembers: invite.role === 'group' ? all.filter(member =>
        member.role === 'group' && member.status === 'accepted' && member.id !== invite.id &&
        member.senderId === invite.senderId && member.projectId === invite.projectId
      ) : [],
    }
  }))
  const feedback = await Promise.all([...accepted, ...outgoing, ...shared.flatMap(item => item?.otherMembers || [])].map(async invite =>
    [invite.id, await readRecordsWithPrefix(`coach-note:${invite.id}:`)]))
  return {
    pending: incoming.filter(item => item.status === 'pending').sort((a, b) => b.sentAt - a.sentAt),
    outgoing,
    shared: shared.filter(Boolean),
    feedback: Object.fromEntries(feedback),
  }
}

export async function saveReviewFeedback(invitationId, accountId, note) {
  const record = await readRecord(invitationId)
  const invite = record && invitationRecord(record)
  if (invite?.status !== 'accepted' || invite.recipientId !== accountId) {
    throw new Error('Review invitation is unavailable')
  }
  await writeRecord('put', `coach-note:${invite.id}:${note.id}`, note)
}
