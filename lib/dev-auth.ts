import { BRAND } from './brand'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getAccount, getAccountByAddress, getAccountPasswordHash, setAccountPassword, twoFactorState, MAIL_SEATS, type MailRole } from '@/lib/mailbox'
import { hashPassword, verifyPassword, isLegacyHash } from '@/lib/password'
import { passwordFingerprint, readSession } from '@/lib/session'
import { readMobileSession } from '@/lib/mobile-session'
import { isWatched, reportSecurityEvent } from '@/lib/security-events'
import { maintenanceRefusal, noAccessRefusal } from '@/lib/switches'

/**
 * The two original accounts. They may sign in with the email-derived default password
 * (local-part@your-domain). Everyone invited afterwards MUST set a password via their
 * invite link — no default-password fallback — so a pending invite can't be logged into.
 */
export const MAIL_ACCOUNTS = MAIL_SEATS.filter(seat => seat.role === 'admin').map(seat => seat.email)

/**
 * Inbound mail is copied to the owning account's login address when that address lives
 * somewhere else. MAIL_FORWARDING=off stops it for the whole deployment; nothing else does.
 */
export const FORWARDING_ENABLED = (process.env.MAIL_FORWARDING ?? 'on').trim().toLowerCase() !== 'off'

/** Who gets the copy when the mail belongs to no account. */
export const FORWARD_RECIPIENTS = (process.env.MAIL_FORWARD_TO ?? '')
  .split(',')
  .map(entry => entry.trim().toLowerCase())
  .filter(Boolean)

function isLegacyDefaultAccount(email: string): boolean {
  return MAIL_ACCOUNTS.includes(email.trim().toLowerCase())
}

/**
 * A seat can be named by either identifier: the account email it was created with, or the
 * mailbox address it reads. Those differ whenever someone signs in with an outside address,
 * and a person typing the mailbox they are opening should not be told it does not exist.
 */
export async function resolveSeat(identifier: string) {
  const normalized = identifier.trim().toLowerCase()
  if (!normalized) return null
  return (await getAccount(normalized)) ?? (await getAccountByAddress(normalized))
}

/** An address is a valid accessor if it exists in mail_accounts, under either identifier. */
export async function isMailAccount(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return false
  if (isLegacyDefaultAccount(normalized)) return true
  return (await resolveSeat(normalized)) !== null
}

/** Domain every mailbox address lives on. */
export const MAIL_DOMAIN = (BRAND.domain).trim().toLowerCase()

export function isLocalOrigin(req: Request): boolean {
  // origin/referer/host are client-supplied; only trust them off a deployed runtime.
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) return false
  const origin = req.headers.get('origin') ?? ''
  const referer = req.headers.get('referer') ?? ''
  const host = req.headers.get('host') ?? ''
  const localHosts = ['localhost', '127.0.0.1', '::1']
  const check = (s: string) =>
    localHosts.some((h) => s.startsWith(`http://${h}`) || s.startsWith(`https://${h}`))
  return check(origin) || check(referer) || localHosts.some((h) => host.startsWith(h))
}

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex')
}

function sameDigest(left: string, right: string): boolean {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right))
}

let decoyHash: Promise<string> | null = null

/** Spends the same scrypt time as a real check, so an unknown address answers no faster. */
async function decoyPasswordCheck(password: string): Promise<void> {
  decoyHash ??= hashPassword(randomBytes(16).toString('hex'))
  await verifyPassword(password, await decoyHash)
}

/**
 * Auth for the mail client. Accepts, in order: localhost, the legacy single-admin
 * env hashes, and the two named mail accounts (custom password from Blob, else the
 * email-derived default). Async because custom passwords live in the Blob store.
 */
export async function verifyMailAuth(
  email: string,
  password: string,
): Promise<{ ok: boolean; email?: string; error?: string }> {
  const normalized = email.trim().toLowerCase()

  const emailHashEnv = process.env.DEV_ADMIN_EMAIL_HASH ?? ''
  const passwordHashEnv = process.env.DEV_ADMIN_PASSWORD_HASH ?? ''
  if (emailHashEnv && passwordHashEnv) {
    if (sameDigest(sha256(email), emailHashEnv) && sameDigest(sha256(password), passwordHashEnv)) {
      // The env pair is a password, not an identity: it opens an address this deployment
      // actually hosts, never an arbitrary one. The same pair installed on two tenants
      // would otherwise be one key to both mailboxes.
      const seat = await resolveSeat(normalized)
      if (seat && !isWatched(normalized, seat.email, seat.address)) return { ok: true, email: seat.email }
      if (isLegacyDefaultAccount(normalized)) return { ok: true, email: normalized }
      return { ok: false, error: 'Invalid credentials' }
    }
  }

  const account = await resolveSeat(normalized)
  const legacy = isLegacyDefaultAccount(normalized)
  if ((!account && !legacy) || isWatched(normalized, account?.email, account?.address)) {
    await decoyPasswordCheck(password)
    return { ok: false, error: 'Invalid credentials' }
  }

  // Everything downstream keys on the account email, so an address sign-in resolves to it
  // before a session is issued — otherwise the session names a seat no lookup can find.
  const identity = account?.email ?? normalized
  const custom = account?.hasPassword ? await getAccountPasswordHash(identity) : undefined

  if (custom) {
    if (await verifyPassword(password, custom)) {
      // Anyone still on an unsalted digest is upgraded the moment they sign in,
      // so the weak hashes drain out of the table without a migration.
      if (isLegacyHash(custom)) {
        await setAccountPassword(identity, await hashPassword(password)).catch(() => {})
      }
      return { ok: true, email: identity }
    }
    return { ok: false, error: 'Invalid credentials' }
  }

  await decoyPasswordCheck(password)
  return { ok: false, error: 'Invalid credentials' }
}

