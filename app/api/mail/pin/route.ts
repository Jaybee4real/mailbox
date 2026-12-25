import { NextResponse } from 'next/server'
import { mailAuthGuard, resolveAccount } from '@/lib/dev-auth'
import { clearPinLock, pinState, reservePinAttempt, savePin } from '@/lib/mailbox'
import { PIN_MAX_ATTEMPTS, PIN_PATTERN, hashPin, verifyPin } from '@/lib/pin'
import { confirmOwnPassword } from '@/lib/password-check'
import { readMobileSession, revokeMobileDevice } from '@/lib/mobile-session'
import { clientKey, rateLimit } from '@/lib/rate-limit'
import { requesterContext } from '@/lib/signin'
import { guardRequest, guardSuccess, rateLimitedResponse } from '@/lib/vela'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fail = (error: string, status = 400, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status })

async function signedIn(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return { guard }
  const account = await resolveAccount(req)
  if (!account.email) return { guard: fail('Not signed in.', 401) }
  return { email: account.email }
}

const locked = (extra: Record<string, unknown> = {}) =>
  fail('Too many wrong PINs. Sign in again with your password.', 423, { locked: true, ...extra })

/** The attempt is counted before the PIN is checked, so guesses sent together cannot outrun the lock. */
async function tryPin(email: string, pin: string, hash: string | null) {
  const attempt = await reservePinAttempt(email, PIN_MAX_ATTEMPTS)
  if (!attempt) return { ok: false, locked: true, attemptsLeft: 0 }
  if (verifyPin(pin, hash)) {
    await clearPinLock(email)
    return { ok: true, locked: false, attemptsLeft: PIN_MAX_ATTEMPTS }
  }
  return { ok: false, locked: attempt.locked, attemptsLeft: Math.max(0, PIN_MAX_ATTEMPTS - attempt.failed) }
}

async function signOutDevice(req: Request, email: string) {
  const session = await readMobileSession(req).catch(() => null)
  if (session) await revokeMobileDevice(email, session.id).catch(() => {})
}

async function body(req: Request): Promise<{ pin?: string; currentPin?: string; password?: string } | null> {
  try {
    return await req.json()
  } catch {
    return null
  }
}

export async function GET(req: Request) {
  const who = await signedIn(req)
  if (who.guard) return who.guard
  const state = await pinState(who.email)
  return NextResponse.json({ ok: true, set: state.set, locked: state.locked, attemptsLeft: Math.max(0, PIN_MAX_ATTEMPTS - state.failed) })
}

export async function POST(req: Request) {
  const who = await signedIn(req)
  if (who.guard) return who.guard
  const limited = rateLimit(clientKey(req, 'pin'), 30, 15 * 60 * 1000)
  if (limited) return limited
  const input = await body(req)
  const pin = String(input?.pin ?? '')
  const state = await pinState(who.email)
  if (!state.set) return fail('No PIN is set.', 404)
  if (state.locked) return locked({ attemptsLeft: 0 })
  const requester = requesterContext(req, who.email)
  const paused = await guardRequest('pin', who.email, requester)
  if (paused) return rateLimitedResponse(paused)
  const attempt = await tryPin(who.email, pin, state.hash)
  if (attempt.ok) {
    void guardSuccess('pin', who.email, requester)
    return NextResponse.json({ ok: true })
  }
  if (attempt.locked) {
    await signOutDevice(req, who.email)
    return locked({ attemptsLeft: 0 })
  }
  return fail('Wrong PIN.', 401, { locked: false, attemptsLeft: attempt.attemptsLeft })
}

export async function PUT(req: Request) {
  const who = await signedIn(req)
  if (who.guard) return who.guard
  const limited = rateLimit(clientKey(req, 'pin'), 30, 15 * 60 * 1000)
  if (limited) return limited
  const input = await body(req)
  const pin = String(input?.pin ?? '')
  if (!PIN_PATTERN.test(pin)) return fail('The PIN must be 6 digits.')
  const state = await pinState(who.email)
  if (input?.password) {
    const confirmed = await confirmOwnPassword(who.email, String(input.password))
    if (confirmed.limited) return confirmed.limited
    if (!confirmed.ok) return fail('Your password is wrong.', 401)
    await savePin(who.email, hashPin(pin))
    return NextResponse.json({ ok: true })
  }
  if (state.locked) return locked()
  if (state.set) {
    const attempt = await tryPin(who.email, String(input?.currentPin ?? ''), state.hash)
    if (!attempt.ok) return fail('Your current PIN is wrong.', attempt.locked ? 423 : 401, { locked: attempt.locked, attemptsLeft: attempt.attemptsLeft })
  }
  await savePin(who.email, hashPin(pin))
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request) {
  const who = await signedIn(req)
  if (who.guard) return who.guard
  const limited = rateLimit(clientKey(req, 'pin'), 30, 15 * 60 * 1000)
  if (limited) return limited
  const input = await body(req)
  const state = await pinState(who.email)
  if (!state.set) return NextResponse.json({ ok: true })
  if (state.locked) return locked()
  const attempt = await tryPin(who.email, String(input?.pin ?? ''), state.hash)
  if (!attempt.ok) return fail('Wrong PIN.', attempt.locked ? 423 : 401, { locked: attempt.locked, attemptsLeft: attempt.attemptsLeft })
  await savePin(who.email, null)
  return NextResponse.json({ ok: true })
}
