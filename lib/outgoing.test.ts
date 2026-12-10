import assert from 'node:assert/strict'
import test from 'node:test'

process.env.DATABASE_URL = 'file::memory:'
process.env.MAIL_SEATS = '[]'

const key = (hex: string, name = 'report.pdf') => `outgoing/${hex.padEnd(18, '0')}/${name}`

test('only unused outgoing files are deleted, and nothing outside outgoing/ is ever touched', async () => {
  const { releaseOutgoing } = await import('./outgoing.ts')
  const free = key('a1')
  const held = key('b2')
  const deleted: string[] = []
  const released = await releaseOutgoing([free, free, held, 'attachments/inbound-1/0-report.pdf', 'outgoing/../secrets', 42], {
    inUse: async keys => new Set(keys.filter(entry => entry === held)),
    remove: async entry => {
      deleted.push(entry)
      return true
    },
  })
  assert.deepEqual(released, [free])
  assert.deepEqual(deleted, [free], 'each key is deleted once, the held one is kept')
  assert.deepEqual(await releaseOutgoing('not a list', { inUse: async () => new Set(), remove: async () => true }), [])
})

test('a draft names its files wherever they sit in the saved data', async () => {
  const { outgoingKeysIn } = await import('./outgoing.ts')
  const draft = {
    subject: 'Claim 42',
    attachments: [{ filename: 'report.pdf', key: key('c3') }],
    inlineParts: [{ filename: 'logo.png', key: key('d4', 'logo.png'), contentId: 'logo' }],
    bodyHtml: '<p>mentions outgoing/ in passing</p>',
  }
  assert.deepEqual(outgoingKeysIn(draft).sort(), [key('c3'), key('d4', 'logo.png')].sort())
  assert.deepEqual(outgoingKeysIn(null), [])
})

test('a file still on a draft, a scheduled send or a sent message counts as in use', async () => {
  const mailbox = await import('./mailbox.ts')
  const { scheduleSend } = await import('./scheduled.ts')
  const onDraft = key('e5')
  const onSchedule = key('f6')
  const onSent = key('a7')
  const orphan = key('b8')

  await mailbox.upsertStash('team@example.com', 'draft', 'draft-1', { attachments: [{ filename: 'report.pdf', key: onDraft }] })
  await scheduleSend('team@example.com', new Date(Date.now() + 60_000).toISOString(), { attachments: [{ filename: 'report.pdf', key: onSchedule }] } as never)
  await mailbox.recordSentMessage({
    id: 'sent-1',
    from: 'team@example.com',
    to: ['client@example.org'],
    cc: [],
    bcc: [],
    replyTo: [],
    subject: 'Claim 42',
    html: null,
    text: 'Attached.',
    createdAt: new Date().toISOString(),
    attachments: [{ filename: 'report.pdf', key: onSent }],
  } as Parameters<typeof mailbox.recordSentMessage>[0])

  const held = await mailbox.outgoingKeysInUse([onDraft, onSchedule, onSent, orphan])
  assert.deepEqual([...held].sort(), [onDraft, onSchedule, onSent].sort())

  assert.deepEqual(await mailbox.readDraftData(['TEAM@example.com'], 'draft-1'), [{ attachments: [{ filename: 'report.pdf', key: onDraft }] }])
  assert.deepEqual(await mailbox.readDraftData(['other@example.com'], 'draft-1'), [], 'another mailbox cannot read the draft')
})
