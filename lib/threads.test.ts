import assert from 'node:assert/strict'
import { applyThreadFlagDeltas, applyThreadMove, earlierConversation, freshJoins, referencedIds, sesLocalPart, sesMessageId } from './threads.ts'

type Counts = {
  threadId: string
  unreadCount: number
  starredCount: number
  inboxCount: number
  archivedCount: number
  trashedCount: number
}

type Message = {
  id: string
  threadId: string | null
  read: boolean
  starred: boolean
  archived: boolean
  trashed: boolean
}

function thread(over: Partial<Counts> = {}): Counts {
  return {
    threadId: 't1',
    unreadCount: 6,
    starredCount: 0,
    inboxCount: 9,
    archivedCount: 0,
    trashedCount: 0,
    ...over,
  }
}

function message(id: string, over: Partial<Message> = {}): Message {
  return {
    id,
    threadId: 't1',
    read: false,
    starred: false,
    archived: false,
    trashed: false,
    ...over,
  }
}

// Opening a conversation marks its unread members read: the row must stop being bold now,
// not on the next poll ninety seconds later.
const opened = applyThreadFlagDeltas(
  [thread()],
  [message('a'), message('b'), message('c', { read: true })],
  ['a', 'b', 'c'],
  { read: true },
)
assert.equal(opened[0].unreadCount, 4, 'only the two that were actually unread come off the count')

// Only the loaded members move the figure, and the ones not loaded are not invented: a
// recount would have reported this nine-message conversation as holding one.
const partial = applyThreadFlagDeltas([thread()], [message('a')], ['a'], { read: true })
assert.equal(partial[0].unreadCount, 5)
assert.equal(partial[0].inboxCount, 9, 'a bucket the change does not touch is left alone')

// Archiving takes the conversation out of the inbox list and into the archive one.
const archived = applyThreadFlagDeltas([thread({ inboxCount: 1 })], [message('a')], ['a'], { archived: true })
assert.equal(archived[0].inboxCount, 0)
assert.equal(archived[0].archivedCount, 1)

// Trashing pulls the message out of unread and starred too, because the server's summary
// counts both only outside the bin.
const trashed = applyThreadFlagDeltas(
  [thread({ unreadCount: 1, starredCount: 1, inboxCount: 1 })],
  [message('a', { starred: true })],
  ['a'],
  { trashed: true },
)
assert.deepEqual(
  {
    unread: trashed[0].unreadCount,
    starred: trashed[0].starredCount,
    inbox: trashed[0].inboxCount,
    binned: trashed[0].trashedCount,
  },
  { unread: 0, starred: 0, inbox: 0, binned: 1 },
)

// A count can never be talked below zero by a message the summary did not know about.
const floored = applyThreadFlagDeltas([thread({ unreadCount: 0 })], [message('a')], ['a'], { read: true })
assert.equal(floored[0].unreadCount, 0)

// Another conversation's message, an unthreaded one, and an id outside the change all
// leave the row exactly as it was.
const rows = [thread()]
assert.equal(applyThreadFlagDeltas(rows, [message('a', { threadId: 't2' })], ['a'], { read: true })[0], rows[0])
assert.equal(applyThreadFlagDeltas(rows, [message('a', { threadId: null })], ['a'], { read: true })[0], rows[0])
assert.equal(applyThreadFlagDeltas(rows, [message('b')], ['a'], { read: true })[0], rows[0])

assert.deepEqual(
  referencedIds(JSON.stringify({ 'message-id': '<own@x>', 'in-reply-to': '<a@mail.gmail.com>', references: '<root@x> <a@mail.gmail.com>\n bare@y.example' })),
  ['a@mail.gmail.com', 'root@x', 'bare@y.example'],
)
assert.deepEqual(referencedIds('not json'), [])
assert.deepEqual(referencedIds(JSON.stringify({ 'message-id': '<own@x>' })), [])
assert.equal(sesLocalPart('<011001a1a1f248e4-04905abd-000000@eu-north-1.amazonses.com>'), '011001a1a1f248e4-04905abd-000000')

