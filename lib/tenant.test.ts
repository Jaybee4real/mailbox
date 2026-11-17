import assert from 'node:assert/strict'
import { tenantStorage, overlayEnvironment } from '../server/tenancy.mjs'

const storage = tenantStorage()
const base: NodeJS.ProcessEnv = { ...process.env, MAIL_ADDRESS_DOMAIN: 'base.example', BRAND_NAME: 'Base' }
process.env = overlayEnvironment(base, storage)

async function main() {
  const { BRAND, ADDRESS_DOMAINS, MAIL_SEATS } = await import('./brand')
  const { CLIENT_BRAND } = await import('./brand.client')
  const { tenantOnce } = await import('./tenant')
  const { rateLimit } = await import('./rate-limit')

  const tenant = (slug: string, name: string) => ({
    slug,
    version: '1',
    env: {
      MAIL_ADDRESS_DOMAIN: `${slug}.example`,
      BRAND_NAME: name,
      NEXT_PUBLIC_BRAND_NAME: name,
      MAIL_SEATS: JSON.stringify([{ email: `ada@${slug}.example`, address: `ada@${slug}.example`, name: 'Ada', role: 'admin' }]),
    },
  })
  const alpha = tenant('alpha', 'Alpha Ltd')
  const beta = tenant('beta', 'Beta Co')

  assert.equal(BRAND.name, 'Base', 'outside a tenant the process environment is read as before')

  storage.run(alpha, () => {
    assert.equal(BRAND.name, 'Alpha Ltd')
    assert.equal(BRAND.domain, 'alpha.example')
    assert.deepEqual([...ADDRESS_DOMAINS], ['alpha.example'])
    assert.equal(MAIL_SEATS[0].email, 'ada@alpha.example')
    assert.equal(CLIENT_BRAND.name, 'Alpha Ltd')
  })
  storage.run(beta, () => {
    assert.equal(BRAND.name, 'Beta Co', 'a second tenant never sees the first one\'s brand')
    assert.ok(ADDRESS_DOMAINS.includes('beta.example'))
    assert.ok(!ADDRESS_DOMAINS.includes('alpha.example'))
    assert.equal(CLIENT_BRAND.name, 'Beta Co')
  })

  storage.run(alpha, () => {
    process.env.WRITTEN_IN_TENANT = 'yes'
  })
  assert.equal(base.WRITTEN_IN_TENANT, 'yes', 'writes land on the real environment')
  storage.run(beta, () => assert.equal(process.env.MAIL_ADDRESS_DOMAIN, 'beta.example'))

  const runs: string[] = []
  const once = tenantOnce(async () => {
    runs.push(BRAND.domain)
  })
  await storage.run(alpha, () => Promise.all([once(), once()]))
  await storage.run(beta, () => once())
  await storage.run(alpha, () => once())
  assert.deepEqual(runs, ['alpha.example', 'beta.example'], 'setup runs once per tenant')

  for (let attempt = 0; attempt < 3; attempt += 1) storage.run(alpha, () => rateLimit('login:ada', 3, 60_000))
  assert.ok(storage.run(alpha, () => rateLimit('login:ada', 3, 60_000)), 'the fourth attempt in one tenant is limited')
  assert.equal(storage.run(beta, () => rateLimit('login:ada', 3, 60_000)), null, 'another tenant keeps its own budget')

  console.log('tenant tests passed')
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
