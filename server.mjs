import { createServer } from 'node:http'
import next from 'next'
import { adminAuthorized, hostOf, overlayEnvironment, saveTenant, tenantRegistry, tenantStorage, validateTenantInput } from './server/tenancy.mjs'

const port = Number(process.env.PORT || 4030)
const dev = process.env.NODE_ENV !== 'production'
const registryUrl = process.env.MAILBOX_TENANTS_DB?.trim()
const dataDir = process.env.MAILBOX_TENANTS_DIR?.trim() || '/data/tenants'
const adminToken = process.env.MAILBOX_ADMIN_TOKEN?.trim() || ''
const TENANTLESS_PATHS = new Set(['/api/version'])
const ADMIN_PATH = /^\/__mailbox\/tenants\/([^/]+)$/
const MAX_ADMIN_BODY = 64 * 1024

const storage = tenantStorage()
const registry = registryUrl ? tenantRegistry(registryUrl, process.env.MAILBOX_TENANTS_DB_TOKEN) : null
if (registry) {
  process.env = overlayEnvironment(process.env, storage)
  await registry.refresh()
}

const app = next({ dev, port })
const handle = app.getRequestHandler()
await app.prepare()

const reply = (res, status, body) => {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readJson(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_ADMIN_BODY) throw new Error('body too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

async function administer(req, res, slug) {
  if (!adminAuthorized(req.headers.authorization, adminToken)) return reply(res, 401, { ok: false, error: 'Not allowed' })
  if (req.method === 'GET') {
    const { rows } = await registry.client.execute({ sql: 'SELECT hosts, env, status, updated_at FROM tenants WHERE slug = ?', args: [slug] })
    if (!rows[0]) return reply(res, 404, { ok: false, error: 'No such tenant' })
    return reply(res, 200, { ok: true, slug, hosts: JSON.parse(String(rows[0].hosts)), status: rows[0].status, updatedAt: rows[0].updated_at, envKeys: Object.keys(JSON.parse(String(rows[0].env))).sort() })
  }
  if (req.method !== 'PUT') return reply(res, 405, { ok: false, error: 'Use GET or PUT' })
  const input = await readJson(req).catch(() => null)
  if (!input || typeof input !== 'object') return reply(res, 400, { ok: false, error: 'Send a JSON object' })
  const problem = validateTenantInput(slug, input)
  if (problem) return reply(res, 400, { ok: false, error: problem })
  const saved = await saveTenant(registry.client, slug, input, dataDir).catch(error => ({ error: error.message }))
  if (saved.error) return reply(res, 409, { ok: false, error: saved.error })
  await registry.refresh()
  return reply(res, 200, { ok: true, ...saved })
}

createServer(async (req, res) => {
  if (!registry) return handle(req, res)
  const path = (req.url ?? '/').split('?')[0]
  const admin = path.match(ADMIN_PATH)
  if (admin) return administer(req, res, decodeURIComponent(admin[1])).catch(error => {
    console.error('[tenancy] admin request failed', error)
    reply(res, 500, { ok: false, error: 'Could not save the tenant' })
  })
  const tenant = await registry.lookup(hostOf(req.headers.host)).catch(error => {
    console.error('[tenancy] registry lookup failed', error)
    return null
  })
  if (tenant) return storage.run(tenant, () => handle(req, res))
  if (TENANTLESS_PATHS.has(path)) return handle(req, res)
  res.statusCode = 404
  res.setHeader('content-type', 'text/plain; charset=utf-8')
  res.end('No mailbox lives at this address.')
}).listen(port, () => {
  console.log(`> mailbox on :${port}${registry ? ' (shared, tenants by host)' : ''}`)
})
