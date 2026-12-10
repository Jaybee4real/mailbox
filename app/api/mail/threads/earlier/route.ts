import { NextResponse } from 'next/server'
import { mailAuthGuard, resolveAccount } from '@/lib/dev-auth'
import { earlierInboxConversation, joinInboxConversation, threadsLive } from '@/lib/mailbox'

export const runtime = 'nodejs'

export async function GET(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const threadId = new URL(req.url).searchParams.get('threadId')
  if (!threadId) return NextResponse.json({ ok: false, error: 'threadId is required' }, { status: 400 })
  if (!threadsLive()) return NextResponse.json({ ok: true, earlier: null })
  const account = await resolveAccount(req)
  const earlier = await earlierInboxConversation(account.address ?? ' no-address', threadId)
  return NextResponse.json({ ok: true, earlier })
}

export async function POST(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  let body: { threadId?: string; into?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }
  if (!body.threadId || !body.into) return NextResponse.json({ ok: false, error: 'threadId and into are required' }, { status: 400 })
  const account = await resolveAccount(req)
  const owner = account.address ?? ' no-address'
  const earlier = await earlierInboxConversation(owner, body.threadId)
  if (earlier?.threadId !== body.into) return NextResponse.json({ ok: false, error: 'That conversation cannot be joined' }, { status: 409 })
  await joinInboxConversation(owner, body.threadId, body.into)
  return NextResponse.json({ ok: true, threadId: body.into })
}
