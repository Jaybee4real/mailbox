import type { NextResponse } from 'next/server'
import { verifyMailAuth } from './dev-auth'
import { rateLimit, refundRateLimit } from './rate-limit'

const WRONG_PASSWORDS_PER_ACCOUNT = 10
const WINDOW_MS = 15 * 60 * 1000

/** Checks a signed-in person's own password, on one budget per account shared by every route that asks for it. */
export async function confirmOwnPassword(email: string, password: string): Promise<{ ok: boolean; limited: NextResponse | null }> {
  const key = `own-password:${email.trim().toLowerCase()}`
  const limited = rateLimit(key, WRONG_PASSWORDS_PER_ACCOUNT, WINDOW_MS)
  if (limited) return { ok: false, limited }
  const { ok } = await verifyMailAuth(email, password)
  if (ok) refundRateLimit(key)
  return { ok, limited: null }
}
