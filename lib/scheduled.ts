import { BRAND } from '@/lib/brand'
import { absoluteUrls, htmlToPlainText } from '@/lib/email-html'
import { BlockedRecipientsError } from '@/lib/blocked'
import { randomUUID } from 'node:crypto'
import { db, ensureMailSchema, recordContact, recordPixel, recordSentMeta, recordSentMessage } from '@/lib/mailbox'
import { sendMail, type SendPayload } from '@/lib/mail-provider'

/**
 * A message written now and carried later. Everything the send needs is prepared before it
 * is parked, so dispatch is only ever "hand this to the provider" — the tracking pixel, the
 * threading headers and the recipient list cannot drift between writing and sending.
 */
export type ScheduledSend = {
  payload: SendPayload
  owner: string
  pixelId: string | null
  subject: string
  from: string
  recipients: string[]
  cc: string[]
  bcc: string[]
  replyTo: string[]
  inReplyTo: string | null
  storedAttachments: Array<{ filename: string; key: string }>
  /** Held for the send delay rather than for a date someone picked. */
  delayed?: boolean
}

export type ScheduledRow = {
  id: string
  owner: string
  sendAfter: string
  status: string
  subject: string
  to: string[]
  createdAt: string
  lastError: string | null
  delayed: boolean | null
  inReplyTo: string | null
  preview: string
}

const QUOTE_START = /(?:^|\n)\s*(?:On .{4,160}? wrote:|-{5,}\s*Forwarded message)/

export function sendPreview(payload: Pick<SendPayload, 'html' | 'text'> | undefined): string {
  const plain = payload?.text?.trim() ? payload.text : htmlToPlainText(payload?.html ?? '')
  const head = plain.split(QUOTE_START)[0] ?? ''
  return head.replace(/\s+/g, ' ').trim().slice(0, 200)
}

const parse = (value: unknown): ScheduledSend | null => {
  try {
    return JSON.parse(String(value)) as ScheduledSend
  } catch {
    return null
  }
}

export async function scheduleSend(owner: string, sendAfter: string, send: ScheduledSend): Promise<string> {
  await ensureMailSchema()
  const id = randomUUID()
  await db()`
    INSERT INTO mail_scheduled (id, owner, send_after, status, payload, created_at)
    VALUES (${id}, ${owner.toLowerCase()}, ${sendAfter}, 'pending', ${JSON.stringify(send)}, ${new Date().toISOString()})`
  return id
}

export async function listScheduled(owner: string | null): Promise<ScheduledRow[]> {
  await ensureMailSchema()
  const sql = db()
  const rows = owner
    ? await sql`SELECT * FROM mail_scheduled WHERE status = 'pending' AND lower(owner) = ${owner.toLowerCase()} ORDER BY send_after`
    : await sql`SELECT * FROM mail_scheduled WHERE status = 'pending' ORDER BY send_after`
  return rows.map(row => {
    const send = parse(row.payload)
    return {
      id: String(row.id),
      owner: String(row.owner),
      sendAfter: String(row.send_after),
      status: String(row.status),
      subject: send?.subject ?? '(no subject)',
      to: send?.recipients ?? [],
      createdAt: String(row.created_at),
      lastError: row.last_error == null ? null : String(row.last_error),
      delayed: typeof send?.delayed === 'boolean' ? send.delayed : null,
      inReplyTo: send?.inReplyTo ?? null,
      preview: sendPreview(send?.payload),
    }
  })
}

/** Cancelling is only ever the owner's to do, and only while it is still waiting. */
export async function cancelScheduled(id: string, owner: string | null): Promise<{ send: ScheduledSend | null } | null> {
  await ensureMailSchema()
  const rows = owner === null
    ? await db()`UPDATE mail_scheduled SET status = 'cancelled' WHERE id = ${id} AND status = 'pending' RETURNING id, payload`
    : await db()`
        UPDATE mail_scheduled SET status = 'cancelled'
        WHERE id = ${id} AND lower(owner) = ${owner.toLowerCase()} AND status = 'pending'
        RETURNING id, payload`
  return rows.length ? { send: parse(rows[0].payload) } : null
}

/** The bookkeeping an immediate send does, so a delayed one lands in the same places. */
export async function recordSend(send: ScheduledSend, id: string | null, providerId: string | null = null): Promise<void> {
  await Promise.all([
    ...[...send.recipients, ...send.cc, ...send.bcc].map(address => recordContact(address, null).catch(() => {})),
    send.pixelId && id
      ? recordPixel(send.pixelId, id, send.recipients[0] ?? '', send.subject).catch(() => {})
      : Promise.resolve(),
    id ? recordSentMeta(id, send.owner, false, send.inReplyTo).catch(() => {}) : Promise.resolve(),
    id
      ? recordSentMessage({
          id,
          from: send.from,
          to: send.recipients,
          cc: send.cc,
          bcc: send.bcc,
          replyTo: send.replyTo,
          subject: send.subject,
          html: send.payload.html ?? null,
          text: send.payload.text ?? null,
          createdAt: new Date().toISOString(),
          attachments: send.storedAttachments,
          providerId,
        }).catch(() => {})
      : Promise.resolve(),
  ])
}

