/**
 * Turso (libSQL) over HTTP, exposing a tagged-template shape
 * so every call site in `mailbox.ts` reads unchanged. libSQL is SQLite, so the schema
 * and its `ON CONFLICT` clauses port without translation.
 *
 * HTTP mode rather than WebSocket: Vercel functions are short-lived and a socket per
 * invocation is churn we would only pay for.
 */

import { createClient, type Client, type InValue } from '@libsql/client'

export type SqlTag = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Record<string, unknown>[]>

const LOCK_WAIT_MS = 5000

let cached: Client | null = null

function client(): Client {
  if (cached) return cached
  const url = process.env.DATABASE_URL ?? process.env.TURSO_DATABASE_URL
  const authToken = process.env.DATABASE_AUTH_TOKEN ?? process.env.TURSO_AUTH_TOKEN
  if (!url) throw new Error('DATABASE_URL must be configured')
  // Embedded replicas and file: URLs need no token; a remote libsql:// URL does.
  cached = createClient({ url, timeout: LOCK_WAIT_MS, ...(authToken ? { authToken } : {}) })
  return cached
}

/** SQLite has no boolean or object types — normalise before binding. */
function toParam(value: unknown): InValue {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number' || typeof value === 'bigint') return value
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Uint8Array) return value
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

const SLOW_QUERY_MS = 300

function reportSlow(sql: string, startedAt: number) {
  const elapsed = performance.now() - startedAt
  if (elapsed < SLOW_QUERY_MS) return
  console.warn(`[mail] slow query ${Math.round(elapsed)}ms ${sql.replace(/\s+/g, ' ').trim().slice(0, 200)}`)
}

export async function tursoQuery(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const startedAt = performance.now()
  const result = await client().execute({ sql, args: params.map(toParam) })
  reportSlow(sql, startedAt)
  return result.rows as unknown as Record<string, unknown>[]
}

/** Tagged-template entry point: interpolations become bound `?` parameters. */
export function turso(): SqlTag {
  return (strings, ...values) => tursoQuery(strings.raw.join('?'), values)
}

/**
 * Run several statements as one transaction. A plain loop cannot roll back, so a
 * half-applied schema was possible; libSQL gives us the real thing.
 */
export async function tursoBatch(statements: string[]): Promise<void> {
  const startedAt = performance.now()
  await client().batch(statements.map(sql => ({ sql, args: [] })), 'write')
  reportSlow(`batch of ${statements.length}: ${statements[0] ?? ''}`, startedAt)
}
