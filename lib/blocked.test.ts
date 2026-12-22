import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'blocked-test-'))
process.env.DATABASE_URL = `file:${directory}/test.sqlite`
process.env.VELA_API_URL = 'https://vela.example.com'
process.env.VELA_API_KEY = 'vela_test'
after(() => rmSync(directory, { recursive: true, force: true }))

let checkCalls = 0
let velaAvailable = true
const sentBodies: Array<Record<string, unknown>> = []
globalThis.fetch = async (input, init) => {
  const url = String(input)
  assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer vela_test')
  if (url === 'https://vela.example.com/api/v1/suppressions/check') {
    checkCalls += 1
    if (!velaAvailable) throw new Error('connect ECONNREFUSED')
    const asked = JSON.parse(String(init?.body)).addresses as string[]
    const known = [{ address: 'Dead@Example.com', reason: 'bounce', detail: 'Hard bounce', createdAt: '2026-10-01T00:00:00.000Z', shared: true }]
    return new Response(JSON.stringify({ data: known.filter(entry => asked.includes(entry.address.toLowerCase())) }))
  }
  if (url.startsWith('https://vela.example.com/api/v1/suppressions?address=')) return new Response(JSON.stringify({ still_blocked: null }))
  if (url === 'https://vela.example.com/api/v1/emails') {
    sentBodies.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify({ id: 'sent-1' }))
  }
  throw new Error(`unexpected fetch ${url}`)
}

test("addresses on Vela's shared list are refused before sending and remembered", async () => {
  const { blockedAmong, listBlocked, unblockAddress } = await import('./blocked.ts')
  const blocked = await blockedAmong(['Someone <dead@example.com>', 'fine@example.com'])
  assert.deepEqual(blocked.map(entry => [entry.address, entry.reason]), [['dead@example.com', 'bounce']])
  assert.ok((await listBlocked()).some(entry => entry.address === 'dead@example.com'))

  const callsBefore = checkCalls
  assert.equal((await blockedAmong(['dead@example.com'])).length, 1)
  assert.equal(checkCalls, callsBefore, 'a remembered address is answered locally')

  assert.equal(await unblockAddress('dead@example.com'), null)
  assert.ok(!(await listBlocked()).some(entry => entry.address === 'dead@example.com'))
})

test('a blocked recipient gets the mail only when the sender chose to send anyway', async () => {
  const { blockedAmong } = await import('./blocked.ts')
  const { sendMail } = await import('./mail-provider.ts')
  const mail = { from: 'us@example.com', to: ['Dead <dead@example.com>'], subject: 'Hello', text: 'Hello' }

  await assert.rejects(sendMail(mail), { name: 'BlockedRecipientsError' })
  await assert.rejects(sendMail({ ...mail, sendAnyway: ['fine@example.com'] }), { name: 'BlockedRecipientsError' })
  assert.equal(sentBodies.length, 0)

  const queued = JSON.parse(JSON.stringify({ ...mail, sendAnyway: ['dead@example.com'] }))
  assert.equal((await sendMail(queued)).id, 'sent-1')
  assert.deepEqual(sentBodies[0].to, ['Dead <dead@example.com>'])
  assert.deepEqual(sentBodies[0].override_suppression, ['dead@example.com'])
  assert.equal((await blockedAmong(['dead@example.com'])).length, 1, 'the address stays blocked for the next message')
})

test('an unreachable Vela never blocks a send on its own', async () => {
  const { blockedAmong } = await import('./blocked.ts')
  velaAvailable = false
  assert.deepEqual(await blockedAmong(['new-person@example.com']), [])
})
