import { NextResponse } from 'next/server'
import { maintenanceAuthorised } from '@/lib/maintenance-auth'
import { rejudgeStored } from '@/lib/mailbox'

export const runtime = 'nodejs'
export const maxDuration = 300


/**
 * Re-reads stored mail through the current judgement and writes back what changed, a page
 * at a time — `cursor` in the answer is the `before` for the next call.
 */
export async function POST(req: Request) {
  if (!maintenanceAuthorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 403 })
  const url = new URL(req.url)
  const result = await rejudgeStored({
    before: url.searchParams.get('before') ?? undefined,
    limit: Number(url.searchParams.get('limit') ?? 200) || 200,
    flaggedOnly: url.searchParams.get('flagged') === '1',
  })
  return NextResponse.json({ ok: true, ...result })
}
