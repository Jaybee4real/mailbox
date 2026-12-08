import { NextResponse } from 'next/server'
import { maintenanceAuthorised } from '@/lib/maintenance-auth'
import { regroupSent } from '@/lib/regroup-sent'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(req: Request) {
  if (!maintenanceAuthorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 403 })
  const params = new URL(req.url).searchParams
  const kind = params.get('kind') === 'replies' ? 'replies' : 'forwards'
  const apply = params.get('apply') === '1'
  const limit = Number(params.get('limit')) || undefined
  const { checked, matched, unmatched, next } = await regroupSent({ kind, apply, after: params.get('after') ?? undefined, limit })
  return NextResponse.json({ ok: true, kind, applied: apply, checked, joined: matched.length, unmatched: unmatched.length, next, sample: matched.slice(0, 20) })
}
