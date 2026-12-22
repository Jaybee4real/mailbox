import { BRAND } from '@/lib/brand'
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { providerConfigProblem, sendMail } from '@/lib/mail-provider'
import { adminRefusal, mailAuthGuard, resolveAccount } from '@/lib/dev-auth'
import { presign } from '@/lib/r2'
import { listAccounts, recordContact, recordPixel, recordSentMeta, recordSentMessage, recordSentOrigin, replyMessageId } from '@/lib/mailbox'
import { originHeaders, visitorContext } from '@/lib/client-context'
import { scheduleSend } from '@/lib/scheduled'
import { outgoingBody, shouldTrackOpens } from '@/lib/email-html'
import { adaptiveEmail } from '@/lib/color-scheme'
import { publicOrigin } from '@/lib/public-url'
import { readsAllInboxes } from '@/lib/scope'
import { BlockedRecipientsError, bareAddress as addressKey, blockedAmong } from '@/lib/blocked'
import { OUTGOING_KEY, bareContentId, dropMissingCidImages, outgoingInlineParts } from '@/lib/attachments'

export const runtime = 'nodejs'

type SendBody = {
  to?: string[]
  cc?: string[]
  bcc?: string[]
  replyTo?: string
  fromName?: string
  subject?: string
  html?: string
  text?: string
  scheduledAt?: string
  delayed?: boolean
  inReplyTo?: string
  track?: boolean
  /** Admin only: the mailbox to send on behalf of. */
  actAs?: string
  /** Blocked recipients to send to anyway, for this message only. */
  sendAnyway?: string[]
  attachments?: Array<{ filename: string; content?: string; path?: string; key?: string; contentId?: string; contentType?: string }>
}

