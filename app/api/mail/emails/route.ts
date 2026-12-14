import { BRAND } from '@/lib/brand'
import { NextResponse } from 'next/server'
import { matchesQuery, parseQuery } from '@/app/mail/search'
import { adminRefusal, FORWARD_RECIPIENTS, mailAuthGuard, resolveAccount } from '@/lib/dev-auth'
import { scopeFor } from '@/lib/scope'
import { changeableSentIds } from '@/lib/sent-access'
import { readSentFlags, setSentFlags, readPixelOpens, readSentMeta, readSentOrigins, setSentMetaOwner, listAccounts, readSentArchive, sentConversations, setSentJoinedTo, type SentFlags, type SentMeta } from '@/lib/mailbox'

const SHARED_ADDRESS = BRAND.supportEmail.replace(/^.*<|>$/g, '').trim().toLowerCase()

function fromAddressOf(email: SentEmail): string {
  return (email.from.match(/<([^>]+)>/)?.[1] ?? email.from).trim().toLowerCase()
}

export const runtime = 'nodejs'

type SentEmail = { id: string; from: string; to: string[]; subject: string; createdAt: string; scheduledAt: string | null; lastEvent: string; attachmentCount: number; providerId: string | null }

const KNOWN_AUTO_SUBJECTS = new Set([`Reset your ${BRAND.name} Mail password`])

/** Heuristic for pre-existing automated sends that predate owner/auto tagging. */
function looksAutomated(email: SentEmail): boolean {
  if (KNOWN_AUTO_SUBJECTS.has(email.subject)) return true
  const internal = new Set(
    FORWARD_RECIPIENTS
      .map(addr => addr.trim().toLowerCase())
      .filter(Boolean),
  )
  const recipients = email.to
    .map(entry => (entry.match(/<([^>]+)>/)?.[1] ?? entry).trim().toLowerCase())
    .filter(Boolean)
  return recipients.length > 0 && recipients.every(addr => internal.has(addr))
}

export async function GET(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard

  const account = await resolveAccount(req)
  const rawQuery = new URL(req.url).searchParams.get('q')?.trim() ?? ''
  const parsedQuery = rawQuery ? parseQuery(rawQuery) : null
  const query = parsedQuery && !parsedQuery.isEmpty ? parsedQuery : null
  const SEARCH_LIMIT = 400
  // Read our own archive rather than the provider's list: the history stays ours across
  // a provider switch, and every send is written here at send time.
  // Meta is looked up only for the archive rows being returned, so fetch those first.
  const ownerScope = scopeFor(account, new URL(req.url).searchParams.get('mailbox'))
  const pageLimit = Math.min(Math.max(Number(new URL(req.url).searchParams.get('limit')) || 0, 0), 500)
  const before = new URL(req.url).searchParams.get('before')
  const archive = await readSentArchive({
    ownerAddress: ownerScope,
    sharedAddress: SHARED_ADDRESS,
    query,
    limit: query ? SEARCH_LIMIT : pageLimit || 500,
    before: query ? null : before,
    // Automated sends are shown rather than hidden, tagged so the list can say so.
    includeAuto: true,
  }).catch(() => [])
  const [flags, opens, sentMeta, accounts, origins] = await Promise.all([
    readSentFlags().catch(() => ({})),
    readPixelOpens().catch(() => ({})),
    readSentMeta(archive.map(item => item.id)).catch(() => ({})),
    listAccounts().catch(() => []),
    readSentOrigins(archive.map(item => item.id)).catch(() => ({})),
  ])

  const archiveById = new Map(archive.map(item => [item.id, item]))
  const flagOf = flags as Record<string, { starred?: boolean; archived?: boolean; trashed?: boolean; labels?: string[]; unread?: boolean }>
  const all: SentEmail[] = archive.map(item => ({
    id: item.id,
    from: item.from,
    to: item.to,
    subject: item.subject || '(no subject)',
    createdAt: item.createdAt,
    scheduledAt: null,
    lastEvent: item.lastEvent ?? '',
    attachmentCount: item.attachmentCount ?? 0,
    providerId: item.providerId ?? null,
  }))

  // Sent mail is scoped the same way the inbox is, including the one address a
  // deployment may name as able to read every account.

  // Ownership is the sender identity: the `from` address if it's an accessor's, else the
  // shared inbox (admin). This attributes historical sends (all from hello@) correctly.
  const accountAddresses = new Set(accounts.filter(entry => entry.address).map(entry => entry.address!.toLowerCase()))
  const metaMap = sentMeta as Record<string, SentMeta>
  const sentOwner = (email: SentEmail): string => {
    // An explicit assignment wins; otherwise the sender identity is the `from` address.
    const assigned = metaMap[email.id]?.owner
    if (assigned) return assigned
    const from = fromAddressOf(email)
    return accountAddresses.has(from) ? from : SHARED_ADDRESS
  }

  const isAutomated = (email: SentEmail): boolean => {
    const meta = metaMap[email.id]
    // Sends that predate the tagging carry no meta row, so they are still read by shape.
    return meta ? meta.isAuto : looksAutomated(email)
  }

  const emails = all
    .filter(email => {
      if (ownerScope) return sentOwner(email) === ownerScope
      return true
    })
    .map(email => ({
      ...email,
      owner: sentOwner(email),
      inReplyTo: metaMap[email.id]?.inReplyTo ?? null,
      joinedTo: metaMap[email.id]?.joinedTo ?? null,
      isAuto: isAutomated(email),
    }))
    .filter(email =>
      !query ||
      matchesQuery(query, {
        from: email.from,
        to: email.to.join(' '),
        cc: (archiveById.get(email.id)?.cc ?? []).join(' '),
        bcc: (archiveById.get(email.id)?.bcc ?? []).join(' '),
        subject: email.subject,
        body: archiveById.get(email.id)?.text ?? '',
        filenames: '',
        date: new Date(email.createdAt).getTime(),
        size: null,
        read: !flagOf[email.id]?.unread,
        starred: Boolean(flagOf[email.id]?.starred),
        hasAttachment: (email.attachmentCount ?? 0) > 0,
        labels: flagOf[email.id]?.labels ?? [],
        folder: flagOf[email.id]?.trashed ? 'trash' : flagOf[email.id]?.archived ? 'archive' : 'sent',
      }),
    )

  const conversations = await sentConversations(emails).catch(() => new Map<string, { key: string; count: number }>())
  const grouped = emails.map(email => ({
    ...email,
    conversation: conversations.get(email.id)?.key ?? email.id,
    conversationCount: conversations.get(email.id)?.count ?? 1,
  }))
  const truncated = Boolean(query) && archive.length >= SEARCH_LIMIT
  if (!pageLimit || query) return NextResponse.json({ ok: true, emails: grouped, flags, opens, origins, searched: Boolean(query), truncated })
  const pageIds = new Set(archive.map(item => item.id))
  const onPage = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([id]) => pageIds.has(id)))
  const nextCursor = archive.length === pageLimit ? archive[archive.length - 1].createdAt : null
  return NextResponse.json({ ok: true, emails: grouped, flags: onPage(flags), opens: onPage(opens), origins, searched: false, truncated, nextCursor })
}

