import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, beforeEach } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'app-check-test-'))
process.env.DATABASE_URL = `file:${directory}/test.sqlite`
process.env.MAIL_ADDRESS_DOMAIN = 'example.com'
process.env.MAIL_SEATS = '[]'
process.env.MAIL_SESSION_SECRET = 'test-session-secret'
process.env.TURNSTILE_SECRET_KEY = 'test-turnstile-secret'
process.env.FIREBASE_PROJECT_NUMBER = '1094269359826'
process.env.FIREBASE_APP_CHECK_APPS = '1:1094269359826:ios:app,1:1094269359826:android:app'
after(() => rmSync(directory, { recursive: true, force: true }))

const PROJECT = process.env.FIREBASE_PROJECT_NUMBER
const IOS_APP = '1:1094269359826:ios:app'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const { privateKey: strangerKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const KID = 'test-kid'
const CHALLENGE = 'c'.repeat(32)

let keyFetches = 0
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = String(input)
  if (url === 'https://firebaseappcheck.googleapis.com/v1/jwks') {
    keyFetches += 1
    return new Response(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }] }))
  }
  if (url.startsWith('https://vela.example.com/')) return new Response(JSON.stringify({ allowed: true }))
  if (url.includes('challenges.cloudflare.com')) return new Response(JSON.stringify({ success: false }))
  return realFetch(input, init)
}

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

function mint(overrides: { claims?: Record<string, unknown>; header?: Record<string, unknown>; key?: typeof privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000)
  const header = part({ alg: 'RS256', typ: 'JWT', kid: KID, ...overrides.header })
  const claims = part({
    iss: `https://firebaseappcheck.googleapis.com/${PROJECT}`,
    aud: [`projects/${PROJECT}`, 'projects/vela-mail-novacraft'],
    sub: IOS_APP,
    iat: now,
    exp: now + 3600,
    ...overrides.claims,
  })
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), overrides.key ?? privateKey).toString('base64url')
  return `${header}.${claims}.${signature}`
}

const withToken = (token?: string) => new Request('https://mail.example.com', { headers: token ? { 'x-firebase-appcheck': token } : {} })

let ipCounter = 0
const freshIp = () => `203.0.113.${++ipCounter}`

function resetRequest(options: { email: string; token?: string; browser?: boolean }) {
  return new Request('https://mail.example.com/api/mail/request-reset', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-real-ip': freshIp(),
      ...(options.browser ? { origin: 'https://mail.example.com', 'sec-fetch-mode': 'cors' } : { 'x-mail-client': 'vela-native' }),
      ...(options.token ? { 'x-firebase-appcheck': options.token } : {}),
    },
    body: JSON.stringify({ email: options.email }),
  })
}

beforeEach(() => {
  delete process.env.APP_CHECK_MODE
})

test('a token Firebase minted for one of our apps passes', async () => {
  const { appCheckVerified } = await import('./app-check.ts')
  assert.equal(await appCheckVerified(withToken(mint())), true)
})

test('tokens for another project, another app, past expiry, or signed by anyone else fail', async () => {
  const { appCheckVerified } = await import('./app-check.ts')
  const refused = [
    mint({ claims: { aud: ['projects/999'] } }),
    mint({ claims: { iss: 'https://firebaseappcheck.googleapis.com/999' } }),
    mint({ claims: { sub: '1:1094269359826:web:someone-else' } }),
    mint({ claims: { exp: Math.floor(Date.now() / 1000) - 1 } }),
    mint({ claims: { iat: Math.floor(Date.now() / 1000) + 3600 } }),
    mint({ key: strangerKey }),
    mint({ header: { alg: 'none' } }),
    'not.a.token',
    'garbage',
  ]
  for (const token of refused) assert.equal(await appCheckVerified(withToken(token)), false, token.slice(0, 40))
  assert.equal(await appCheckVerified(withToken()), false)
})

test('the signing keys are fetched once and reused', async () => {
  const { appCheckVerified, resetAppCheckKeysForTests } = await import('./app-check.ts')
  resetAppCheckKeysForTests()
  const before = keyFetches
  for (let count = 0; count < 5; count++) await appCheckVerified(withToken(mint()))
  assert.equal(keyFetches - before, 1)
})

