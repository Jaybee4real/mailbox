import { NextResponse } from 'next/server'
import { maintenanceAuthorised } from '@/lib/maintenance-auth'
import { backfillAttachments } from '@/lib/mailbox'

export const runtime = 'nodejs'
export const maxDuration = 300


export async function POST(req: Request) {
  if (!maintenanceAuthorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 403 })
  const url = new URL(req.url)
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 25) || 25, 100)
  const result = await backfillAttachments(limit, url.searchParams.get('count') === '1')
  return NextResponse.json({ ok: true, ...result })
}
