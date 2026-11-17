import { AsyncLocalStorage } from 'node:async_hooks'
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
    refresh,
    async lookup(host) {
      if (Date.now() - loadedAt > REFRESH_MS) await refresh()
      if (!byHost.has(host) && Date.now() - loadedAt > MISS_REFRESH_MS) await refresh()
      return byHost.get(host) ?? null
    },
  }
}
