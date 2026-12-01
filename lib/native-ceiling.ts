import type { NextResponse } from 'next/server'
import { countWrongPasswords } from './mailbox'
import { rateLimitedJson } from './vela'

const HOUR_MS = 60 * 60 * 1000
export const NATIVE_WRONG_PASSWORDS_PER_HOUR = 10

// The app's header skips Turnstile and anyone can copy it, while the in-memory budgets
// reset on every deploy. Stored failures survive both, so they set the app path's ceiling.
export async function nativeAccountCeiling(email: string, now = Date.now()): Promise<NextResponse | null> {
  const failures = await countWrongPasswords(email, new Date(now - HOUR_MS).toISOString())
  if (failures < NATIVE_WRONG_PASSWORDS_PER_HOUR) return null
  return rateLimitedJson({
    message: 'Too many wrong passwords for this account. Try again in an hour, or sign in on the web.',
    scope: 'account',
    retryAfter: HOUR_MS / 1000,
  })
}
