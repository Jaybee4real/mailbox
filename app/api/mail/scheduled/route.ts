import { NextResponse } from 'next/server'
import { mailAuthGuard, resolveAccount } from '@/lib/dev-auth'
import { inboxScope, scopeFor } from '@/lib/scope'
import { listScheduled, cancelScheduled, dispatchNow, rescheduleSend } from '@/lib/scheduled'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const account = await resolveAccount(req)
  const scope = scopeFor(account, new URL(req.url).searchParams.get('mailbox'))
  return NextResponse.json({ ok: true, scheduled: await listScheduled(scope) })
}

export async function DELETE(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const account = await resolveAccount(req)
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!id) return NextResponse.json({ ok: false, error: 'id is required' }, { status: 400 })
  const cancelled = await cancelScheduled(id, inboxScope(account))
  if (!cancelled) {
    return NextResponse.json({ ok: false, error: 'That message is not waiting to be sent' }, { status: 404 })
  }
  const send = cancelled.send
  const draft = send
    ? {
        to: send.recipients,
        cc: send.cc,
        bcc: send.bcc,
        replyTo: send.replyTo,
        subject: send.subject,
        html: send.payload.html ?? null,
        text: send.payload.text ?? null,
        inReplyTo: send.inReplyTo,
        attachments: send.storedAttachments.length,
      }
    : null
  return NextResponse.json({ ok: true, draft })
}

export async function PATCH(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const account = await resolveAccount(req)
  const body = (await req.json().catch(() => null)) as { id?: string; scheduledAt?: string } | null
  const id = body?.id ?? new URL(req.url).searchParams.get('id') ?? ''
  const when = body?.scheduledAt ? new Date(body.scheduledAt) : null
  if (!id || !when || Number.isNaN(when.getTime())) {
    return NextResponse.json({ ok: false, error: 'id and a valid scheduledAt are required' }, { status: 400 })
  }
  if (when.getTime() <= Date.now()) {
    return NextResponse.json({ ok: false, error: 'Pick a time in the future' }, { status: 400 })
  }
  const moved = await rescheduleSend(id, inboxScope(account), when.toISOString())
  if (!moved) {
    return NextResponse.json({ ok: false, error: 'That message is not waiting to be sent' }, { status: 404 })
  }
  return NextResponse.json({ ok: true, scheduledAt: when.toISOString() })
}

/** Send a waiting message of the caller's now — the page calls this as its undo window closes. */
export async function POST(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const account = await resolveAccount(req)
  const body = (await req.json().catch(() => null)) as { id?: string; early?: boolean } | null
  const id = body?.id ?? ''
  if (!id) return NextResponse.json({ ok: false, error: 'id is required' }, { status: 400 })
  const outcome = await dispatchNow(id, inboxScope(account), { early: body?.early === true })
  if (outcome === 'sent' || outcome === 'already-sent') return NextResponse.json({ ok: true, outcome })
  const status = outcome === 'missing' ? 404 : outcome === 'not-due' ? 409 : 502
  return NextResponse.json({ ok: false, outcome }, { status })
}