const conversation = { ...thread({ unreadCount: 2, starredCount: 1, inboxCount: 3, archivedCount: 1, trashedCount: 1 }), count: 5 }
const movedToTrash = applyThreadMove(conversation, { trashed: true })
assert.deepEqual([movedToTrash.trashedCount, movedToTrash.inboxCount, movedToTrash.archivedCount], [5, 0, 0], 'a trashed conversation leaves every other folder')
const restored = applyThreadMove(movedToTrash, { trashed: false })
assert.deepEqual([restored.trashedCount, restored.inboxCount], [0, 5], 'a restored conversation is back in the inbox')
const movedToArchive = applyThreadMove(conversation, { archived: true })
assert.deepEqual([movedToArchive.inboxCount, movedToArchive.archivedCount, movedToArchive.trashedCount], [0, 4, 1], 'archiving keeps trashed messages in the trash')
assert.equal(movedToArchive.starredCount, 1, 'and keeps the star')
assert.equal(applyThreadMove(conversation, {}), conversation)

console.log('threads: ok')

assert.equal(sesMessageId('011001a24fee0ed1-abc-000000', 'eu-north-1'), '<011001a24fee0ed1-abc-000000@eu-north-1.amazonses.com>', 'our sends are named by the Message-ID SES gave them')
assert.equal(sesMessageId('0100abc', 'us-east-1'), '<0100abc@email.amazonses.com>')
assert.equal(sesLocalPart(sesMessageId('011001a24fee0ed1-abc-000000')), '011001a24fee0ed1-abc-000000')

const renewal = (id: string, at: string, over: Partial<{ sender: string; subject: string; fresh: boolean }> = {}) =>
  ({ id, at, sender: 'Info <info@metroperil.com>', subject: '2027 Renewal of Fire', fresh: true, ...over })
const sends = [
  renewal('custodian', '2026-12-08T14:19:00Z'),
  renewal('sti', '2026-12-08T14:30:00Z'),
  renewal('regency', '2026-12-08T14:40:00Z', { sender: 'INFO@metroperil.com' }),
  renewal('toyota', '2026-12-08T14:45:00Z'),
  renewal('other-sender', '2026-12-08T14:50:00Z', { sender: 'claims@metroperil.com' }),
  renewal('other-subject', '2026-12-08T14:55:00Z', { subject: 'Motor renewal' }),
  renewal('a-reply', '2026-12-09T09:00:00Z', { fresh: false }),
  renewal('next-month', '2027-01-20T09:00:00Z'),
]
const joins = freshJoins(sends)
assert.equal(joins.get('sti'), 'custodian', 'a fresh send joins the same subject from the same sender')
assert.equal(joins.get('regency'), 'sti', 'the sender address is compared without its name or case')
assert.equal(joins.get('toyota'), 'regency')
assert.equal(joins.has('custodian'), false)
assert.equal(joins.has('other-sender'), false, 'another sender never joins')
assert.equal(joins.has('other-subject'), false, 'another subject never joins')
assert.equal(joins.has('a-reply'), false, 'a message with reply headers follows its headers instead')
assert.equal(joins.has('next-month'), false, 'more than 7 days later starts a new conversation')
assert.equal(freshJoins([renewal('one', '2026-12-01T00:00:00Z'), renewal('two', '2026-12-08T00:00:00Z')]).get('two'), 'one', 'exactly 7 days still joins')
assert.equal(earlierConversation(sends[7], sends)?.id, 'a-reply', 'past 7 days the latest earlier match is offered instead')
assert.equal(earlierConversation(sends[1], sends), null, 'nothing is offered while the rule already joins')
assert.equal(earlierConversation({ ...sends[7], fresh: false }, sends), null, 'a reply is never offered a subject match')
