import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto'

export const APP_CHECK_HEADER = 'x-firebase-appcheck'

const JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks'
const JWKS_TTL_MS = 6 * 60 * 60 * 1000
const MISSING_KID_REFETCH_MS = 5 * 60 * 1000
const CLOCK_SKEW_S = 60

type KeySet = { keys: Map<string, KeyObject>; fetchedAt: number }
let keySet: KeySet | null = null

export type AppCheckMode = 'off' | 'monitor' | 'prefer' | 'require'
export type AppCheckVerdict = 'valid' | 'missing' | 'invalid'

const projectNumber = () => process.env.FIREBASE_PROJECT_NUMBER?.trim() || ''
const allowedApps = () =>
  (process.env.FIREBASE_APP_CHECK_APPS ?? '')
    .split(',')
    .map(app => app.trim())
    .filter(Boolean)

export function appCheckMode(): AppCheckMode {
  if (!projectNumber() || allowedApps().length === 0) return 'off'
  const mode = process.env.APP_CHECK_MODE?.trim()
  if (mode === 'off' || mode === 'prefer' || mode === 'require') return mode
  return 'monitor'
}

async function loadKeys(now: number): Promise<KeySet> {
  const response = await fetch(JWKS_URL, { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(`App Check keys answered ${response.status}`)
  const body = (await response.json()) as { keys?: (JsonWebKey & { kid?: string })[] }
  const keys = new Map<string, KeyObject>()
  for (const jwk of body.keys ?? []) {
    if (typeof jwk.kid === 'string' && jwk.kty === 'RSA') keys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }))
  }
  return { keys, fetchedAt: now }
}

async function signingKey(kid: string, now: number): Promise<KeyObject | null> {
  const stale = !keySet || now - keySet.fetchedAt > JWKS_TTL_MS
  const unknownKid = keySet && !keySet.keys.has(kid) && now - keySet.fetchedAt > MISSING_KID_REFETCH_MS
  if (stale || unknownKid) {
    try {
      keySet = await loadKeys(now)
    } catch (error) {
      console.warn('[app-check] keys unavailable:', error)
    }
  }
  return keySet?.keys.get(kid) ?? null
}

const decodePart = (part: string): Record<string, unknown> => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))

/** True when the request carries a Firebase App Check token minted for one of our apps. */
export async function appCheckVerified(req: Request, now = Date.now()): Promise<boolean> {
  const project = projectNumber()
  const token = req.headers.get(APP_CHECK_HEADER)
  if (!project || !token || token.length > 4096) return false
  const parts = token.split('.')
  if (parts.length !== 3) return false
  try {
    const header = decodePart(parts[0])
    const claims = decodePart(parts[1])
    if (header.alg !== 'RS256' || header.typ !== 'JWT' || typeof header.kid !== 'string') return false
    const key = await signingKey(header.kid, now)
    if (!key) return false
    if (!verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))) return false
    const seconds = now / 1000
    return (
      claims.iss === `https://firebaseappcheck.googleapis.com/${project}` &&
      Array.isArray(claims.aud) &&
      claims.aud.includes(`projects/${project}`) &&
      typeof claims.exp === 'number' &&
      claims.exp > seconds &&
      (typeof claims.iat !== 'number' || claims.iat <= seconds + CLOCK_SKEW_S) &&
      typeof claims.sub === 'string' &&
      allowedApps().includes(claims.sub)
    )
  } catch {
    return false
  }
}

export async function appCheckVerdict(req: Request): Promise<AppCheckVerdict> {
  if (!req.headers.get(APP_CHECK_HEADER)) return 'missing'
  return (await appCheckVerified(req)) ? 'valid' : 'invalid'
}

export function resetAppCheckKeysForTests(): void {
  keySet = null
}
