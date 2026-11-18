import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { BRAND } from '@/lib/brand'
import { createResetToken, getAccount } from '@/lib/mailbox'
import { maintenanceAuthorised } from '@/lib/maintenance-auth'

export const runtime = 'nodejs'

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export async function POST(req: Request) {
  if (!maintenanceAuthorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 403 })
  const body = (await req.json().catch(() => null)) as { email?: unknown } | null
  const email = String(body?.email ?? '').trim().toLowerCase()
  const account = email ? await getAccount(email) : null
  if (!account) return NextResponse.json({ ok: false, error: 'No such account' }, { status: 404 })
  const token = randomBytes(32).toString('hex')
  await createResetToken(account.email, token, Date.now() + INVITE_TTL_MS)
  return NextResponse.json({ ok: true, email: account.email, address: account.address, link: `${BRAND.publicUrl}/mail/reset?token=${token}&invite=1` })
}
