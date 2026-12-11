import assert from 'node:assert/strict'
import test from 'node:test'
import { openSummary } from './open-tracking.ts'
import { namesShownIn, peopleTitle, personLabel, personParts, personShort } from './people.ts'

const names = new Map([['ada@example.com', 'Ada Obi']])
const time = (iso: string) => iso.slice(0, 10)

test('a person shows by name when names are preferred and known, by address otherwise', () => {
  assert.equal(personLabel('ada@example.com', names, true), 'Ada Obi')
  assert.equal(personLabel('"Ada O." <ada@example.com>', names, true), 'Ada O.')
  assert.equal(personLabel('Ada Obi <ada@example.com>', names, false), 'ada@example.com')
  assert.equal(personLabel('tom@example.com', names, true), 'tom@example.com')
})

test('one recipient is named, with how often and when they last opened it', () => {
  const summary = openSummary(
    { tracked: true, openCount: 3, openedAt: '2026-12-01T10:00:00Z', lastOpenedAt: '2026-12-04T10:00:00Z' },
    ['ada@example.com'],
    raw => personLabel(raw, names, true),
    time,
  )
  assert.equal(summary?.title, 'Opened by Ada Obi')
  assert.equal(summary?.detail, 'Opened 3 times · last 2026-12-04')
  assert.equal(summary?.note, null)
})

test('several recipients are counted together, never named', () => {
  const summary = openSummary({ tracked: true, openCount: 1, openedAt: '2026-12-01T10:00:00Z', lastOpenedAt: '2026-12-01T10:00:00Z' }, ['a@x.com', 'b@x.com'], raw => raw, time)
  assert.equal(summary?.title, 'Opened')
  assert.equal(summary?.detail, '1 open across 2 people')
  assert.ok(summary?.note)
})

test('a tracked message nobody opened says so; an untracked one shows nothing', () => {
  assert.equal(openSummary({ tracked: true, openCount: 0, openedAt: null }, ['a@x.com'], raw => raw, time)?.title, 'Not opened yet')
  assert.equal(openSummary({ tracked: false, openCount: 0, openedAt: null }, ['a@x.com'], raw => raw, time), null)
})

test('a short label is the first name when names are shown, the address before the @ otherwise', () => {
  assert.equal(personShort('ada@example.com', names, true), 'Ada')
  assert.equal(personShort('ada@example.com', names, false), 'ada')
  assert.equal(personShort('tom@example.com', names, true), 'tom')
})

test('a folder follows the general choice unless it has its own', () => {
  assert.equal(namesShownIn(undefined, 'inbox'), false)
  assert.equal(namesShownIn({ everywhere: true }, 'sent'), true)
  assert.equal(namesShownIn({ everywhere: true, folders: { sent: false } }, 'sent'), false)
  assert.equal(namesShownIn({ everywhere: false, folders: { inbox: true } }, 'inbox'), true)
})

test('a known name comes with its address, an unknown one is the address alone', () => {
  assert.deepEqual(personParts('marketing@seamlesshr.com', new Map([['marketing@seamlesshr.com', 'Sandra']]), true), { name: 'Sandra', address: 'marketing@seamlesshr.com' })
  assert.deepEqual(personParts('tom@example.com', names, true), { name: null, address: 'tom@example.com' })
  assert.deepEqual(personParts('Ada Obi <ada@example.com>', names, false), { name: null, address: 'ada@example.com' })
  assert.deepEqual(personParts('"ada@example.com" <ada@example.com>', names, true), { name: null, address: 'ada@example.com' }, 'a name that is the address is not repeated')
})

test('the hover list names everyone on a conversation with their address', () => {
  assert.equal(peopleTitle(['ada@example.com', 'tom@example.com'], names, true), 'Ada Obi (ada@example.com), tom@example.com')
  assert.equal(peopleTitle(['ada@example.com'], names, false), 'ada@example.com')
})
