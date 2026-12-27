import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { addressBlock, clientIp } from './client-context'
import { rateLimitedJson } from './vela'

type Bucket = { count: number; resetAt: number }

// ponytail: per-instance memory, so a serverless fan-out multiplies the real ceiling by the
// number of warm lambdas. Enough to stop a single-host credential stuffer; move to Turso or
// Upstash if the limit ever needs to be exact.
const buckets = new Map<string, Bucket>()

export function clientKey(req: Request, scope: string): string {
  const address = clientIp(req)
  return `${scope}:${address ? addressBlock(address) : 'unknown'}`
}

const boundedKey = (key: string) => (key.length > 200 ? createHash('sha256').update(key).digest('hex') : key)

function throttled(resetAt: number, now: number): NextResponse {
  return rateLimitedJson({
    message: 'Too many attempts. Try again shortly.',
    scope: 'ip',
    retryAfter: (resetAt - now) / 1000,
    blockedUntil: new Date(resetAt).toISOString(),
  })
}

/** The 429 rateLimit would give once this key is over its limit, without counting this call. */
export function peekRateLimit(key: string, limit: number): NextResponse | null {
  const now = Date.now()
  const bucket = buckets.get(boundedKey(key))
  return bucket && bucket.resetAt > now && bucket.count >= limit ? throttled(bucket.resetAt, now) : null
}

/** Returns a 429 when the caller is over budget, otherwise null. */
export function rateLimit(rawKey: string, limit: number, windowMs: number): NextResponse | null {
  const key = boundedKey(rawKey)
  const now = Date.now()

  if (buckets.size > 5000) {
    for (const [entry, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(entry)
  }

  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return null
  }

  bucket.count += 1
  return bucket.count > limit ? throttled(bucket.resetAt, now) : null
}

/** Gives back one counted call, for a budget that is charged before the check it guards and only failures should spend. */
export function refundRateLimit(key: string): void {
  const bucket = buckets.get(boundedKey(key))
  if (bucket && bucket.resetAt > Date.now() && bucket.count > 0) bucket.count -= 1
}

export function clearRateLimit(key: string): void {
  buckets.delete(boundedKey(key))
}
