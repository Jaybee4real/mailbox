import { NextResponse } from 'next/server'
import { mailAuthGuard, resolveAccount } from '@/lib/dev-auth'
import { outgoingKeysInUse } from '@/lib/mailbox'
import { releaseOutgoing } from '@/lib/outgoing'
import { deleteObject } from '@/lib/r2'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const guard = await mailAuthGuard(req, { duringMaintenance: true })
  if (guard) return guard
  const account = await resolveAccount(req)
  if (!account.email) return NextResponse.json({ ok: false, error: 'Not signed in.' }, { status: 401 })

  let body: { keys?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }
  const released = await releaseOutgoing(body.keys, { inUse: outgoingKeysInUse, remove: deleteObject })
  return NextResponse.json({ ok: true, released: released.length })
}
