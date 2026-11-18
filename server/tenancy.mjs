import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto'
import { join } from 'node:path'
import { createClient } from '@libsql/client'

const STORAGE_KEY = Symbol.for('mailbox.tenant-storage')
const REFRESH_MS = 15_000
const MISS_REFRESH_MS = 3_000

export const REGISTRY_SCHEMA = `CREATE TABLE IF NOT EXISTS tenants (
  slug TEXT PRIMARY KEY,
  hosts TEXT NOT NULL,
  env TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`

export function tenantStorage() {
  globalThis[STORAGE_KEY] ??= new AsyncLocalStorage()
  return globalThis[STORAGE_KEY]
}

export const hostOf = header => String(header ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')

export function parseTenant(row) {
  const hosts = JSON.parse(String(row.hosts)).map(hostOf).filter(Boolean)
  const env = Object.fromEntries(Object.entries(JSON.parse(String(row.env))).map(([key, value]) => [key, String(value)]))
  return { slug: String(row.slug), version: String(row.updated_at), status: String(row.status), hosts, env }
}

export function overlayEnvironment(base, storage) {
  const overlay = () => storage.getStore()?.env
  return new Proxy(base, {
    set: (target, key, value) => {
      target[key] = value
      return true
    },
    deleteProperty: (target, key) => delete target[key],
    get: (target, key) => {
      const env = overlay()
      return typeof key === 'string' && env && Object.hasOwn(env, key) ? env[key] : Reflect.get(target, key)
    },
    has: (target, key) => {
      const env = overlay()
      return (typeof key === 'string' && env && Object.hasOwn(env, key)) || Reflect.has(target, key)
    },
    ownKeys: target => {
      const env = overlay()
      return env ? [...new Set([...Reflect.ownKeys(target), ...Object.keys(env)])] : Reflect.ownKeys(target)
    },
    getOwnPropertyDescriptor: (target, key) => {
      const env = overlay()
      if (typeof key === 'string' && env && Object.hasOwn(env, key)) {
        return { value: env[key], writable: true, enumerable: true, configurable: true }
      }
      return Reflect.getOwnPropertyDescriptor(target, key)
    },
  })
}

export function tenantRegistry(url, authToken) {
  const client = createClient({ url, ...(authToken ? { authToken } : {}) })
  let byHost = new Map()
  let loadedAt = 0
  let loading = null

  const load = async () => {
    await client.execute(REGISTRY_SCHEMA)
    const { rows } = await client.execute(`SELECT slug, hosts, env, status, updated_at FROM tenants WHERE status = 'active'`)
    const next = new Map()
    for (const row of rows) {
      try {
        const tenant = parseTenant(row)
        for (const host of tenant.hosts) next.set(host, tenant)
      } catch (error) {
        console.error('[tenancy] skipping unreadable tenant', row.slug, error)
      }
    }
    byHost = next
    loadedAt = Date.now()
  }

  const refresh = () => {
    loading ??= load().finally(() => {
      loading = null
    })
    return loading
  }

  return {
    client,
    refresh,
    async lookup(host) {
      if (Date.now() - loadedAt > REFRESH_MS) await refresh()
      if (!byHost.has(host) && Date.now() - loadedAt > MISS_REFRESH_MS) await refresh()
      return byHost.get(host) ?? null
    },
  }
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const ENV_KEY = /^[A-Z][A-Z0-9_]{0,63}$/
const STATUSES = new Set(['active', 'suspended'])

export function tenantDefaults(slug, dataDir) {
  return {
    DATABASE_URL: `file:${join(dataDir, slug, 'mail.sqlite')}`,
    BODY_CACHE_DIR: join(dataDir, slug, 'body-cache'),
    BRAND_ASSET_DIR: join(dataDir, slug, 'brand'),
    S3_KEY_PREFIX: `tenants/${slug}`,
    MAIL_SESSION_SECRET: randomBytes(32).toString('base64url'),
    MAINTENANCE_TOKEN: randomBytes(24).toString('base64url'),
  }
}

export function validateTenantInput(slug, input) {
  if (!SLUG.test(slug)) return 'slug must be 2-40 lowercase letters, digits or dashes'
  if (input.hosts !== undefined) {
    if (!Array.isArray(input.hosts) || !input.hosts.length) return 'hosts must be a non-empty list'
    if (input.hosts.some(host => typeof host !== 'string' || !HOSTNAME.test(hostOf(host)))) return 'every host must be a hostname'
  }
  if (input.env !== undefined) {
    if (!input.env || typeof input.env !== 'object' || Array.isArray(input.env)) return 'env must be an object'
    for (const [key, value] of Object.entries(input.env)) {
      if (!ENV_KEY.test(key) || key.startsWith('MAILBOX_')) return `env key ${key} is not allowed`
      if (typeof value !== 'string') return `env ${key} must be a string`
    }
  }
  if (input.status !== undefined && !STATUSES.has(input.status)) return 'status must be active or suspended'
  return null
}

export async function saveTenant(client, slug, input, dataDir) {
  const { rows } = await client.execute({ sql: 'SELECT hosts, env, status, created_at FROM tenants WHERE slug = ?', args: [slug] })
  const existing = rows[0]
  if (!existing && !input.hosts) throw new Error('a new tenant needs hosts')
  const hosts = (input.hosts ?? JSON.parse(String(existing.hosts))).map(hostOf)
  const { rows: clashes } = await client.execute({ sql: 'SELECT slug, hosts FROM tenants WHERE slug != ?', args: [slug] })
  for (const other of clashes) {
    const taken = JSON.parse(String(other.hosts)).map(hostOf)
    const shared = hosts.find(host => taken.includes(host))
    if (shared) throw new Error(`${shared} already belongs to ${other.slug}`)
  }
  const env = { ...tenantDefaults(slug, dataDir), ...(existing ? JSON.parse(String(existing.env)) : {}), ...(input.env ?? {}) }
  const status = input.status ?? (existing ? String(existing.status) : 'active')
  const now = new Date().toISOString()
  await client.execute({
    sql: `INSERT INTO tenants (slug, hosts, env, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (slug) DO UPDATE SET hosts = excluded.hosts, env = excluded.env, status = excluded.status, updated_at = excluded.updated_at`,
    args: [slug, JSON.stringify(hosts), JSON.stringify(env), status, existing ? String(existing.created_at) : now, now],
  })
  return { slug, hosts, status, envKeys: Object.keys(env).sort() }
}

export function adminAuthorized(header, token) {
  if (!token) return false
  const presented = String(header ?? '').match(/^Bearer (.+)$/)?.[1] ?? ''
  const digest = value => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(presented), digest(token))
}
