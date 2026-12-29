import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import type { InboxFilter } from './inbox-filters.ts'

const directory = mkdtempSync(join(tmpdir(), 'shared-threads-test-'))
process.env.DATABASE_URL = `file:${directory}/test.sqlite`
process.env.MAIL_SEATS = '[]'
process.env.THREADS_LIVE = '1'
process.env.MAIL_PRIORITY_SENDERS = 'boss@client.com'
after(() => rmSync(directory, { recursive: true, force: true }))

let mailbox: typeof import('./mailbox.ts')
let tursoQuery: typeof import('./turso.ts').tursoQuery

const OWNERS = ['one@example.com', 'two@example.com']
const RULES: InboxFilter[] = [{ kind: 'senderPrefix', value: 'robot' }]
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString()

const receive = (id: string, owner: string, from: string, minute: number, subject = `Subject ${id}`) =>
  mailbox.appendInbound({
    id, owner, from, subject, to: [owner], cc: [], bcc: [], replyTo: [], html: null, text: `Body ${id}`,
    headers: { 'message-id': `<${id}@sender>` }, receivedAt: at(minute), read: false, attachments: [],
  } as never)

before(async () => {
  mailbox = await import('./mailbox.ts')
  ;({ tursoQuery } = await import('./turso.ts'))
  await mailbox.ensureMailSchema()
  for (let index = 0; index < 40; index++) {
    const from = index % 10 === 0 ? 'robot@machine.com' : index === 7 ? 'Boss <boss@client.com>' : `person${index}@client.com`
    await receive(`m${index}`, OWNERS[0], from, index)
    if (index % 2 === 0) await receive(`m${index}~two`, OWNERS[1], from, index, `Subject m${index}`)
  }
})

const everyPage = async (folder: 'inbox' | 'filtered' | 'priority' | 'trash', limit: number, filters: InboxFilter[] = []) => {
  const seen: Array<{ subject: string; unread: number }> = []
  let cursor: string | null = null
  do {
    const page = await mailbox.listThreads(null, folder, limit, cursor, filters)
    seen.push(...page.rows.map(row => ({ subject: row.subject, unread: row.unreadCount })))
    cursor = page.nextCursor
  } while (cursor)
  return seen
}
const newestFirst = (keep: (index: number) => boolean) =>
  [...Array(40).keys()].reverse().filter(keep).map(index => ({ subject: `Subject m${index}`, unread: index % 2 === 0 ? 2 : 1 }))

test('every mailbox together lists each conversation once, newest first, whatever the page size', async () => {
  for (const limit of [1, 3, 7, 100]) assert.deepEqual(await everyPage('inbox', limit), newestFirst(() => true), `pages of ${limit}`)
})

test('rules and priority hold across mailboxes', async () => {
  assert.deepEqual(await everyPage('inbox', 3, RULES), newestFirst(index => index % 10 !== 0))
  assert.deepEqual(await everyPage('filtered', 3, RULES), newestFirst(index => index % 10 === 0))
  assert.deepEqual(await everyPage('priority', 3), newestFirst(index => index === 7))
  assert.deepEqual(await mailbox.countFilteredThreads(null, RULES), { total: 4, unread: 4, quietUnread: 0 })
})

test('a conversation without senders stays in the Inbox when rules are on', async () => {
  await tursoQuery("UPDATE mail_threads SET senders = NULL WHERE subject = 'Subject m39'")
  assert.equal((await everyPage('inbox', 100, RULES))[0].subject, 'Subject m39')
  assert.equal((await mailbox.listThreads(OWNERS[0], 'inbox', 1, null, RULES)).rows[0].subject, 'Subject m39')
})

test('flags on several messages refresh every conversation they touch', async () => {
  await mailbox.countFoldersCached(OWNERS[0])
  await mailbox.setInboundFlags(['m1', 'm3', 'm4'], { read: true, trashed: true })
  assert.deepEqual((await everyPage('trash', 100)).map(row => row.subject), ['Subject m4', 'Subject m3', 'Subject m1'])
  assert.equal((await everyPage('inbox', 100)).some(row => row.subject === 'Subject m1' || row.subject === 'Subject m3'), false)
  assert.equal((await mailbox.listThreads(OWNERS[1], 'inbox', 100)).rows.some(row => row.subject === 'Subject m4'), true, 'the other mailbox keeps its copy')
  assert.equal((await mailbox.countFoldersCached(OWNERS[0])).trashed, 3)
  assert.equal((await mailbox.senderStanding(OWNERS[0], 'client.com')).trashed, 3)
})

