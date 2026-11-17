export type Tenant = { slug: string; version: string; env: Record<string, string> }

type TenantStore = { getStore(): Tenant | undefined }

// server.mjs owns the AsyncLocalStorage and opens each request's context outside the bundle,
// so the app reaches it through the global object. Without it (next start, tests, the
// browser) there is no tenant and everything reads the process environment as before.
const STORAGE_KEY = Symbol.for('mailbox.tenant-storage')
const holder = globalThis as { [STORAGE_KEY]?: TenantStore }

export const currentTenant = (): Tenant | null => holder[STORAGE_KEY]?.getStore() ?? null

export const tenantKey = (): string => {
  const tenant = currentTenant()
  return tenant ? `${tenant.slug}@${tenant.version}` : ''
}

export function perTenant<T>(build: () => T): () => T {
  const built = new Map<string, T>()
  return () => {
    const key = tenantKey()
    if (!built.has(key)) built.set(key, build())
    return built.get(key) as T
  }
}

export function tenantView<T extends object>(read: () => T, shape: T): T {
  return new Proxy(shape, {
    get: (_shape, key) => {
      const value = read()
      const field = Reflect.get(value, key)
      return typeof field === 'function' ? field.bind(value) : field
    },
    has: (_shape, key) => Reflect.has(read(), key),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (target, key) => {
      const found = Reflect.getOwnPropertyDescriptor(read(), key)
      if (!found) return undefined
      const own = Reflect.getOwnPropertyDescriptor(target, key)
      return { ...found, configurable: own ? own.configurable : true }
    },
  })
}

export function tenantOnce<T>(run: () => Promise<T>): () => Promise<T> {
  const running = new Map<string, Promise<T>>()
  return () => {
    const key = tenantKey()
    let job = running.get(key)
    if (!job) {
      job = run().catch(error => {
        running.delete(key)
        throw error
      })
      running.set(key, job)
    }
    return job
  }
}
