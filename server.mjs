import { createServer } from 'node:http'
import next from 'next'
import { hostOf, overlayEnvironment, tenantRegistry, tenantStorage } from './server/tenancy.mjs'

const port = Number(process.env.PORT || 4030)
const dev = process.env.NODE_ENV !== 'production'
const registryUrl = process.env.MAILBOX_TENANTS_DB?.trim()
const TENANTLESS_PATHS = new Set(['/api/version'])

const storage = tenantStorage()
const registry = registryUrl ? tenantRegistry(registryUrl, process.env.MAILBOX_TENANTS_DB_TOKEN) : null
if (registry) {
  process.env = overlayEnvironment(process.env, storage)
  await registry.refresh()
}

const app = next({ dev, port })
const handle = app.getRequestHandler()
await app.prepare()

createServer(async (req, res) => {
  if (!registry) return handle(req, res)
  const path = (req.url ?? '/').split('?')[0]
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
