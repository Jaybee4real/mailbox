import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'parallel-guessing-test-'))
process.env.DATABASE_URL = `file:${directory}/test.sqlite`
process.env.MAIL_ADDRESS_DOMAIN = 'example.com'
process.env.MAIL_SEATS = '[]'
process.env.MAIL_SESSION_SECRET = 'test-session-secret'
process.env.TURNSTILE_SECRET_KEY = 'test-turnstile-secret'
after(() => rmSync(directory, { recursive: true, force: true }))

const PASSWORD = 'correct horse battery staple'
const NATIVE = { 'x-mail-client': 'vela-native' }
let ipCounter = 0
const freshIp = () => `203.0.113.${++ipCounter}`

const request = (path: string, body: unknown, options: { ip?: string; method?: string; headers?: Record<string, string> } = {}) =>
  new Request(`https://mail.example.com${path}`, {
    method: options.method ?? 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': options.ip ?? freshIp(), ...options.headers },
    body: JSON.stringify(body),
  })

async function account(email: string) {
  const mailbox = await import('./mailbox.ts')
  const { hashPassword } = await import('./password.ts')
  const { issueSession, attachSession } = await import('./session.ts')
  const { currentFingerprint } = await import('./dev-auth.ts')
  const { NextResponse } = await import('next/server')
  await mailbox.createAccount({ email, address: email, status: 'active' })
  await mailbox.setAccountPassword(email, await hashPassword(PASSWORD))
  const signedIn = attachSession(NextResponse.json({}), issueSession(email, await currentFingerprint(email)))
  return { mailbox, cookie: { cookie: (signedIn.headers.get('set-cookie') ?? '').split(';')[0] } }
}

const statuses = (responses: Response[]) =>
  responses.reduce<Record<number, number>>((tally, response) => ({ ...tally, [response.status]: (tally[response.status] ?? 0) + 1 }), {})

test('thirty app sign-ins sent together check at most ten passwords', async () => {
  const { POST } = await import('../app/api/mail/login/route.ts')
  const { mailbox } = await account('native-burst@example.com')
  const responses = await Promise.all(Array.from({ length: 30 }, (_, index) =>
    POST(request('/api/mail/login', { email: 'native-burst@example.com', password: `guess ${index}` }, { headers: NATIVE }))))
  const tally = statuses(responses)
  assert.equal(tally[200], undefined)
  assert.ok(tally[401] <= 10, `${tally[401]} passwords were checked`)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.ok((await mailbox.countWrongPasswords('native-burst@example.com', new Date(0).toISOString())) <= 10)
})

test('codes sent together over many sign-ins stop at the account limit', async () => {
  const { POST } = await import('../app/api/mail/login/verify/route.ts')
  const { mailbox } = await account('code-burst@example.com')
  const { newChallengeId, newTotpSecret } = await import('./two-factor.ts')
  await mailbox.setTotpPending('code-burst@example.com', newTotpSecret())
  await mailbox.activateTotp('code-burst@example.com')
  const challenges = Array.from({ length: 10 }, () => newChallengeId())
  for (const challenge of challenges) await mailbox.createLoginChallenge(challenge, 'code-burst@example.com', 'signin', 60_000)
  const responses = await Promise.all(challenges.flatMap(challenge => Array.from({ length: 4 }, () =>
    POST(request('/api/mail/login/verify', { challenge, method: 'authenticator', code: 'abcdef' })))))
  assert.deepEqual(statuses(responses), { 401: 20, 429: 20 })
})

test('an authenticator code signs in once, however it is replayed', async () => {
  const { POST } = await import('../app/api/mail/login/verify/route.ts')
  const { mailbox } = await account('replay@example.com')
  const { newChallengeId, newTotpSecret, totpAt } = await import('./two-factor.ts')
  const secret = newTotpSecret()
  await mailbox.setTotpPending('replay@example.com', secret)
  await mailbox.activateTotp('replay@example.com')
  const code = totpAt(secret, Date.now())
  const attempt = async (challenge: string) => POST(request('/api/mail/login/verify', { challenge, method: 'authenticator', code }))
  const first = newChallengeId()
  const second = newChallengeId()
  for (const challenge of [first, second]) await mailbox.createLoginChallenge(challenge, 'replay@example.com', 'signin', 60_000)
  const together = await Promise.all([attempt(first), attempt(first), attempt(first)])
  assert.equal(together.filter(response => response.status === 200).length, 1, 'one sign-in from one code')
  assert.equal((await attempt(second)).status, 401, 'the same code does not finish a second sign-in')
  const { claimTotpStep } = mailbox
  const step = Math.floor(Date.now() / 30_000) + 5
  assert.equal(await claimTotpStep('replay@example.com', step), true, 'the next code works')
  assert.equal(await claimTotpStep('replay@example.com', step - 1), false, 'an older one never does')
})

test('an emailed code signs in once when it is sent twice together', async () => {
  const { POST } = await import('../app/api/mail/login/verify/route.ts')
  const { mailbox } = await account('email-code@example.com')
  const { newChallengeId, hashEmailCode } = await import('./two-factor.ts')
  await mailbox.setRecoveryEmail('email-code@example.com', 'ada@elsewhere.com')
  await mailbox.markRecoveryVerified('email-code@example.com', 'ada@elsewhere.com')
  await mailbox.setEmailCodes('email-code@example.com', true)
  const challenge = newChallengeId()
  await mailbox.createLoginChallenge(challenge, 'email-code@example.com', 'signin', 60_000)
  await mailbox.setChallengeCode(challenge, hashEmailCode(challenge, '123456'))
  const responses = await Promise.all(Array.from({ length: 4 }, () =>
    POST(request('/api/mail/login/verify', { challenge, method: 'email', code: '123456' }))))
  assert.deepEqual(statuses(responses), { 200: 1, 401: 3 })
})

