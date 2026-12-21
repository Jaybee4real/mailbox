import { BlockedRecipientsError } from '@/lib/blocked'
import { BRAND, ADDRESS_DOMAINS } from '@/lib/brand'
import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isMailAccount, resolveSeat } from '@/lib/dev-auth'
import { createResetToken, getAccount, recordSentMeta } from '@/lib/mailbox'
import { isWatched, reportSecurityEvent } from '@/lib/security-events'
import { sendMail } from '@/lib/mail-provider'
import { renderActionEmail, withRequestText } from '@/lib/emails'
import { publicOrigin } from '@/lib/public-url'
import { clientKey, rateLimit } from '@/lib/rate-limit'
import { requestNotice, sendContext, signInBody, withDeviceCookie } from '@/lib/signin'
import { VelaRateLimitError, rateLimitedResponse } from '@/lib/vela'
import { chargeNative, humanCheck } from '@/lib/turnstile'

export const runtime = 'nodejs'

const RESET_TTL_MS = 30 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

/** j••••@outlook.com — enough to recognise the inbox, not enough to learn it. */
function mask(address: string): string {
  const [local, domain] = address.split('@')
  if (!domain) return address
  return `${local.slice(0, 1)}${'•'.repeat(Math.max(3, local.length - 1))}@${domain}`
}

/** Nothing can be mailed to an address this deployment itself hosts and has locked. */
const isOurOwn = (address: string) => ADDRESS_DOMAINS.includes(address.split('@')[1] ?? '')

const ASK_ADMIN = 'No confirmed recovery address is set for that mailbox. Ask an administrator of your workspace to reset it for you.'

export async function POST(req: Request) {
  const { body, refused } = await signInBody(req)
  if (refused) return refused
  const flood = rateLimit(clientKey(req, 'request-reset'), 20, HOUR_MS)
  if (flood) return flood
  if (!body) return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })

  const email = String(body.email ?? '').trim().toLowerCase()
  if (!email || email.length > 254) return NextResponse.json({ ok: false, error: 'Enter your email address.' }, { status: 400 })
  const seat = await resolveSeat(email).catch(() => null)
  const seatKey = seat?.email ?? email
  if (isWatched(email, seat?.email, seat?.address)) {
    void reportSecurityEvent(req, { level: 3, kind: 'honey-account', detail: `Password reset requested for ${email}`, account: email, bodyFields: Object.keys(body) })
  }

  const limited = rateLimit(`${clientKey(req, 'request-reset')}:${seatKey}`, 5, HOUR_MS)
  if (limited) return limited

  const native = { scope: 'request-reset', email: seatKey, perIp: 5, perAddress: 5, unattested: 20, windowMs: HOUR_MS }
  const human = (await humanCheck(req, body.turnstile, native)) ?? chargeNative(req, native)
  if (human) return human

  // Also capped per address, so a rotating-IP caller cannot bury someone in reset mail.
  const perAddress = rateLimit(`request-reset-address:${seatKey}`, 5, HOUR_MS)
  if (perAddress) return perAddress
  // An unknown address gets the same answer as a known one with nowhere to send, so the
  // reply still cannot be used to learn who has a mailbox here.
  if (!(await isMailAccount(email))) {
    return NextResponse.json({ ok: true, needsAdmin: true, message: ASK_ADMIN })
  }

  // Where the link can actually be read: the confirmed recovery address first, else the
  // sign-in address when that is somewhere else already. An address inside this mailbox
  // is no use — it is the thing being recovered.
  const account = await getAccount(email)
  const destination =
    account?.recoveryVerified && account.recoveryEmail
      ? account.recoveryEmail
      : !isOurOwn(email)
        ? email
        : null

  if (!destination) {
    return NextResponse.json({ ok: true, needsAdmin: true, message: ASK_ADMIN })
  }

  const token = randomBytes(32).toString('hex')
  await createResetToken(email, token, Date.now() + RESET_TTL_MS)

  const from = (process.env.MAIL_FROM ?? BRAND.supportEmail)
    .replace(/^.*<|>$/g, '')
    .trim()
  const resetUrl = `${publicOrigin(req)}/mail/reset?token=${token}`
  const request = requestNotice(req, {
    wasntYou: 'Ignore this email and your password will not change. If more of these arrive, tell your mailbox admin.',
    link: false,
  })
  let throttledFor = 0
  try {
    const sent = await sendMail({
      from,
      fromName: `${BRAND.name} Mail`,
      to: [destination],
      subject: `Reset your ${BRAND.name} Mail password`,
      text: withRequestText(`Someone requested a password reset for ${email} on ${BRAND.name} Mail.\n\nSet a new password: ${resetUrl}\n\nThis link expires in 30 minutes. If you didn't request it, ignore this email — your password won't change.`, request),
      html: renderActionEmail({
        eyebrow: `${BRAND.name} · Mail`,
        accent: BRAND.colors.accent,
        title: 'Reset your password',
        body: `Someone asked to reset the password for ${email} on ${BRAND.name} Mail. Choose a new one below.`,
        actionLabel: 'Set a new password',
        actionUrl: resetUrl,
        expiry: 'This link expires in 30 minutes and can be used once.',
        footer: "Didn't request this? Ignore this email — your password will not change.",
        request,
      }),
      context: sendContext(req, 'password_reset', seatKey),
    })
    if (sent.throttled) throttledFor = sent.retryAfter ?? 60
    if (sent.id) await recordSentMeta(sent.id, null, true).catch(() => {})
  } catch (err) {
    if (err instanceof VelaRateLimitError) return withDeviceCookie(req, rateLimitedResponse(err))
    // A reset that silently sends nothing is indistinguishable from one that worked.
    console.error('[mail] reset email failed:', err)
    const error = err instanceof BlockedRecipientsError
      ? 'Could not send the reset email: the recovery address is blocked because mail to it bounced. Ask an admin to unblock it.'
      : 'Could not send the reset email'
    return NextResponse.json({ ok: false, error }, { status: 502 })
  }

  if (throttledFor) {
    return withDeviceCookie(req, NextResponse.json({
      ok: true,
      throttled: true,
      retry_after: throttledFor,
      sentTo: mask(destination),
      message: `We've just sent a reset link to ${mask(destination)}. It can take a minute to arrive, so check spam too.`,
    }))
  }
  return withDeviceCookie(req, NextResponse.json({ ok: true, sentTo: mask(destination), message: `Reset link sent to ${mask(destination)}.` }))
}
