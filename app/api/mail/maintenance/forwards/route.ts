import { NextResponse } from 'next/server'
import { maintenanceAuthorised } from '@/lib/maintenance-auth'
import { regroupForwards } from '@/lib/regroup-forwards'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(req: Request) {
  if (!maintenanceAuthorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 403 })
  const apply = new URL(req.url).searchParams.get('apply') === '1'
  const { checked, matched, unmatched } = await regroupForwards(apply)
  return NextResponse.json({ ok: true, applied: apply, checked, joined: matched.length, unmatched: unmatched.length, sample: matched.slice(0, 50) })
}
