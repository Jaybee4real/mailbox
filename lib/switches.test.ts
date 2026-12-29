import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, mock } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'switches-test-'))
process.env.DATABASE_URL = `file:${directory}/test.sqlite`
process.env.MAIL_ADDRESS_DOMAIN = 'example.com'
process.env.NEXT_PUBLIC_MAIL_PUBLIC_URL = 'https://mail.example.com'
process.env.MAIL_SEATS = '[]'
process.env.MAIL_SESSION_SECRET = 'test-session-secret'
process.env.VELA_WEBHOOK_SECRET = 'whsec_dGVzdA=='
process.env.VELA_SWITCHES_URL = 'https://switches.example.com/vela-mail'
after(() => rmSync(directory, { recursive: true, force: true }))

let answer: () => Response | Promise<Response> = () => Response.json({ v: 1 })
globalThis.fetch = async input => {
  assert.equal(String(input), process.env.VELA_SWITCHES_URL)
  return answer()
}
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-29T10:00:00Z') })
const later = (seconds: number) => mock.timers.tick(seconds * 1000)
const on = () => Response.json({ v: 1, maintenance: { on: true, title: 'Moving shelves', message: 'Back soon' }, noAccess: { title: 'Not here' } })

async function parts() {
  const { currentSwitches } = await import('./switches.ts')
  const { mailAuthGuard, currentFingerprint } = await import('./dev-auth.ts')
  const { issueSession } = await import('./session.ts')
  return { currentSwitches, mailAuthGuard, currentFingerprint, issueSession, mailbox: await import('./mailbox.ts') }
}

async function visitor(email: string) {
  const { issueSession, currentFingerprint } = await parts()
  const token = issueSession(email, await currentFingerprint(email))
  return new Request('https://mail.example.com/api/mail/me', { headers: { cookie: `mp_mail_session=${token}` } })
}

async function set(next: typeof answer) {
  answer = next
  later(61)
  return (await parts()).currentSwitches()
}

test('an answer that fails, or is not ours, leaves the mailbox open', async () => {
  for (const broken of [
    () => new Response('nope', { status: 500 }),
    () => new Response('<html>'),
    () => Response.json({ v: 9, maintenance: { on: true } }),
    () => Promise.reject(new TypeError('fetch failed')),
  ])
    assert.equal((await set(broken)).maintenance, null)
})

test('the switch is seen within a minute, both ways, without holding up a request', async () => {
  const { currentSwitches } = await parts()
  assert.equal((await set(() => Response.json({ v: 1 }))).maintenance, null)
  answer = on
  later(20)
  assert.equal((await currentSwitches()).maintenance, null)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await currentSwitches()).maintenance?.title, 'Moving shelves')
  assert.equal((await set(() => new Response('', { status: 502 }))).maintenance, null)
})

test('maintenance refuses mail and sign-in with one code and the screen, and nothing else', async () => {
  const { mailAuthGuard, mailbox } = await parts()
  const login = await import('../app/api/mail/login/route.ts')
  const logout = await import('../app/api/mail/logout/route.ts')
  const inbox = await import('../app/api/mail/inbox/route.ts')
  const run = await import('../app/api/mail/scheduled/run/route.ts')
  const relay = await import('../app/api/switches/route.ts')
  await mailbox.createAccount({ email: 'ada@example.com', address: 'ada@example.com', status: 'active' })
  await set(on)
  const refused = await mailAuthGuard(await visitor('ada@example.com'))
  assert.equal(refused?.status, 503)
  assert.equal(refused?.headers.get('x-mail-notice'), 'maintenance')
  const body = await refused!.json()
  assert.equal(body.code, 'maintenance')
  assert.equal(body.screen.title, 'Moving shelves')
  const signIn = await login.POST(new Request('https://mail.example.com/api/mail/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))
  assert.equal(signIn.status, 503)

  assert.equal(await mailAuthGuard(await visitor('ada@example.com'), { duringMaintenance: true }), null)
  assert.equal((await logout.POST()).status, 200)
  assert.equal((await relay.GET()).status, 200)
  const incoming = await inbox.POST(new Request('https://mail.example.com/api/mail/inbox', { method: 'POST', body: '{}' }))
  const scheduled = await run.POST(new Request('https://mail.example.com/api/mail/scheduled/run', { method: 'POST' }))
  for (const response of [incoming, scheduled]) assert.notEqual(response.status, 503)
})

test('only someone who was let in before is told their access has gone', async () => {
  const { mailAuthGuard, mailbox } = await parts()
  await set(() => Response.json({ v: 1, noAccess: { title: 'Not here' } }))
  await mailbox.createAccount({ email: 'gone@example.com', address: 'gone@example.com', status: 'active' })
  const request = await visitor('gone@example.com')
  assert.equal(await mailAuthGuard(request), null)
  await mailbox.deleteAccount('gone@example.com')
  const refused = await mailAuthGuard(request)
  assert.equal(refused?.status, 403)
  const body = await refused!.json()
  assert.equal(body.code, 'no_access')
  assert.match(body.error, /authentication required|session|sign in/i, 'apps up to 1.3.1 end the session on these words')
  assert.equal(body.screen.title, 'Not here')

  const stranger = await mailAuthGuard(new Request('https://mail.example.com/api/mail/me'))
  assert.equal((await stranger!.json()).code, undefined)
  const forged = new Request('https://mail.example.com/api/mail/me', { headers: { cookie: 'mp_mail_session=Z29uZUBleGFtcGxlLmNvbQ.9999999999999.x.y' } })
  assert.equal((await (await mailAuthGuard(forged))!.json()).code, undefined)
})
