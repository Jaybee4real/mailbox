import { NextResponse } from 'next/server'
import { mailAuthGuard } from '@/lib/dev-auth'
import { searchContacts } from '@/lib/mailbox'

export const runtime = 'nodejs'

const CONTACT_DIRECTORY = 5000

export async function GET(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const params = new URL(req.url).searchParams
  if (params.get('all') === '1') {
    const contacts = await searchContacts('', { limit: CONTACT_DIRECTORY })
    return NextResponse.json({ ok: true, contacts, complete: contacts.length < CONTACT_DIRECTORY })
  }
  const contacts = await searchContacts(params.get('q') ?? '')
  return NextResponse.json({ ok: true, contacts })
}