/** The session tag for an address as it stands right now, for minting a fresh cookie. */
export async function currentFingerprint(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase()
  const account = await getAccount(normalized)
  const stored = account?.hasPassword ? await getAccountPasswordHash(normalized) : undefined
  return passwordFingerprint(stored)
}

/**
 * A session cookie only counts while it still matches the account's current password hash,
 * so changing or resetting a password signs out every device that was already signed in.
 */
async function sessionState(req: Request): Promise<{ email: string | null; removed: boolean }> {
  const signedOut = { email: null, removed: false }
  const removed = { email: null, removed: true }
  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (bearer && isWatched(bearer)) {
    void reportSecurityEvent(req, { level: 2, kind: 'decoy-key', detail: `Retired API token presented to ${new URL(req.url).pathname}` })
    return signedOut
  }
  const session = req.headers.get('authorization')?.startsWith('Bearer vm_')
    ? await readMobileSession(req) : readSession(req)
  if (!session || isWatched(session.email)) return signedOut

  const account = await getAccount(session.email)
  if (!account && !isLegacyDefaultAccount(session.email)) return removed
  if (account && account.status !== 'active') return removed

  const stored = account?.hasPassword ? await getAccountPasswordHash(session.email) : undefined
  if (session.fingerprint !== passwordFingerprint(stored)) return signedOut

  return { email: session.email, removed: false }
}

// Only the sign-in route takes a password, and it is the one that counts attempts. Accepting
// one on every request let anybody guess against any endpoint without ever being slowed down.
export async function authenticate(req: Request): Promise<string | null> {
  return (await sessionState(req)).email
}

/**
 * Resolve the acting account for owner-scoping. Never falls back to the admin owner on a
 * deployed runtime: a route that reaches here unauthenticated gets no mailbox rather than
 * everybody's, so forgetting the guard cannot hand out the shared inbox.
 */
export async function resolveAccount(
  req: Request,
): Promise<{ email: string; address: string | null; name: string | null; role: MailRole }> {
  const identity = (await authenticate(req)) ?? ''
  if (identity) {
    const account = await getAccount(identity)
    if (account) return { email: account.email, address: account.address, name: account.name ?? null, role: account.role }
    return { email: identity, address: null, name: null, role: 'member' }
  }

  // No session means no identity, on localhost as anywhere else. Standing in for the
  // admin owner here meant that signing in as one person and losing the session for any
  // reason silently showed you the shared inbox instead of theirs.
  return { email: '', address: null, name: null, role: 'member' }
}

export async function signedInAs(req: Request, email: string | null): Promise<boolean> {
  if (!email) return false
  const viewer = await authenticate(req).catch(() => null)
  return Boolean(viewer && viewer.toLowerCase() === email.toLowerCase())
}

/** Guard for mail routes: a valid session or mobile token. */
export async function mailAuthGuard(req: Request, options: { duringMaintenance?: boolean } = {}): Promise<NextResponse | null> {
  const refused = options.duringMaintenance ? null : await maintenanceRefusal()
  if (refused) return refused
  const { email, removed } = await sessionState(req)
  if (email) return null
  if (removed) return noAccessRefusal()
  return NextResponse.json({ ok: false, error: 'Authentication required' }, { status: 403 })
}

export const ADMIN_TWO_STEP_ERROR = 'Admins need two-step sign-in. Turn on an authenticator app or email codes in Settings › Security first.'

export async function adminNeedsTwoStep(account: { email: string; role: MailRole }): Promise<boolean> {
  if (account.role !== 'admin' || !account.email) return false
  const factors = await twoFactorState(account.email)
  return !factors.authenticator && !factors.email
}

export async function adminRefusal(account: { email: string; role: MailRole }, denied = 'Admin access required'): Promise<NextResponse | null> {
  if (account.role !== 'admin') return NextResponse.json({ ok: false, error: denied }, { status: 403 })
  if (await adminNeedsTwoStep(account)) {
    return NextResponse.json({ ok: false, error: ADMIN_TWO_STEP_ERROR, twoStepRequired: true }, { status: 403 })
  }
  return null
}
