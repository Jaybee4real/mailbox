import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tenantStorage, overlayEnvironment, tenantRegistry, saveTenant, validateTenantInput, adminAuthorized } from '../server/tenancy.mjs'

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

  assert.equal(validateTenantInput('Bad Slug', {}), 'slug must be 2-40 lowercase letters, digits or dashes')
  assert.equal(validateTenantInput('acme', { hosts: ['not a host'] }), 'every host must be a hostname')
  assert.equal(validateTenantInput('acme', { env: { MAILBOX_ADMIN_TOKEN: 'x' } }), 'env key MAILBOX_ADMIN_TOKEN is not allowed')
  assert.equal(validateTenantInput('acme', { hosts: ['mail.example.com'], env: { BRAND_NAME: 'Example' } }), null)

  const directory = mkdtempSync(join(tmpdir(), 'tenants-'))
  const registry = tenantRegistry(`file:${join(directory, 'registry.sqlite')}`)
  await registry.refresh()
  const first = await saveTenant(registry.client, 'example', { hosts: ['Mail.Example.com'], env: { BRAND_NAME: 'Example' } }, directory)
  assert.deepEqual(first.hosts, ['mail.example.com'])
  assert.ok(first.envKeys.includes('MAIL_SESSION_SECRET') && first.envKeys.includes('S3_KEY_PREFIX'))
  const stored = async () => JSON.parse(String((await registry.client.execute("SELECT env FROM tenants WHERE slug = 'example'")).rows[0].env))
  const secretBefore = (await stored()).MAIL_SESSION_SECRET
  await saveTenant(registry.client, 'example', { env: { BRAND_NAME: 'Example Ltd' } }, directory)
  const after = await stored()
  assert.equal(after.MAIL_SESSION_SECRET, secretBefore, 'an update keeps the session secret')
  assert.equal(after.BRAND_NAME, 'Example Ltd')
  assert.equal(after.DATABASE_URL, `file:${join(directory, 'example', 'mail.sqlite')}`)
  await assert.rejects(saveTenant(registry.client, 'other', { hosts: ['mail.example.com'] }, directory), /already belongs to example/)
  await registry.refresh()
  assert.equal((await registry.lookup('mail.example.com'))?.slug, 'example')
  await saveTenant(registry.client, 'example', { status: 'suspended' }, directory)
  await registry.refresh()
  assert.equal(await registry.lookup('mail.example.com'), null, 'a suspended tenant is not served')

  assert.equal(adminAuthorized('Bearer right-token', 'right-token'), true)
  assert.equal(adminAuthorized('Bearer wrong', 'right-token'), false)
  assert.equal(adminAuthorized('Bearer anything', ''), false, 'no token configured means no admin access')

  console.log('tenant tests passed')
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