export async function POST(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard

  const account = await resolveAccount(req)

  let body: SendBody
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }

  const seen = new Set<string>()
  const distinct = (list: string[] | undefined) =>
    (list ?? []).filter(entry => {
      const key = entry ? addressKey(String(entry)) : ''
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
  body.to = distinct(body.to)
  body.cc = distinct(body.cc)
  body.bcc = distinct(body.bcc)
  const recipients = body.to

  const chosen = new Set(Array.isArray(body.sendAnyway) ? body.sendAnyway.map(entry => addressKey(String(entry))) : [])
  const listed = await blockedAmong([...recipients, ...(body.cc ?? []), ...(body.bcc ?? [])])
  const blocked = listed.filter(entry => !chosen.has(entry.address))
  if (blocked.length) {
    return NextResponse.json({ ok: false, error: new BlockedRecipientsError(blocked).message, blocked }, { status: 422 })
  }
  if (listed.some(entry => entry.reason === 'manual')) {
    const refused = await adminRefusal(account, 'Only an admin can send to an address an admin blocked')
    if (refused) return refused
  }
  const sendAnyway = listed.length ? listed.map(entry => entry.address) : undefined

  const configProblem = providerConfigProblem()
  if (configProblem) {
    return NextResponse.json({ ok: false, error: configProblem }, { status: 500 })
  }

  // Mail goes out as the signed-in account, or, for the account that opens every inbox, as
  // one of those mailboxes. Any other claim is refused: the client can ask to send as anyone.
  const requestedActAs = body.actAs?.trim().toLowerCase() || null
  let actingAddress: string | null = null
  if (requestedActAs && requestedActAs !== account.address?.toLowerCase()) {
    const openable = readsAllInboxes(account)
      ? (await listAccounts()).filter(entry => entry.status === 'active' && entry.address).map(entry => entry.address!.toLowerCase())
      : []
    if (!openable.includes(requestedActAs)) {
      return NextResponse.json(
        { ok: false, error: 'You can only send from your own address, or from a mailbox you can open.' },
        { status: 403 },
      )
    }
    actingAddress = requestedActAs
  }
  const owner = actingAddress ?? account.address

  const fromAddress =
    actingAddress ?? account.address ?? process.env.MAIL_FROM ?? BRAND.supportEmail

  // Sending to your own address loops the message back through the inbound
  // webhook and lands it in the mailbox it came from, which reads as a delivery
  // failure to the person who sent it. Refuse it outright.
  //
  // Checked against the address actually being sent from, not account.address: an
  // accessor with no address of their own still sends as the shared inbox, and
  // that send would loop just the same.
  const senderAddress = fromAddress.replace(/^.*<|>$/g, '').trim().toLowerCase()
  if (senderAddress) {
    const everyRecipient = [...recipients, ...(body.cc ?? []), ...(body.bcc ?? [])]
      .map(entry => String(entry).replace(/^.*<|>$/g, '').trim().toLowerCase())
    if (everyRecipient.includes(senderAddress)) {
      return NextResponse.json(
        { ok: false, error: 'You cannot send a message to your own address.' },
        { status: 400 },
      )
    }
  }

  if (!recipients.length) {
    return NextResponse.json({ ok: false, error: 'At least one recipient is required' }, { status: 400 })
  }
  if (!body.subject?.trim()) {
    return NextResponse.json({ ok: false, error: 'Subject is required' }, { status: 400 })
  }
  if (!body.html?.trim() && !body.text?.trim()) {
    return NextResponse.json({ ok: false, error: 'Email body is required' }, { status: 400 })
  }

  const inline = outgoingInlineParts(
    (body.attachments ?? []).filter(entry => entry.filename && (entry.content || entry.path || entry.key)),
    body.html ?? null,
  )
  const rawAttachments = inline.files
  if (inline.html !== null) {
    body.html = dropMissingCidImages(inline.html, new Set(rawAttachments.map(entry => bareContentId(entry.contentId)).filter(Boolean)))
  }
  if (rawAttachments.length && body.scheduledAt) {
    // The message waits here rather than at a provider, and holding file bytes in the
    // queue for hours is a cost this has not taken on yet.
    return NextResponse.json(
      { ok: false, error: 'A scheduled email cannot carry attachments yet — send it now, or schedule it without files' },
      { status: 400 },
    )
  }

  // Embed each attachment as base64 content. Resend fetches `path` URLs unreliably,
  // so we pull the blob server-side (no browser body limit) and hand Resend the bytes.
  let attachments: Array<{ filename: string; content: string; contentType?: string; contentId?: string }>
  try {
    attachments = await Promise.all(
      rawAttachments.map(async entry => {
        const part = {
          ...(entry.contentId ? { contentId: entry.contentId } : {}),
          ...(entry.contentId && entry.contentType ? { contentType: entry.contentType } : {}),
        }
        if (entry.content) return { filename: entry.filename, content: entry.content, ...part }

        // Attachments live in the bucket; the key is signed here rather than trusting a
        // URL from the client, so a caller cannot point this at somewhere it should not read.
        let source: URL
        if (entry.key) {
          if (!OUTGOING_KEY.test(entry.key)) {
            throw new Error(`Unsupported attachment source for ${entry.filename}`)
          }
          source = new URL(presign(entry.key, 'GET', 300))
        } else {
          source = new URL(entry.path!)
          if (source.protocol !== 'https:' || !source.hostname.endsWith('.public.blob.vercel-storage.com')) {
            throw new Error(`Unsupported attachment source for ${entry.filename}`)
          }
        }
        const response = await fetch(source)
        if (!response.ok) throw new Error(`Could not fetch attachment ${entry.filename}`)
        const buffer = Buffer.from(await response.arrayBuffer())
        return { filename: entry.filename, content: buffer.toString('base64'), ...part }
      }),
    )
  } catch (fetchError) {
    return NextResponse.json({ ok: false, error: (fetchError as Error).message }, { status: 502 })
  }

  const bareAddress = fromAddress.includes('<') ? fromAddress : `${BRAND.name} <${fromAddress}>`
  const from = body.fromName?.trim()
    ? `${body.fromName.trim().replace(/[<>"]/g, '')} <${bareAddress.replace(/^.*<|>$/g, '')}>`
    : bareAddress
  const replyTo = body.replyTo?.trim() || owner || undefined

  // Open-tracking pixel: a 1x1 image whose load hits our endpoint, so we can tell
  // an HTML email was opened independently of Resend's own tracking.
  const origin = publicOrigin(req)
  const pixelId = shouldTrackOpens(body.track, BRAND.trackOpensDefault) ? randomUUID() : null
  const outgoingHtml = body.html?.trim() ? adaptiveEmail(outgoingBody(body.html.trim(), origin, pixelId)) : null

  // Thread the reply: In-Reply-To/References point at the inbound Message-ID so the
  // recipient's client threads it, and so future replies chain back to this conversation.
  const inReplyToId = body.inReplyTo?.trim() ? await replyMessageId(body.inReplyTo) : null

  const fromEmail = from.replace(/^.*<|>$/g, '').trim()
  const fromName = from.includes('<') ? from.slice(0, from.indexOf('<')).replace(/["']/g, '').trim() : undefined

  const sender = visitorContext(req)
  const headers = {
    ...originHeaders(sender),
    ...(inReplyToId ? { 'In-Reply-To': inReplyToId, References: inReplyToId } : {}),
  }

  const dueAt = body.scheduledAt ? new Date(body.scheduledAt) : null
  if (dueAt && !Number.isNaN(dueAt.getTime()) && dueAt.getTime() > Date.now() + 5_000) {
    // Held here, not handed over: SES has no scheduling and drops the instruction without
    // a word, so "in an hour" arrived at once. The dispatcher sends it when it is due.
    const scheduledId = await scheduleSend(owner ?? fromEmail, dueAt.toISOString(), {
      owner: owner ?? fromEmail,
      pixelId: outgoingHtml ? pixelId : null,
      subject: body.subject.trim(),
      from,
      recipients,
      cc: body.cc ?? [],
      bcc: body.bcc ?? [],
      replyTo: replyTo ? [replyTo] : [],
      inReplyTo: body.inReplyTo ?? null,
      storedAttachments: [],
      delayed: body.delayed === true,
      payload: {
        from: fromEmail,
        fromName: fromName || undefined,
        to: recipients,
        cc: body.cc,
        bcc: body.bcc,
        replyTo,
        subject: body.subject.trim(),
        html: outgoingHtml,
        text: body.text,
        headers,
        sendAnyway,
      },
    })
    await recordSentOrigin(scheduledId, owner ?? fromEmail, sender).catch(() => {})
    return NextResponse.json({ ok: true, id: scheduledId, scheduled: true, scheduledAt: dueAt.toISOString() })
  }

  let data: { id: string | null; providerId?: string | null }
  try {
    data = await sendMail({
      from: fromEmail,
      fromName: fromName || undefined,
      to: recipients,
      cc: body.cc,
      bcc: body.bcc,
      replyTo,
      subject: body.subject.trim(),
      html: outgoingHtml,
      text: body.text,
      attachments,
      headers,
      // A person's own message is already in their Sent folder; the archive is for mail the
      // app sends on its own behalf, which no one would otherwise see.
      skipArchive: true,
      sendAnyway,
    })
  } catch (sendError) {
    if (sendError instanceof BlockedRecipientsError) {
      return NextResponse.json({ ok: false, error: sendError.message, blocked: sendError.blocked }, { status: 422 })
    }
    return NextResponse.json({ ok: false, error: (sendError as Error).message }, { status: 502 })
  }

  await Promise.all([
    ...[...recipients, ...(body.cc ?? []), ...(body.bcc ?? [])].map(address => recordContact(address, null).catch(() => {})),
    outgoingHtml && pixelId && data?.id
      ? recordPixel(pixelId, data.id, recipients[0] ?? '', body.subject.trim()).catch(() => {})
      : Promise.resolve(),
    data?.id ? recordSentMeta(data.id, owner, false, body.inReplyTo ?? null).catch(() => {}) : Promise.resolve(),
    data?.id ? recordSentOrigin(data.id, owner ?? fromEmail, sender).catch(() => {}) : Promise.resolve(),
    data?.id
      ? recordSentMessage({
          id: data.id,
          from,
          to: recipients,
          cc: body.cc ?? [],
          bcc: body.bcc ?? [],
          replyTo: replyTo ? [replyTo] : [],
          subject: body.subject!.trim(),
          html: outgoingHtml,
          text: body.text ?? null,
          createdAt: new Date().toISOString(),
          providerId: data.providerId ?? null,
          // Recorded so the Sent folder and a forward read our own bucket rather than
          // the provider's, which keeps these only as long as it chooses to.
          attachments: rawAttachments
            .filter(entry => entry.key)
            .map(entry => ({ filename: entry.filename, key: entry.key, ...(entry.contentId ? { contentId: entry.contentId } : {}) })),
        }).catch(() => {})
      : Promise.resolve(),
  ])
  return NextResponse.json({ ok: true, id: data?.id, scheduledAt: body.scheduledAt ?? null })
}
