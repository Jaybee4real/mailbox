import { db, ensureMailSchema, htmlFromBucket } from '@/lib/mailbox'
import { htmlToPlainText } from '@/lib/email-html'
import { normalizeSubject } from '@/lib/threads'

const FORWARD_SUBJECT = /^\s*(?:fwd?|fw|tr)\s*:/i
const HEAD_CHARS = 120
const MIN_HEAD_CHARS = 24

export type Original = { kind: 'sent' | 'inbound'; id: string; ref: string; owner: string; subject: string; at: string }
export type ForwardMatch = { forward: string; original: Original }

export const isForwardSubject = (subject: string) => FORWARD_SUBJECT.test(subject)

export const fingerprint = (body: string) => htmlToPlainText(body).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** The forward carries the original's own words, so its opening is found inside the forward's body. */
export function carriesOriginal(forwardBody: string, originalBody: string): boolean {
  const head = fingerprint(originalBody).slice(0, HEAD_CHARS)
  return head.length >= MIN_HEAD_CHARS && fingerprint(forwardBody).includes(head)
}

const lower = (value: unknown) => String(value ?? '').trim().toLowerCase()
const bare = (value: unknown) => String(value ?? '').replace(/[<>]/g, '').trim()
const addressOf = (value: unknown) => lower(/<([^>]+)>/.exec(String(value ?? ''))?.[1] ?? value)

async function sentBody(id: string): Promise<string> {
  const rows = await db()`SELECT html, body_text FROM mail_sent WHERE id = ${id}`
  return String(rows[0]?.html || rows[0]?.body_text || '')
}

async function inboundBody(id: string): Promise<string> {
  const rows = await db()`SELECT html, body_text, json_extract(headers, '$."html-key"') AS html_key FROM mail_inbox WHERE id = ${id}`
  const row = rows[0]
  if (!row) return ''
  if (row.body_text) return String(row.body_text)
  return String(row.html || (await htmlFromBucket(row.html_key)) || '')
}

/**
 * Forwards sent before forwards carried In-Reply-To stand alone in Sent. Each one is joined
 * to the latest earlier message in the same mailbox under the same subject whose words it
 * carries; a shared subject alone never joins. Dry run unless `apply`.
 */
export async function regroupForwards(apply: boolean): Promise<{ checked: number; matched: ForwardMatch[]; unmatched: string[] }> {
  await ensureMailSchema()
  const sql = db()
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

  const forwards = sent.filter(row => !row.in_reply_to && isForwardSubject(String(row.subject ?? '')))
  const matched: ForwardMatch[] = []
  const unmatched: string[] = []
  for (const row of forwards) {
    const id = String(row.id)
    const owner = lower(row.owner) || addressOf(row.from_addr)
    const at = String(row.created_at ?? '')
    const candidates = (bySubject.get(normalizeSubject(String(row.subject ?? ''))) ?? [])
      .filter(original => original.id !== id && original.owner === owner && original.at < at)
      .sort((left, right) => right.at.localeCompare(left.at))
    if (!candidates.length) {
      unmatched.push(id)
      continue
    }
    const body = await sentBody(id)
    let found: Original | null = null
    for (const original of candidates) {
      const originalBody = original.kind === 'sent' ? await sentBody(original.id) : await inboundBody(original.id)
      if (carriesOriginal(body, originalBody)) {
        found = original
        break
      }
    }
    if (!found) {
      unmatched.push(id)
      continue
    }
    matched.push({ forward: id, original: found })
    if (apply) {
      await sql`
        INSERT INTO mail_sent_meta (email_id, owner, is_auto, in_reply_to, created_at)
        VALUES (${id}, ${owner}, 0, ${found.ref}, ${new Date().toISOString()})
        ON CONFLICT (email_id) DO UPDATE SET in_reply_to = COALESCE(mail_sent_meta.in_reply_to, excluded.in_reply_to)`
    }
  }
  return { checked: forwards.length, matched, unmatched }
}
