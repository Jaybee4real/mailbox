import { BlockedRecipientsError, bareAddress, blockedAmong } from './blocked'
import { sesLocalPart } from './threads'
import { readRateLimit, velaApiBase, velaApiKey, velaConfigProblem, type RequesterContext, type RequestPurpose } from './vela'

export type SendAttachment = { filename: string; content: string; contentType?: string; contentId?: string }

export type SendContext = RequesterContext & { purpose: RequestPurpose }

export type SendPayload = {
  from: string
  fromName?: string
  to: string[]
  cc?: string[]
  bcc?: string[]
  replyTo?: string
  subject: string
  html?: string | null
  text?: string | null
  headers?: Record<string, string>
  scheduledAt?: string
  attachments?: SendAttachment[]
  /** Set on copies that are themselves relays of mail we already hold. */
  skipArchive?: boolean
  context?: SendContext
  /** Blocked recipients the sender chose to mail anyway, for this message only. */
  sendAnyway?: string[]
}

export type SendResult = { id: string | null; providerId?: string | null; throttled?: boolean; retryAfter?: number }

export const providerConfigProblem = velaConfigProblem

const compactContext = (context: SendContext) =>
  Object.fromEntries(Object.entries(context).filter(([, value]) => typeof value === 'string' && value))

const oneLine = (value: string) => value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim()

export function velaSendBody(payload: SendPayload): Record<string, unknown> {
  const sender = oneLine(payload.from)
  const fromName = oneLine(payload.fromName ?? '').replace(/[<>"]/g, '')
  return {
    from: fromName ? `${fromName} <${sender}>` : sender,
    to: payload.to.map(oneLine),
    subject: oneLine(payload.subject),
    text: payload.text?.trim() || ' ',
    ...(payload.html ? { html: payload.html } : {}),
    ...(payload.cc?.length ? { cc: payload.cc.map(oneLine) } : {}),
    ...(payload.bcc?.length ? { bcc: payload.bcc.map(oneLine) } : {}),
    ...(payload.replyTo ? { reply_to: oneLine(payload.replyTo) } : {}),
    ...(payload.scheduledAt ? { scheduled_at: payload.scheduledAt } : {}),
    ...(payload.headers && Object.keys(payload.headers).length ? { headers: Object.fromEntries(Object.entries(payload.headers).map(([name, value]) => [oneLine(name), oneLine(value)])) } : {}),
    ...(payload.attachments?.length
      ? {
          attachments: payload.attachments.map(file => ({
            filename: oneLine(file.filename),
            content: file.content.replace(/\s+/g, ''),
            ...(file.contentType ? { content_type: oneLine(file.contentType) } : {}),
            ...(file.contentId ? { content_id: oneLine(file.contentId).replace(/^<|>$/g, '') } : {}),
          })),
        }
      : {}),
    ...(payload.sendAnyway?.length ? { override_suppression: payload.sendAnyway } : {}),
    ...(payload.context ? { context: compactContext(payload.context) } : {}),
  }
}

async function sendViaVela(payload: SendPayload): Promise<SendResult> {
  const apiKey = velaApiKey()
  if (!apiKey) throw new Error('VELA_API_KEY is not configured')
  const response = await fetch(`${velaApiBase()}/emails`, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(velaSendBody(payload)),
  })
  const blocked = await readRateLimit(response)
  if (blocked) throw blocked
  const result = (await response.json().catch(() => ({}))) as { id?: unknown; message_id?: unknown; throttled?: unknown; retry_after?: unknown; message?: unknown }
  if (!response.ok) throw new Error(typeof result.message === 'string' ? result.message : `Vela send failed (HTTP ${response.status})`)
  if (result.throttled === true) {
    const seconds = Number(result.retry_after)
    return { id: null, throttled: true, retryAfter: Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60 }
  }
  const providerId = typeof result.message_id === 'string' && result.message_id.trim() ? sesLocalPart(result.message_id) : null
  return { id: result.id ? String(result.id) : null, ...(providerId ? { providerId } : {}) }
}

/**
 * A mailbox this deployment owns that keeps a copy of everything the app sends on its own
 * behalf. Product mail is invisible otherwise: it leaves for the recipient and no account
 * here ever sees it. Skipped when the archive is already a recipient, so a message never
 * arrives twice, and skipped for anything a person wrote — their Sent folder already has it.
 */
export const archiveAddress = () => (process.env.MAIL_ARCHIVE_BCC ?? '').trim().toLowerCase()

function withArchive(payload: SendPayload): SendPayload {
  const archive = archiveAddress()
  if (!archive || payload.skipArchive) return payload
  const already = [...payload.to, ...(payload.cc ?? []), ...(payload.bcc ?? [])]
    .some(entry => entry.toLowerCase().includes(archive))
  if (already) return payload
  return { ...payload, bcc: [...(payload.bcc ?? []), archive] }
}

export async function sendMail(raw: SendPayload): Promise<SendResult> {
  const sendAnyway = new Set(raw.sendAnyway?.map(bareAddress))
  const blocked = (await blockedAmong([...raw.to, ...(raw.cc ?? []), ...(raw.bcc ?? [])])).filter(entry => !sendAnyway.has(entry.address))
  if (blocked.length) throw new BlockedRecipientsError(blocked)
  return sendViaVela(withArchive(raw))
}