test('snoozing moves the whole conversation and new mail wakes it', async () => {
  const [{ thread_id: threadId }] = await tursoQuery("SELECT thread_id FROM mail_inbox WHERE id = 'm5'")
  assert.equal(await mailbox.setThreadSnooze(OWNERS[0], String(threadId), '2999-01-01T00:00:00.000Z'), 1)
  assert.equal((await everyPage('inbox', 100)).some(row => row.subject === 'Subject m5'), false)
  await mailbox.appendInbound({
    id: 'm5-reply', owner: OWNERS[0], from: 'person5@client.com', subject: 'Re: Subject m5', to: [OWNERS[0]], cc: [], bcc: [], replyTo: [], html: null, text: 'Back again',
    headers: { 'message-id': '<m5-reply@sender>', 'in-reply-to': '<m5@sender>' }, receivedAt: at(50), read: false, attachments: [],
  } as never)
  assert.equal((await everyPage('inbox', 100))[0].subject, 'Re: Subject m5')
})

test('a conversation held by two mailboxes changes in both when no owner is given, and in one when it is', async () => {
  const [{ thread_id: threadId }] = await tursoQuery("SELECT thread_id FROM mail_inbox WHERE id = 'm8'")
  await tursoQuery("UPDATE mail_inbox SET thread_id = ? WHERE id = 'm8~two'", [threadId])
  await tursoQuery("UPDATE mail_threads SET thread_id = ? WHERE owner = ? AND subject = 'Subject m8'", [threadId, OWNERS[1]])
  const listedBy = async (owner: string) => (await mailbox.listThreads(owner, 'inbox', 100)).rows.some(row => row.subject === 'Subject m8')
  const unreadBefore = await Promise.all(OWNERS.map(async owner => (await mailbox.countFoldersCached(owner)).unread))

  assert.deepEqual(await mailbox.setInboundFlagsForThread(OWNERS[0], String(threadId), { starred: true }), ['m8'])
  assert.deepEqual((await mailbox.setInboundFlagsForThread(null, String(threadId), { read: true })).sort(), ['m8', 'm8~two'])
  const unreadAfter = await Promise.all(OWNERS.map(async owner => (await mailbox.countFoldersCached(owner)).unread))
  assert.deepEqual(unreadAfter, unreadBefore.map(count => count - 1))

  assert.equal(await mailbox.setThreadSnooze(OWNERS[0], String(threadId), '2999-01-01T00:00:00.000Z'), 1)
  assert.deepEqual(await Promise.all(OWNERS.map(listedBy)), [false, true])
  assert.equal(await mailbox.setThreadSnooze(null, String(threadId), '2999-01-01T00:00:00.000Z'), 2)
  assert.deepEqual(await Promise.all(OWNERS.map(listedBy)), [false, false])
  assert.equal(await mailbox.setThreadSnooze(null, String(threadId), null), 2)
  assert.deepEqual(await Promise.all(OWNERS.map(listedBy)), [true, true])
})

test('the drafts list carries the words and not the bodies; one draft carries everything', async () => {
  const full = { subject: 'Offer', to: ['a@client.com'], bodyHtml: '<p>Hello&nbsp;there</p>', markdown: '', htmlSource: '', quoteHtml: '<blockquote>long history</blockquote>', attachments: [{ filename: 'a.pdf' }] }
  await mailbox.upsertStash(OWNERS[0], 'draft', 'd1', full)
  await mailbox.upsertStash(OWNERS[0], 'draft', 'd2', { subject: 'Campaign', to: [], bodyHtml: '', markdown: '', htmlSource: '<h1>Big news</h1>' })
  await mailbox.upsertStash(OWNERS[1], 'draft', 'd3', { subject: 'Not yours' })
  const listed = (await mailbox.listDraftsFor([OWNERS[0].toUpperCase()])).sort((first, second) => first.id.localeCompare(second.id))
  assert.deepEqual(listed.map(entry => [entry.id, entry.preview]), [['d1', 'Hello there'], ['d2', 'Big news']])
  assert.deepEqual(listed[0].data, { subject: 'Offer', to: ['a@client.com'], attachments: [{ filename: 'a.pdf' }] })
  assert.deepEqual((await mailbox.readDraft([OWNERS[0]], 'd1'))?.data, full)
  assert.equal(await mailbox.readDraft([OWNERS[0]], 'd3'), null, "another mailbox's draft stays closed")
})
