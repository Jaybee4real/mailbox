import { db, ensureMailSchema, htmlFromBucket } from '@/lib/mailbox'
import { htmlToPlainText } from '@/lib/email-html'
import { normalizeSubject } from '@/lib/threads'

const FORWARD_SUBJECT = /^\s*(?:fwd?|fw|tr)\s*:/i
const REPLY_SUBJECT = /^\s*re\s*:/i
const HEAD_CHARS = 120
const MIN_HEAD_CHARS = 24
const BATCH_DEFAULT = 2000

export type RegroupKind = 'forwards' | 'replies'
export type Original = { kind: 'sent' | 'inbound'; id: string; ref: string; owner: string; subject: string; at: string }
export type SentMatch = { sent: string; original: Original }

export const isForwardSubject = (subject: string) => FORWARD_SUBJECT.test(subject)
export const isReplySubject = (subject: string) => REPLY_SUBJECT.test(subject)

export const fingerprint = (body: string) => htmlToPlainText(body).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** A forward or reply carries the original's own words, so the original's opening is found inside it. */
export function carriesOriginal(laterBody: string, originalBody: string): boolean {
  const head = fingerprint(originalBody).slice(0, HEAD_CHARS)
  return head.length >= MIN_HEAD_CHARS && fingerprint(laterBody).includes(head)
}

const lower = (value: unknown) => String(value ?? '').trim().toLowerCase()
const bare = (value: unknown) => String(value ?? '').replace(/[<>]/g, '').trim()
const addressOf = (value: unknown) => lower(/<([^>]+)>/.exec(String(value ?? ''))?.[1] ?? value)

function bodyReader() {
  const cache = new Map<string, Promise<string>>()
  const read = (key: string, load: () => Promise<string>) => {
    let body = cache.get(key)
    if (!body) {
      body = load()
      cache.set(key, body)
    }
    return body
  }
  return {
    sent: (id: string) =>
      read(`sent:${id}`, async () => {
        const rows = await db()`SELECT html, body_text FROM mail_sent WHERE id = ${id}`
        return String(rows[0]?.html || rows[0]?.body_text || '')
      }),
    inbound: (id: string) =>
      read(`inbound:${id}`, async () => {
        const rows = await db()`SELECT html, body_text, json_extract(headers, '$."html-key"') AS html_key FROM mail_inbox WHERE id = ${id}`
        const row = rows[0]
        if (!row) return ''
        if (row.body_text) return String(row.body_text)
        return String(row.html || (await htmlFromBucket(row.html_key)) || '')
      }),
  }
}

/**
 * Forwards and replies sent before they carried In-Reply-To — the imported history above all —
 * stand alone in Sent. Each is joined to the latest earlier message in the same mailbox under the
 * same subject whose words it carries; a shared subject alone never joins. Runs in batches by
 * send time, so a large mailbox is walked with `after`. Dry run unless `apply`.
 */
export async function regroupSent(options: { kind: RegroupKind; apply: boolean; after?: string; limit?: number }): Promise<{
  checked: number
  matched: SentMatch[]
  unmatched: string[]
  next: string | null
}> {
  await ensureMailSchema()
  const sql = db()
  const limit = Math.min(Math.max(options.limit ?? BATCH_DEFAULT, 1), 10000)
  const after = options.after ?? ''
  const wanted = options.kind === 'forwards' ? isForwardSubject : isReplySubject
  const sent = await sql`
    SELECT s.id, s.from_addr, s.subject, s.created_at, m.owner, m.in_reply_to
    FROM mail_sent s LEFT JOIN mail_sent_meta m ON m.email_id = s.id`
  const inbound = await sql`
    SELECT id, owner, subject, received_at, json_extract(thread_meta, '$."message-id"') AS message_id FROM mail_inbox`

  const bySubject = new Map<string, Original[]>()
  const add = (original: Original) => {
    const key = normalizeSubject(original.subject)
    if (!key) return
    bySubject.set(key, [...(bySubject.get(key) ?? []), original])
  }
  for (const row of sent) {
    add({ kind: 'sent', id: String(row.id), ref: String(row.id), owner: lower(row.owner) || addressOf(row.from_addr), subject: String(row.subject ?? ''), at: String(row.created_at ?? '') })
  }
  for (const row of inbound) {
    add({ kind: 'inbound', id: String(row.id), ref: bare(row.message_id) || String(row.id), owner: lower(row.owner), subject: String(row.subject ?? ''), at: String(row.received_at ?? '') })
  }

  const pending = sent
    .filter(row => !row.in_reply_to && wanted(String(row.subject ?? '')) && `${row.created_at ?? ''}|${row.id}` > after)
    .sort((left, right) => `${left.created_at ?? ''}|${left.id}`.localeCompare(`${right.created_at ?? ''}|${right.id}`))
  const batch = pending.slice(0, limit)
  const bodies = bodyReader()
  const matched: SentMatch[] = []
  const unmatched: string[] = []
  for (const row of batch) {
    const id = String(row.id)
    const owner = lower(row.owner) || addressOf(row.from_addr)
    const at = String(row.created_at ?? '')
    const candidates = (bySubject.get(normalizeSubject(String(row.subject ?? ''))) ?? [])
      .filter(original => original.id !== id && original.owner === owner && original.at < at)
      .sort((left, right) => right.at.localeCompare(left.at))
    let found: Original | null = null
    if (candidates.length) {
      const body = await bodies.sent(id)
      for (const original of candidates) {
        const originalBody = original.kind === 'sent' ? await bodies.sent(original.id) : await bodies.inbound(original.id)
        if (carriesOriginal(body, originalBody)) {
          found = original
          break
        }
      }
    }
    if (!found) {
      unmatched.push(id)
      continue
    }
    matched.push({ sent: id, original: found })
    if (options.apply) {
      await sql`
        INSERT INTO mail_sent_meta (email_id, owner, is_auto, in_reply_to, created_at)
        VALUES (${id}, ${owner}, 0, ${found.ref}, ${new Date().toISOString()})
        ON CONFLICT (email_id) DO UPDATE SET in_reply_to = COALESCE(mail_sent_meta.in_reply_to, excluded.in_reply_to)`
    }
  }
  const last = batch[batch.length - 1]
  const next = pending.length > batch.length && last ? `${last.created_at ?? ''}|${last.id}` : null
  return { checked: batch.length, matched, unmatched, next }
}
