/** The row id of a further mailbox's copy of one delivery. */
export const copyId = (emailId: string, owner: string) => `${emailId}~${owner}`

/** The provider's own id for a stored row, whichever mailbox's copy it is. */
export const providerEmailId = (rowId: string) => rowId.split('~')[0]

export function normalizeSubject(subject: string): string {
  return subject
    .replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function subjectKey(subject: string): string {
  return normalizeSubject(subject)
}

export function referencedIds(threadMeta: unknown): string[] {
  let meta: Record<string, unknown> = {}
  try {
    meta = typeof threadMeta === 'string' ? JSON.parse(threadMeta) : ((threadMeta ?? {}) as Record<string, unknown>)
  } catch {
    meta = {}
  }
  const tokens = `${String(meta['in-reply-to'] ?? '')} ${String(meta.references ?? '')}`.match(/<[^<>\s]+>|[^\s<>,]+@[^\s<>,]+/g) ?? []
  return [...new Set(tokens.map(token => token.replace(/[<>]/g, '').trim()).filter(Boolean))]
}

/** The Message-ID SES gives a message it sends, written the way Vela writes it. */
export function sesMessageId(localPart: string, region = process.env.AWS_SES_REGION ?? 'eu-north-1'): string {
  return `<${localPart}@${region === 'us-east-1' ? 'email' : region}.amazonses.com>`
}

export const sesLocalPart = (messageId: string): string => messageId.replace(/[<>]/g, '').trim().split('@')[0]

export const FRESH_JOIN_DAYS = 7
const FRESH_JOIN_MS = FRESH_JOIN_DAYS * 86_400_000

export type JoinCandidate = { id: string; sender: string; subject: string; at: string; fresh: boolean }

const senderKey = (sender: string) => (sender.match(/<([^>]+)>/)?.[1] ?? sender).trim().toLowerCase()

/**
 * Gmail's rule for mail with no reply headers: it joins the latest earlier message with the
 * same subject from the same sender, when that message is at most 7 days older.
 */
export function freshJoins(messages: JoinCandidate[]): Map<string, string> {
  const joins = new Map<string, string>()
  const latest = new Map<string, JoinCandidate>()
  const ordered = [...messages].sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
  for (const message of ordered) {
    const key = subjectKey(message.subject)
    if (!key) continue
    const group = `${key}\u0000${senderKey(message.sender)}`
    const previous = latest.get(group)
    if (message.fresh && previous && Date.parse(message.at) - Date.parse(previous.at) <= FRESH_JOIN_MS) joins.set(message.id, previous.id)
    latest.set(group, message)
  }
  return joins
}

export function earlierConversation<Candidate extends JoinCandidate>(message: JoinCandidate, candidates: Candidate[]): Candidate | null {
  const key = subjectKey(message.subject)
  if (!key || !message.fresh) return null
  const sender = senderKey(message.sender)
  const cutoff = Date.parse(message.at) - FRESH_JOIN_MS
  let best: Candidate | null = null
  for (const candidate of candidates) {
    if (candidate.id === message.id || Date.parse(candidate.at) >= cutoff) continue
    if (subjectKey(candidate.subject) !== key || senderKey(candidate.sender) !== sender) continue
    if (!best || Date.parse(candidate.at) > Date.parse(best.at)) best = candidate
  }
  return best
}

/** Readable and deterministic: the normalised subject plus the day the thread began. */
export function threadIdFor(key: string, firstAt: string, messageId: string): string {
  return key ? `${key}#${firstAt.slice(0, 10)}` : `msg:${messageId}`
}

export type ThreadFlags = { read?: boolean; starred?: boolean; archived?: boolean; trashed?: boolean }

type FlaggedMessage = { id: string; threadId?: string | null } & Required<ThreadFlags>

type ThreadCounts = {
  threadId: string
  unreadCount: number
  starredCount: number
  inboxCount: number
  archivedCount: number
  trashedCount: number
}

const bucketsFor = (row: Required<ThreadFlags>) => ({
  unreadCount: !row.read && !row.trashed ? 1 : 0,
  starredCount: row.starred && !row.trashed ? 1 : 0,
  inboxCount: !row.archived && !row.trashed ? 1 : 0,
  archivedCount: row.archived && !row.trashed ? 1 : 0,
  trashedCount: row.trashed ? 1 : 0,
})

const BUCKETS = ['unreadCount', 'starredCount', 'inboxCount', 'archivedCount', 'trashedCount'] as const

export function applyThreadFlagDeltas<Row extends ThreadCounts>(
  threads: Row[],
  messages: FlaggedMessage[],
  ids: string[],
  flags: ThreadFlags,
): Row[] {
  const changing = new Set(ids)
  const deltas = new Map<string, Record<(typeof BUCKETS)[number], number>>()
  for (const message of messages) {
    if (!message.threadId || !changing.has(message.id)) continue
    const before = bucketsFor(message)
    const after = bucketsFor({ ...message, ...flags })
    for (const bucket of BUCKETS) {
      if (after[bucket] === before[bucket]) continue
      const entry =
        deltas.get(message.threadId) ??
        { unreadCount: 0, starredCount: 0, inboxCount: 0, archivedCount: 0, trashedCount: 0 }
      entry[bucket] += after[bucket] - before[bucket]
      deltas.set(message.threadId, entry)
    }
  }
  if (deltas.size === 0) return threads
  return threads.map(thread => {
    const delta = deltas.get(thread.threadId)
    if (!delta) return thread
    const next = { ...thread }
    for (const bucket of BUCKETS) next[bucket] = Math.max(0, thread[bucket] + delta[bucket])
    return next
  })
}

export function applyThreadMove<Row extends ThreadCounts & { count: number }>(
  row: Row,
  flags: Pick<ThreadFlags, 'archived' | 'trashed'>,
): Row {
  if (flags.trashed === true) return { ...row, trashedCount: row.count, inboxCount: 0, archivedCount: 0, unreadCount: 0, starredCount: 0 }
  const kept = flags.trashed === false ? row.count : row.count - row.trashedCount
  const trashedCount = flags.trashed === false ? 0 : row.trashedCount
  if (flags.archived === true) return { ...row, trashedCount, archivedCount: kept, inboxCount: 0 }
  if (flags.archived === false || flags.trashed === false) return { ...row, trashedCount, archivedCount: 0, inboxCount: kept }
  return row
}
