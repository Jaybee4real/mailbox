import { NextResponse } from 'next/server'
import { verifyMailAuth } from './dev-auth'
import { getAccount } from './mailbox'
import { completeSignin, listPasskeys } from './passkeys'
import { rateLimit, refundRateLimit } from './rate-limit'

const WRONG_PASSWORDS_PER_ACCOUNT = 10
const PASSKEY_TRIES_PER_ACCOUNT = 20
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

export type IdentityProof = { password?: unknown; passkey?: { challenge?: unknown; response?: unknown } | null }
export type IdentityMethods = { password: boolean; passkey: boolean }

/** How a signed-in person can prove it is still them: the password they set, or a passkey they added. */
export async function identityMethods(email: string): Promise<IdentityMethods> {
  const [account, passkeys] = await Promise.all([getAccount(email), listPasskeys(email)])
  return { password: Boolean(account?.hasPassword), passkey: passkeys.length > 0 }
}

/** Asks for a fresh password or passkey before a change a stolen session must not make. Null once confirmed. */
export async function refuseUnconfirmed(email: string, proof: IdentityProof): Promise<NextResponse | null> {
  if (proof.passkey) {
    const limited = rateLimit(`own-passkey:${email.trim().toLowerCase()}`, PASSKEY_TRIES_PER_ACCOUNT, WINDOW_MS)
    if (limited) return limited
    const owner = await completeSignin(proof.passkey.challenge, proof.passkey.response).catch(() => null)
    return owner?.toLowerCase() === email.trim().toLowerCase() ? null : unconfirmed('That passkey did not work for this account. Try again.', await identityMethods(email))
  }
  if (typeof proof.password === 'string' && proof.password) {
    const { ok, limited } = await confirmOwnPassword(email, proof.password)
    if (limited) return limited
    return ok ? null : unconfirmed('That is not your password.', await identityMethods(email))
  }
  const methods = await identityMethods(email)
  if (methods.password) return unconfirmed(methods.passkey ? 'Enter your password or use a passkey to make this change.' : 'Enter your password to make this change.', methods)
  if (methods.passkey) return unconfirmed('Use a passkey to make this change.', methods)
  return unconfirmed('This account has no password or passkey yet. Ask an administrator of your workspace for a link to set a password, then try again.', methods)
}

const unconfirmed = (error: string, confirmWith: IdentityMethods) =>
  NextResponse.json({ ok: false, code: 'confirm_identity', error, confirmWith }, { status: 403 })
