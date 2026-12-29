import { DISPOSABLE_EMAIL_MESSAGE, isDisposableEmail } from '@/lib/disposable-email'
import { BlockedRecipientsError } from '@/lib/blocked'
import { BRAND, ADDRESS_DOMAINS } from '@/lib/brand'
import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { mailAuthGuard, resolveAccount } from '@/lib/dev-auth'
import { createResetToken, getAccount, recordSentMeta, setRecoveryEmail } from '@/lib/mailbox'
import { sendMail } from '@/lib/mail-provider'
import { renderActionEmail, withRequestText } from '@/lib/emails'
import { publicOrigin } from '@/lib/public-url'
import { identityMethods, refuseUnconfirmed, type IdentityProof } from '@/lib/password-check'
import { clientKey, rateLimit } from '@/lib/rate-limit'
import { notifyAccountChange, requestNotice, sendContext } from '@/lib/signin'
import { VelaRateLimitError, rateLimitedResponse } from '@/lib/vela'

export const runtime = 'nodejs'

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000

export async function GET(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const identity = await resolveAccount(req)
  const account = await getAccount(identity.email)
  return NextResponse.json({
    ok: true,
    recoveryEmail: account?.recoveryEmail ?? null,
    verified: Boolean(account?.recoveryVerified),
    confirmWith: await identityMethods(identity.email),
  })
}

const OUTDATED_APP_MESSAGE = 'Update the Vela Mail app to change your recovery email, or change it on your mailbox website.'
const fromInstalledApp = (req: Request) => Boolean(req.headers.get('authorization')?.startsWith('Bearer vm_'))

function addressProblem(recovery: string): NextResponse | null {
  if (!/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(recovery)) {
    return NextResponse.json({ ok: false, error: 'That is not an email address we can send to.' }, { status: 400 })
  }
  if (isDisposableEmail(recovery)) {
    return NextResponse.json({ ok: false, error: DISPOSABLE_EMAIL_MESSAGE, code: 'disposable_email' }, { status: 400 })
  }
  // A recovery address inside the mailbox it recovers is no recovery at all: the reset
  // link would land in the inbox the person cannot open.
  if (ADDRESS_DOMAINS.includes(recovery.split('@')[1] ?? '')) {
    return NextResponse.json(
      { ok: false, error: `Use an address outside ${BRAND.name} Mail — a locked mailbox cannot receive its own reset link.` },
      { status: 400 },
    )
  }
  return null
}

export async function POST(req: Request) {
  const guard = await mailAuthGuard(req)
  if (guard) return guard
  const identity = await resolveAccount(req)
  if (!identity.email) return NextResponse.json({ ok: false, error: 'Authentication required' }, { status: 403 })

  let body: { recovery?: string | null } & IdentityProof
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }

  const recovery = (body.recovery ?? '').trim().toLowerCase()
  const before = await getAccount(identity.email)
  const previous = before?.recoveryVerified ? before.recoveryEmail : null
  const problem = recovery ? addressProblem(recovery) : null
  if (problem) return problem

  const resending = Boolean(recovery) && recovery === before?.recoveryEmail && !before.recoveryVerified
  const unasked = !body.password && !body.passkey
  // App versions up to 1.3.0 have nowhere to type a password, so they are told to update.
  if (unasked && !resending && fromInstalledApp(req)) {
    console.warn('[mail] recovery address change refused from an app version that cannot confirm identity')
    return NextResponse.json({ ok: false, code: 'confirm_identity', error: OUTDATED_APP_MESSAGE, confirmWith: await identityMethods(identity.email) }, { status: 403 })
  }
  if (!resending) {
    const refused = await refuseUnconfirmed(identity.email, body)
    if (refused) return refused
  }

  const limited = rateLimit(clientKey(req, `recovery:${identity.email}`), 6, 60 * 60 * 1000)
  if (limited) return limited

  if (!recovery) {
    await setRecoveryEmail(identity.email, null)
    if (previous) await notifyAccountChange(req, identity.email, { kind: 'recovery', previous, next: null })
    return NextResponse.json({ ok: true, recoveryEmail: null, verified: false })
  }
  await setRecoveryEmail(identity.email, recovery)
  if (previous && previous !== recovery) await notifyAccountChange(req, identity.email, { kind: 'recovery', previous, next: recovery })

  const token = randomBytes(32).toString('hex')
  await createResetToken(identity.email, token, Date.now() + VERIFY_TTL_MS, 'verify-recovery')
  const verifyUrl = `${publicOrigin(req)}/api/mail/recovery/verify?token=${token}`
  const from = (process.env.MAIL_FROM ?? BRAND.supportEmail).replace(/^.*<|>$/g, '').trim()
  const request = requestNotice(req, {
    account: identity.email,
    wasntYou: `Ignore this email if you don't know ${identity.email}. If that account is yours and you didn't add this address, someone may be signed in to it: reset your password with Forgot password on the sign-in page, or ask your mailbox admin to lock the account:`,
  })

  let throttledFor = 0
  try {
    const sent = await sendMail({
      from,
      fromName: `${BRAND.name} Mail`,
      to: [recovery],
      subject: `Confirm this address for ${BRAND.name} Mail recovery`,
      text: withRequestText(`${identity.email} listed this address as the recovery address for their ${BRAND.name} Mail account.\n\nConfirm it: ${verifyUrl}\n\nThe link expires in 24 hours. Until it is used, no reset can be sent here.`, request),
      html: renderActionEmail({
        eyebrow: `${BRAND.name} · Mail`,
        accent: BRAND.colors.accent,
        title: 'Confirm your recovery address',
        body: `${identity.email} listed this address as where password resets for their ${BRAND.name} Mail account should go. Confirm it and it becomes the only place a reset link is sent.`,
        actionLabel: 'Confirm this address',
        actionUrl: verifyUrl,
        expiry: 'This link expires in 24 hours.',
        footer: "Didn't expect this? Ignore it — nothing is sent here until the link is used.",
        request,
      }),
      context: sendContext(req, 'verification', identity.email),
    })
    if (sent.throttled) throttledFor = sent.retryAfter ?? 60
    if (sent.id) await recordSentMeta(sent.id, null, true).catch(() => {})
  } catch (err) {
    if (err instanceof VelaRateLimitError) return rateLimitedResponse(err)
    console.error('[mail] recovery verification email failed:', err)
    return NextResponse.json(
      { ok: false, error: err instanceof BlockedRecipientsError ? `Saved, but the confirmation email was not sent. ${err.message}` : 'Saved, but the confirmation email could not be sent', recoveryEmail: recovery, verified: false },
      { status: 502 },
    )
  }

  return NextResponse.json({ ok: true, recoveryEmail: recovery, verified: false, ...(throttledFor ? { throttled: true, retry_after: throttledFor } : {}) })
}
