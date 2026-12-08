import { NextResponse } from 'next/server'
import { maintenanceAuthorised } from '@/lib/maintenance-auth'
import { assignThreads, refreshThreadsFrom } from '@/lib/mailbox'

export const runtime = 'nodejs'
export const maxDuration = 300


export async function POST(req: Request) {
  if (!maintenanceAuthorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 403 })
  const url = new URL(req.url)
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 300) || 300, 1000)
  if (url.searchParams.get('phase') === 'refresh') {
    const owner = url.searchParams.get('afterOwner')
    const threadId = url.searchParams.get('afterThread')
    const result = await refreshThreadsFrom(owner && threadId ? { owner, threadId } : null, limit)
    return NextResponse.json({ ok: true, ...result })
  }
  const result = await assignThreads(limit)
  return NextResponse.json({ ok: true, ...result })
}
