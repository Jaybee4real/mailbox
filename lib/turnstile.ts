import { NextResponse } from 'next/server'
import { appCheckMode, appCheckVerdict } from './app-check'
import { clientIp } from './client-context'
import { clearRateLimit, clientKey, peekRateLimit, rateLimit, refundRateLimit } from './rate-limit'

export const turnstileSiteKey = (): string | null => process.env.TURNSTILE_SITE_KEY || null

export const NATIVE_CLIENT = 'vela-native'

// Browsers attach Origin and Sec-Fetch-Mode to every fetch POST and a page cannot remove
// them; React Native's networking sends neither. So a request carrying either came from a
// web page, whatever x-mail-client it claims, and is held to Turnstile like any other.
export function nativeClient(req: Request): boolean {
  return req.headers.get('x-mail-client') === NATIVE_CLIENT && !req.headers.has('origin') && !req.headers.has('sec-fetch-mode')
}

export type NativeBudget = { scope: string; email: string; perIp: number; perAddress: number; unattested: number; windowMs: number }

const nativeAddressKey = (native: NativeBudget) => `${native.scope}-native-address:${native.email}`

const nativeKeys = (req: Request, native: NativeBudget) =>
  [[clientKey(req, `${native.scope}-native`), native.perIp], [nativeAddressKey(native), native.perAddress]] as const

/** Counts one attempt against the native budget; the human check itself only reads it. */
export function chargeNative(req: Request, native: NativeBudget): NextResponse | null {
  if (!process.env.TURNSTILE_SECRET_KEY || !nativeClient(req)) return null
  let limited: NextResponse | null = null
  for (const [key, limit] of nativeKeys(req, native)) limited = rateLimit(key, limit, native.windowMs) ?? limited
  return limited
}

export function refundNative(req: Request, native: NativeBudget): void {
  if (!process.env.TURNSTILE_SECRET_KEY || !nativeClient(req)) return
  for (const [key] of nativeKeys(req, native)) refundRateLimit(key)
}

export function clearNativeAddress(native: NativeBudget): void {
  clearRateLimit(nativeAddressKey(native))
}

type AttestedRoute = Pick<NativeBudget, 'scope' | 'unattested' | 'windowMs'>

// Old app builds send no App Check token. monitor only logs them; prefer gives them one shared
// budget per route across every IP, so a rotating-IP flood spends that; require refuses them.
export async function unattestedNative(req: Request, route: AttestedRoute): Promise<NextResponse | null> {
  const mode = appCheckMode()
  if (mode === 'off' || !nativeClient(req)) return null
  const verdict = await appCheckVerdict(req)
  console.info(`[app-check] route=${route.scope} verdict=${verdict} mode=${mode}`)
  if (verdict === 'valid' || mode === 'monitor') return null
  if (mode === 'require') {
    return NextResponse.json({ ok: false, code: 'app_update_required', error: 'Update the Vela app to sign in.' }, { status: 403 })
  }
  return rateLimit(`${route.scope}-native-unattested`, route.unattested, route.windowMs)
}

async function verified(token: string, ip: string | null): Promise<boolean> {
  const form = new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY ?? '', response: token })
  if (ip) form.set('remoteip', ip)
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    })
    const data = (await response.json()) as { success?: boolean }
    return data.success === true
  } catch (error) {
    console.warn('[turnstile] verification unavailable:', error)
    return false
  }
}

export async function humanCheck(req: Request, token: unknown, native: NativeBudget): Promise<NextResponse | null> {
  if (!process.env.TURNSTILE_SECRET_KEY) return null
  if (nativeClient(req)) {
    const unattested = await unattestedNative(req, native)
    if (unattested) return unattested
    for (const [key, limit] of nativeKeys(req, native)) {
      const limited = peekRateLimit(key, limit)
      if (limited) return limited
    }
    return null
  }
  if (typeof token === 'string' && token.length > 0 && token.length < 4096 && (await verified(token, clientIp(req)))) return null
  return NextResponse.json({ ok: false, human: false, error: 'Complete the human check and try again' }, { status: 403 })
}
