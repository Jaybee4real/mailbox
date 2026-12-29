import { NextResponse } from 'next/server'
import { currentSwitches } from '@/lib/switches'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({ ok: true, v: 1, ...(await currentSwitches()) }, { headers: { 'Cache-Control': 'no-store' } })
}