test('without a project number or app list the check is off', async () => {
  const { appCheckMode } = await import('./app-check.ts')
  const apps = process.env.FIREBASE_APP_CHECK_APPS
  process.env.FIREBASE_APP_CHECK_APPS = ''
  assert.equal(appCheckMode(), 'off')
  process.env.FIREBASE_APP_CHECK_APPS = apps
  assert.equal(appCheckMode(), 'monitor')
  process.env.APP_CHECK_MODE = 'prefer'
  assert.equal(appCheckMode(), 'prefer')
  process.env.APP_CHECK_MODE = 'require'
  assert.equal(appCheckMode(), 'require')
})

test('the verdict tells a missing token from an invalid one', async () => {
  const { appCheckVerdict } = await import('./app-check.ts')
  assert.equal(await appCheckVerdict(withToken()), 'missing')
  assert.equal(await appCheckVerdict(withToken(mint({ claims: { exp: 1 } }))), 'invalid')
  assert.equal(await appCheckVerdict(withToken(mint())), 'valid')
})

test('monitor mode logs each verdict, never the token, and refuses nothing', async context => {
  const { POST } = await import('../app/api/mail/request-reset/route.ts')
  const logged: string[] = []
  context.mock.method(console, 'info', (line: string) => logged.push(line))
  const forged = mint({ key: strangerKey })
  for (let count = 0; count < 25; count++) {
    assert.equal((await POST(resetRequest({ email: `monitor-${count}@example.com`, token: count % 2 ? forged : undefined }))).status, 200)
  }
  assert.equal(logged[0], '[app-check] route=request-reset verdict=missing mode=monitor')
  assert.equal(logged[1], '[app-check] route=request-reset verdict=invalid mode=monitor')
  assert.ok(logged.every(line => !line.includes(forged)))
})

test('asking for an emailed code needs a token in require mode, except from a browser', async () => {
  process.env.APP_CHECK_MODE = 'require'
  const { POST } = await import('../app/api/mail/login/email-code/route.ts')
  const ask = (headers: Record<string, string>) =>
    POST(
      new Request('https://mail.example.com/api/mail/login/email-code', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': freshIp(), ...headers },
        body: JSON.stringify({ challenge: CHALLENGE }),
      }),
    )
  assert.equal((await ask({ 'x-mail-client': 'vela-native' })).status, 403)
  assert.equal((await ask({ 'x-mail-client': 'vela-native', 'x-firebase-appcheck': mint() })).status, 401)
  assert.equal((await ask({ origin: 'https://mail.example.com', 'sec-fetch-mode': 'cors' })).status, 401)
})

test('in prefer mode old app builds share one reset budget across every IP; attested ones do not spend it', async () => {
  process.env.APP_CHECK_MODE = 'prefer'
  const { POST } = await import('../app/api/mail/request-reset/route.ts')
  for (let count = 0; count < 20; count++) assert.equal((await POST(resetRequest({ email: `old-${count}@example.com` }))).status, 200)
  assert.equal((await POST(resetRequest({ email: 'old-20@example.com' }))).status, 429)
  assert.equal((await POST(resetRequest({ email: 'attested@example.com', token: mint() }))).status, 200)
})

test('in require mode an unattested native request is told to update, an attested one goes through', async () => {
  process.env.APP_CHECK_MODE = 'require'
  const { POST } = await import('../app/api/mail/request-reset/route.ts')
  const refused = await POST(resetRequest({ email: 'require-old@example.com' }))
  assert.equal(refused.status, 403)
  assert.equal((await refused.json()).code, 'app_update_required')
  assert.equal((await POST(resetRequest({ email: 'require-new@example.com', token: mint() }))).status, 200)
})

test('a browser never gets the native path by adding a token: Turnstile still decides', async () => {
  const { POST } = await import('../app/api/mail/request-reset/route.ts')
  const response = await POST(resetRequest({ email: 'browser@example.com', browser: true, token: mint() }))
  assert.equal(response.status, 403)
  assert.equal((await response.json()).human, false)
})
