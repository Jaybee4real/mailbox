import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'recovery-check-test-'))
process.env.DATABASE_URL = `file:${directory}/test.sqlite`
process.env.MAIL_ADDRESS_DOMAIN = 'example.com'
process.env.MAIL_SEATS = '[]'
process.env.MAIL_SESSION_SECRET = 'test-session-secret'
process.env.VELA_API_KEY = 'test-key'
process.env.VELA_API_URL = 'https://vela.example.com'
const realFetch = globalThis.fetch
globalThis.fetch = async () => new Response(JSON.stringify({ id: 'sent-1' }), { status: 200, headers: { 'content-type': 'application/json' } })
after(() => {
  globalThis.fetch = realFetch
  rmSync(directory, { recursive: true, force: true })
})

const PASSWORD = 'correct horse battery staple'
let ipCounter = 0

async function signedIn(email: string, options: { password?: boolean } = {}) {
  const mailbox = await import('./mailbox.ts')
  const { hashPassword } = await import('./password.ts')
  const { issueSession, SESSION_COOKIE } = await import('./session.ts')
  const { issueMobileSession } = await import('./mobile-session.ts')
  const { currentFingerprint } = await import('./dev-auth.ts')
  await mailbox.createAccount({ email, address: email, role: 'member', status: 'active' })
  if (options.password !== false) await mailbox.setAccountPassword(email, await hashPassword(PASSWORD))
  const fingerprint = await currentFingerprint(email)
  return {
    web: { cookie: `${SESSION_COOKIE}=${issueSession(email, fingerprint)}` },
    app: { authorization: `Bearer ${await issueMobileSession(email, fingerprint)}` },
    saved: async () => (await mailbox.getAccount(email))?.recoveryEmail ?? null,
    confirm: () => mailbox.markRecoveryVerified(email, 'mine@elsewhere.test'),
  }
}

async function save(headers: Record<string, string>, body: unknown) {
  const { POST } = await import('../app/api/mail/recovery/route.ts')
  const response = await POST(new Request('https://mail.example.com/api/mail/recovery', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': `203.0.113.${++ipCounter}`, ...headers },
    body: JSON.stringify(body),
  }))
  return { status: response.status, data: await response.json() }
}

async function addPasskey(email: string) {
  const { completeRegistration, registrationOptions, relyingParty } = await import('./passkeys.ts')
  const { Authenticator } = await import('./test-authenticator.ts')
  const rp = relyingParty()
  const phone = new Authenticator(rp.origins[0], rp.id)
  const created = await registrationOptions({ email, address: email, name: null })
  assert.ok(await completeRegistration(email, created!.challenge, phone.register(created!.options.challenge), 'Phone'))
  return async () => {
    const { signinOptions } = await import('./passkeys.ts')
    const asked = await signinOptions()
    return { challenge: asked.challenge, response: phone.assert(asked.options.challenge, email) }
  }
}

test('a web session alone cannot add, change or remove the recovery address', async () => {
  const person = await signedIn('ada@example.com')
  const refused = await save(person.web, { recovery: 'thief@elsewhere.test' })
  assert.equal(refused.status, 403)
  assert.equal(refused.data.code, 'confirm_identity')
  assert.deepEqual(refused.data.confirmWith, { password: true, passkey: false })
  assert.equal((await save(person.web, { recovery: 'thief@elsewhere.test', password: 'a guess' })).status, 403)
  assert.equal(await person.saved(), null)

  assert.equal((await save(person.web, { recovery: 'mine@elsewhere.test', password: PASSWORD })).status, 200)
  await person.confirm()
  assert.equal((await save(person.web, { recovery: '' })).status, 403)
  assert.equal((await save(person.web, { recovery: 'thief@elsewhere.test' })).status, 403)
  assert.equal(await person.saved(), 'mine@elsewhere.test')
  assert.equal((await save(person.web, { recovery: '', password: PASSWORD })).status, 200)
  assert.equal(await person.saved(), null)
})

test('sending the link again to an unconfirmed address asks for nothing', async () => {
  const person = await signedIn('resend@example.com')
  await save(person.web, { recovery: 'mine@elsewhere.test', password: PASSWORD })
  assert.equal((await save(person.web, { recovery: 'mine@elsewhere.test' })).status, 200)
})

test('a passkey confirms the change, once, and only for its own account', async () => {
  const person = await signedIn('passkey@example.com', { password: false })
  await signedIn('other@example.com')
  const own = await addPasskey('passkey@example.com')
  const someoneElse = await addPasskey('other@example.com')

  const asked = await save(person.web, { recovery: 'mine@elsewhere.test' })
  assert.deepEqual(asked.data.confirmWith, { password: false, passkey: true })
  assert.equal((await save(person.web, { recovery: 'mine@elsewhere.test', passkey: await someoneElse() })).status, 403)

  const proof = await own()
  assert.equal((await save(person.web, { recovery: 'mine@elsewhere.test', passkey: proof })).status, 200)
  await person.confirm()
  assert.equal((await save(person.web, { recovery: 'thief@elsewhere.test', passkey: proof })).status, 403)
  assert.equal(await person.saved(), 'mine@elsewhere.test')
})

test('wrong passwords here share the account limit, and the right one stays blocked once it is spent', async () => {
  const person = await signedIn('burst@example.com')
  const tries = await Promise.all(Array.from({ length: 25 }, (_, index) => save(person.web, { recovery: 'thief@elsewhere.test', password: `guess ${index}` })))
  assert.equal(tries.filter(attempt => attempt.status === 403).length, 10)
  assert.equal(tries.filter(attempt => attempt.status === 429).length, 15)
  assert.equal((await save(person.web, { recovery: 'mine@elsewhere.test', password: PASSWORD })).status, 429)
})

test('an app session needs proof too, and a version that cannot ask is told to update', async () => {
  const person = await signedIn('phone@example.com')
  const outdated = await save(person.app, { recovery: 'thief@elsewhere.test' })
  assert.equal(outdated.status, 403)
  assert.match(outdated.data.error, /^Update the Vela Mail app/)
  assert.equal((await save(person.app, { recovery: 'thief@elsewhere.test', password: 'a guess' })).status, 403)
  assert.equal(await person.saved(), null)

  assert.equal((await save(person.app, { recovery: 'mine@elsewhere.test', password: PASSWORD })).status, 200)
  assert.equal((await save(person.app, { recovery: 'mine@elsewhere.test' })).status, 200)
  await person.confirm()
  assert.equal((await save(person.app, { recovery: '' })).status, 403)
  assert.equal(await person.saved(), 'mine@elsewhere.test')
})