test('PINs sent together stop at five, and the right one among them does not open a locked account', async () => {
  const route = await import('../app/api/mail/pin/route.ts')
  const { mailbox, cookie } = await account('pin-burst@example.com')
  const { hashPin } = await import('./pin.ts')
  await mailbox.savePin('pin-burst@example.com', hashPin('482915'))
  const guess = (pin: string, method = 'POST') => {
    const call = method === 'DELETE' ? route.DELETE : route.POST
    return call(request('/api/mail/pin', { pin }, { method, headers: cookie }))
  }
  const responses = await Promise.all(Array.from({ length: 12 }, (_, index) => guess(String(100000 + index), index % 2 ? 'DELETE' : 'POST')))
  assert.deepEqual(statuses(responses), { 401: 4, 423: 8 })
  assert.equal((await guess('482915')).status, 423)

  await mailbox.clearPinLock('pin-burst@example.com')
  for (let index = 0; index < 4; index += 1) assert.equal((await guess('000000')).status, 401)
  assert.equal((await guess('482915')).status, 200, 'the fifth try still counts when it is right')
  assert.deepEqual(await mailbox.pinState('pin-burst@example.com').then(({ failed, locked }) => ({ failed, locked })), { failed: 0, locked: false })
})

test('every route that asks for your own password shares one limit, and right ones cost nothing', async () => {
  const security = await import('../app/api/mail/security/route.ts')
  const passkeys = await import('../app/api/mail/passkeys/options/route.ts')
  const password = await import('../app/api/mail/password/route.ts')
  const pin = await import('../app/api/mail/pin/route.ts')
  const { cookie } = await account('own-password@example.com')
  const calls = [
    (secret: string) => security.POST(request('/api/mail/security', { action: 'email-off', password: secret }, { headers: cookie })),
    (secret: string) => passkeys.POST(request('/api/mail/passkeys/options', { password: secret }, { headers: cookie })),
    (secret: string) => password.POST(request('/api/mail/password', { current: secret, next: 'a much longer passphrase 42' }, { headers: cookie })),
    (secret: string) => pin.PUT(request('/api/mail/pin', { pin: '482915', password: secret }, { method: 'PUT', headers: cookie })),
  ]
  for (let index = 0; index < 12; index += 1) assert.equal((await calls[0](PASSWORD)).status, 200)
  const responses = await Promise.all(Array.from({ length: 24 }, (_, index) => calls[index % 4](`guess ${index}`)))
  const limited = responses.filter(response => response.status === 429).length
  assert.equal(limited, 14, 'ten guesses are checked across all four routes')
})

test('a signed-in session cannot swap an authenticator that is already on', async () => {
  const { POST } = await import('../app/api/mail/security/route.ts')
  const { mailbox, cookie } = await account('swap@example.com')
  const { totpAt } = await import('./two-factor.ts')
  const act = (body: unknown) => POST(request('/api/mail/security', body, { headers: cookie }))
  const started = await (await act({ action: 'authenticator-start' })).json()
  assert.equal((await act({ action: 'authenticator-confirm', code: totpAt(started.secret, Date.now()) })).status, 200)
  assert.equal((await act({ action: 'authenticator-start' })).status, 409)
  assert.equal(await mailbox.totpSecretFor('swap@example.com', 'active'), started.secret)
  assert.equal((await act({ action: 'authenticator-off', password: PASSWORD })).status, 200)
  assert.equal((await act({ action: 'authenticator-start' })).status, 200)
})

test('a confirmation link for an old recovery address cannot confirm the new one', async () => {
  const { mailbox } = await account('recovery@example.com')
  await mailbox.setRecoveryEmail('recovery@example.com', 'first@elsewhere.com')
  await mailbox.createResetToken('recovery@example.com', 'old-link', Date.now() + 60_000, 'verify-recovery')
  await mailbox.createResetToken('recovery@example.com', 'reset-link', Date.now() + 60_000)
  await mailbox.setRecoveryEmail('recovery@example.com', 'second@elsewhere.com')
  assert.equal(await mailbox.consumeToken('old-link', 'verify-recovery'), null)
  assert.equal(await mailbox.resetTokenEmail('reset-link'), 'recovery@example.com', 'a password reset in flight is untouched')
})

test('a shared file password stops at a limit per file, from any number of addresses', async () => {
  const { POST } = await import('../app/api/share/[id]/route.ts')
  const mailbox = await import('./mailbox.ts')
  const { hashPassword } = await import('./password.ts')
  const settings = { expiresAt: null, availableAt: null, maxDownloads: null, maxViews: null, access: 'both' as const }
  await mailbox.createShare({ id: 'share-burst', objectKey: 'shares/x/file.pdf', filename: 'file.pdf', size: 1, passwordHash: await hashPassword(PASSWORD), owner: 'ada@example.com', settings })
  const responses = await Promise.all(Array.from({ length: 70 }, (_, index) =>
    POST(request('/api/share/share-burst', { password: `guess ${index}` }), { params: Promise.resolve({ id: 'share-burst' }) })))
  assert.deepEqual(statuses(responses), { 403: 60, 429: 10 })
})
