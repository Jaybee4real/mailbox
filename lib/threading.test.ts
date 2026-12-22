import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'threading-test-'))
process.env.DATABASE_URL = `file:${directory}/test.sqlite`
process.env.MAIL_ADDRESS_DOMAIN = 'metro.example'
process.env.MAIL_SEATS = '[]'
process.env.THREADS_LIVE = '1'
after(() => rmSync(directory, { recursive: true, force: true }))

const owner = 'eokpata@metro.example'

async function receive(id: string, from: string, subject: string, at: string, headers: Record<string, string>) {
  const mailbox = await import('./mailbox.ts')
  await mailbox.appendInbound({ id, from, to: [owner], cc: [], bcc: [], replyTo: [], subject, html: null, text: 'body', headers, receivedAt: at, read: false, attachments: [], owner })
}

async function threadOf(id: string): Promise<string> {
  const { db } = await import('./mailbox.ts')
  const rows = await db()`SELECT thread_id FROM mail_inbox WHERE id = ${id}`
  return String(rows[0]?.thread_id)
}

test('conversations follow reply headers and the subject, as Gmail does', async () => {
  const mailbox = await import('./mailbox.ts')
  await receive('cor-1', 'uw@coronation.example', 'CREDIT LIFE QUOTE', '2026-10-16T10:20:00.000Z', { 'message-id': '<cor-1@coronation.example>' })
  await receive('pz-1', 'musa@zenith.example', 'CREDIT LIFE QUOTE', '2026-10-16T10:30:00.000Z', { 'message-id': '<pz-1@zenith.example>' })
  assert.notEqual(await threadOf('cor-1'), await threadOf('pz-1'), 'the same title from two companies is two conversations')

  await mailbox.recordSentMessage({ id: 'vela-sent-1', from: owner, to: ['uw@coronation.example'], cc: [], bcc: [], replyTo: [], subject: 'Re: CREDIT LIFE QUOTE', html: null, text: 'ok', createdAt: '2026-10-16T13:43:00.000Z', providerId: '011001a1-ses-id-000000' })
  await mailbox.recordSentMeta('vela-sent-1', owner, false, '<cor-1@coronation.example>')
  await receive('cor-2', 'uw@coronation.example', 'Re: CREDIT LIFE QUOTE', '2026-10-17T09:00:00.000Z', {
    'message-id': '<cor-2@coronation.example>',
    'in-reply-to': '<011001a1-ses-id-000000@eu-north-1.amazonses.com>',
  })
  assert.equal(await threadOf('cor-2'), await threadOf('cor-1'), "a reply that names only our sent message joins the message we answered")

  await receive('pz-2', 'musa@zenith.example', 'RE: Credit Life Quote', '2026-10-17T10:00:00.000Z', {
    'message-id': '<pz-2@zenith.example>',
    'in-reply-to': '<pz-1@zenith.example>',
    references: '<pz-1@zenith.example>',
  })
  assert.equal(await threadOf('pz-2'), await threadOf('pz-1'))
  assert.notEqual(await threadOf('pz-2'), await threadOf('cor-1'))

  await receive('cor-3', 'uw@coronation.example', 'Policy schedule attached', '2026-10-18T09:00:00.000Z', {
    'message-id': '<cor-3@coronation.example>',
    'in-reply-to': '<cor-2@coronation.example>',
  })
  assert.notEqual(await threadOf('cor-3'), await threadOf('cor-1'), 'a changed subject starts a new conversation')

  await receive('cor-4', 'Underwriting <UW@coronation.example>', 'Re: CREDIT LIFE QUOTE', '2026-10-19T09:00:00.000Z', { 'message-id': '<cor-4@coronation.example>' })
  assert.equal(await threadOf('cor-4'), await threadOf('cor-1'), 'with no reply headers, the same subject from the same sender within 7 days joins')
  assert.notEqual(await threadOf('cor-4'), await threadOf('pz-1'))

  await receive('ax-1', 'claims@axa.example', 'CREDIT LIFE QUOTE', '2026-10-19T10:00:00.000Z', { 'message-id': '<ax-1@axa.example>' })
  assert.notEqual(await threadOf('ax-1'), await threadOf('cor-1'), 'another sender with the same subject starts its own conversation')
  assert.notEqual(await threadOf('ax-1'), await threadOf('pz-1'))

  await receive('cor-5', 'uw@coronation.example', 'CREDIT LIFE QUOTE', '2026-11-02T09:00:00.000Z', { 'message-id': '<cor-5@coronation.example>' })
  const later = await threadOf('cor-5')
  assert.notEqual(later, await threadOf('cor-1'), 'more than 7 days later starts a new conversation')
  const offer = await mailbox.earlierInboxConversation(owner, later)
  assert.equal(offer?.threadId, await threadOf('cor-1'), 'and offers to add it to the earlier one')
  assert.equal(await mailbox.earlierInboxConversation(owner, await threadOf('pz-2')), null, 'a conversation begun by a reply is never offered')
  await mailbox.joinInboxConversation(owner, later, offer!.threadId)
  assert.equal(await threadOf('cor-5'), await threadOf('cor-1'), 'adding it moves the conversation into the earlier one')
})