/** Moving the time is only the owner's to do, and only while it is still waiting. */
export async function rescheduleSend(id: string, owner: string | null, sendAfter: string): Promise<boolean> {
  await ensureMailSchema()
  const rows = owner === null
    ? await db()`UPDATE mail_scheduled SET send_after = ${sendAfter} WHERE id = ${id} AND status = 'pending' RETURNING id`
    : await db()`
        UPDATE mail_scheduled SET send_after = ${sendAfter}
        WHERE id = ${id} AND lower(owner) = ${owner.toLowerCase()} AND status = 'pending'
        RETURNING id`
  return rows.length > 0
}

const MAX_ATTEMPTS = 5

/**
 * Hands over every message whose time has come. Each row is claimed with a conditional
 * update before it is sent, so two runners overlapping cannot send the same mail twice.
 */
/**
 * Sends one queued message, if it is still waiting. The claim is a single conditional
 * update, so whichever caller gets there first sends it and every other caller — the
 * minute cron, the page that watched its undo window close — finds nothing to do.
 */
async function dispatchRow(row: Record<string, unknown>): Promise<'sent' | 'failed' | 'skipped'> {
  const sql = db()
  const id = String(row.id)
  const claimed = await sql`
    UPDATE mail_scheduled SET status = 'sending' WHERE id = ${id} AND status = 'pending' RETURNING id`
  if (!claimed.length) return 'skipped'

  const send = parse(row.payload)
  if (!send) {
    await sql`UPDATE mail_scheduled SET status = 'failed', last_error = 'unreadable payload' WHERE id = ${id}`
    return 'failed'
  }

  try {
    // scheduledAt is deliberately dropped: the wait already happened here.
    const { scheduledAt: _ignored, ...payload } = send.payload
    const result = await sendMail({
      ...(payload.html ? { ...payload, html: absoluteUrls(payload.html, BRAND.publicUrl) } : payload),
      skipArchive: true,
    })
    await recordSend(send, result?.id ?? null, result?.providerId ?? null)
    if (result?.id) {
      await sql`
        INSERT INTO mail_sent_origin (email_id, owner, at, ip, user_agent, device, country, region, city, timezone, language)
        SELECT ${result.id}, owner, at, ip, user_agent, device, country, region, city, timezone, language
        FROM mail_sent_origin WHERE email_id = ${id}
        ON CONFLICT (email_id) DO NOTHING`.catch(() => {})
    }
    await sql`
      UPDATE mail_scheduled SET status = 'sent', sent_id = ${result?.id ?? null}, last_error = NULL WHERE id = ${id}`
    return 'sent'
  } catch (err) {
    const attempts = Number(row.attempts ?? 0) + 1
    const reason = err instanceof Error ? err.message : String(err)
    await sql`
      UPDATE mail_scheduled
      SET status = ${attempts >= MAX_ATTEMPTS || err instanceof BlockedRecipientsError ? 'failed' : 'pending'}, attempts = ${attempts}, last_error = ${reason}
      WHERE id = ${id}`
    return 'failed'
  }
}

export async function dispatchDue(limit = 25): Promise<{ due: number; sent: number; failed: number }> {
  await ensureMailSchema()
  const now = new Date().toISOString()
  const due = await db()`
    SELECT id, payload, attempts FROM mail_scheduled
    WHERE status = 'pending' AND send_after <= ${now}
    ORDER BY send_after LIMIT ${limit}`

  let sent = 0
  let failed = 0
  for (const row of due) {
    const outcome = await dispatchRow(row)
    if (outcome === 'sent') sent += 1
    if (outcome === 'failed') failed += 1
  }
  return { due: due.length, sent, failed }
}

// How early a message may be sent on its owner's say-so. It covers a page clock running a
// little ahead of ours, and no more: a message scheduled for tomorrow is not sent now
// because a page asked, which is what "Send now" and its explicit reschedule are for.
const EARLY_TOLERANCE_MS = 30_000

/**
 * The owner's page watched the undo window close. Sending then, rather than at the next
 * minute cron, is what makes "Sent" true when the page says it. Already sent counts as
 * sent: the cron may have got there first.
 */
export async function dispatchNow(id: string, owner: string | null, options: { early?: boolean } = {}): Promise<'sent' | 'already-sent' | 'not-due' | 'failed' | 'missing'> {
  await ensureMailSchema()
  const rows = owner === null
    ? await db()`SELECT id, payload, attempts, status, send_after FROM mail_scheduled WHERE id = ${id}`
    : await db()`
        SELECT id, payload, attempts, status, send_after FROM mail_scheduled
        WHERE id = ${id} AND lower(owner) = ${owner.toLowerCase()}`
  const row = rows[0]
  if (!row) return 'missing'
  if (row.status === 'sent' || row.status === 'sending') return 'already-sent'
  if (row.status !== 'pending') return 'failed'
  if (!options.early && Date.parse(String(row.send_after)) > Date.now() + EARLY_TOLERANCE_MS) return 'not-due'
  const outcome = await dispatchRow(row)
  return outcome === 'skipped' ? 'already-sent' : outcome
}