export async function PATCH(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  let body: { id?: string; ids?: string[]; owner?: string; joinedTo?: string } & SentFlags
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }
  const ids = body.ids ?? (body.id ? [body.id] : [])
  if (!ids.length) return NextResponse.json({ ok: false, error: 'id or ids is required' }, { status: 400 })

  // Reassigning a message to a mailbox is admin-only.
  if (body.owner !== undefined) {
    const refused = await adminRefusal(await resolveAccount(req))
    if (refused) return refused
    await Promise.all(ids.map(id => setSentMetaOwner(id, body.owner!)))
    return NextResponse.json({ ok: true })
  }

  if (typeof body.joinedTo === 'string' && body.joinedTo) {
    const changeable = await changeableSentIds(await resolveAccount(req), [...ids, body.joinedTo])
    if (!changeable.includes(body.joinedTo)) return NextResponse.json({ ok: false, error: 'Conversation not found' }, { status: 404 })
    await Promise.all(ids.filter(id => changeable.includes(id) && id !== body.joinedTo).map(id => setSentJoinedTo(id, body.joinedTo!)))
    return NextResponse.json({ ok: true })
  }
  const flags: SentFlags = {}
  if (body.starred !== undefined) flags.starred = body.starred
  if (body.archived !== undefined) flags.archived = body.archived
  if (body.trashed !== undefined) flags.trashed = body.trashed
  if (body.unread !== undefined) flags.unread = Boolean(body.unread)
  if (body.labels !== undefined) {
    if (!Array.isArray(body.labels) || body.labels.some(label => typeof label !== 'string' || label.length > 64) || body.labels.length > 50) {
      return NextResponse.json({ ok: false, error: 'labels must be a list of short names' }, { status: 400 })
    }
    flags.labels = body.labels
  }
  if (body.snoozedUntil !== undefined) {
    if (body.snoozedUntil !== null && Number.isNaN(Date.parse(String(body.snoozedUntil)))) {
      return NextResponse.json({ ok: false, error: 'snoozedUntil must be a date or null' }, { status: 400 })
    }
    flags.snoozedUntil = body.snoozedUntil === null ? null : new Date(String(body.snoozedUntil)).toISOString()
  }
  const changeable = await changeableSentIds(await resolveAccount(req), ids)
  await Promise.all(changeable.map(id => setSentFlags(id, flags)))
  return NextResponse.json({ ok: true })
}