test('fresh sends with the same subject from the same address share one conversation in Sent', async () => {
  const mailbox = await import('./mailbox.ts')
  const send = (id: string, to: string, at: string, over: Partial<{ from: string; inReplyTo: string | null; joinedTo: string | null }> = {}) =>
    ({ id, providerId: null, inReplyTo: null, joinedTo: null, owner, from: owner, subject: '2027 RENEWAL OF FIRE', createdAt: at, to, ...over })
  const groups = await mailbox.sentConversations([
    send('custodian', 'a@custodian.example', '2026-12-08T14:19:00.000Z'),
    send('sti', 'b@sti.example', '2026-12-08T14:30:00.000Z'),
    send('toyota', 'c@toyota.example', '2026-12-08T14:45:00.000Z'),
    send('claims', 'd@toyota.example', '2026-12-08T14:50:00.000Z', { from: 'claims@metro.example' }),
    send('january', 'e@toyota.example', '2027-01-20T09:00:00.000Z'),
    send('joined', 'f@toyota.example', '2027-03-01T09:00:00.000Z', { joinedTo: 'custodian' }),
  ])
  const key = groups.get('custodian')?.key
  assert.equal(groups.get('sti')?.key, key)
  assert.equal(groups.get('toyota')?.key, key)
  assert.equal(groups.get('joined')?.key, key, 'a send the owner added to the conversation joins it')
  assert.equal(groups.get('custodian')?.count, 4)
  assert.notEqual(groups.get('claims')?.key, key, 'another sending address stays apart')
  assert.notEqual(groups.get('january')?.key, key, 'more than 7 days later stays apart')
})

test('a sent reply counts the received mail of the conversation it answers', async () => {
  const mailbox = await import('./mailbox.ts')
  await receive('lag-1', 'ops@lagoon.example', 'MARINE COVER', '2026-12-01T09:00:00.000Z', { 'message-id': '<lag-1@lagoon.example>' })
  await receive('lag-2', 'ops@lagoon.example', 'MARINE COVER', '2026-12-01T10:00:00.000Z', { 'message-id': '<lag-2@lagoon.example>', 'in-reply-to': '<lag-1@lagoon.example>' })
  const groups = await mailbox.sentConversations([
    { id: 'lag-reply', providerId: null, inReplyTo: 'lag-2@lagoon.example', joinedTo: null, owner, from: owner, subject: 'MARINE COVER', createdAt: '2026-12-01T11:00:00.000Z' },
  ])
  assert.equal(groups.get('lag-reply')?.count, 3)
})

test('a sent reply finds the conversation it answered, by id, Message-ID or a mention', async () => {
  const mailbox = await import('./mailbox.ts')
  await receive('look-1', 'ada@lookup.example', 'Motor fleet', '2026-09-01T09:00:00.000Z', { 'message-id': '<look-1@lookup.example>' })
  await receive('look-2', 'ada@lookup.example', 'Goods in transit', '2026-09-02T09:00:00.000Z', {
    'message-id': '<look-2@lookup.example>',
    'in-reply-to': '<gone@lookup.example>',
    references: '<root@lookup.example> <gone@lookup.example>',
  })
  assert.equal(await mailbox.threadIdForMessage('look-1'), await threadOf('look-1'))
  assert.equal(await mailbox.threadIdForMessage('<look-1@lookup.example>', owner.toUpperCase()), await threadOf('look-1'))
  assert.equal(await mailbox.threadIdForMessage('<root@lookup.example>', owner), await threadOf('look-2'), 'a message we never held is found through mail that mentions it')
  assert.equal(await mailbox.threadIdForMessage('<look-1@lookup.example>', 'someone-else@example.com'), null)
  assert.equal(await mailbox.threadIdForMessage('<nowhere@lookup.example>'), null)
})

test("a sender's first message is the earliest from its domain, subdomains included", async () => {
  const mailbox = await import('./mailbox.ts')
  await receive('first-2', 'Bola <bola@First-Seen.example>', 'Second', '2026-08-02T09:00:00.000Z', {})
  await receive('first-1', 'news@mail.first-seen.example', 'First', '2026-08-01T09:00:00.000Z', {})
  await receive('first-0', 'x@notfirst-seen.example', 'Other', '2026-07-01T09:00:00.000Z', {})
  assert.equal((await mailbox.senderStanding(owner, 'first-seen.example')).firstSeen, '2026-08-01T09:00:00.000Z')
  assert.equal((await mailbox.senderStanding(owner, 'bola@first-seen.example')).firstSeen, '2026-08-02T09:00:00.000Z')
  assert.equal((await mailbox.senderStanding(owner, 'unknown-sender.example')).firstSeen, null)
})
