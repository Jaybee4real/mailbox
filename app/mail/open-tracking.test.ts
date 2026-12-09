import assert from 'node:assert/strict'
import test from 'node:test'
import { openSummary, personLabel } from './open-tracking.ts'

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
