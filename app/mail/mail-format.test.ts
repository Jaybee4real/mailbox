import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quoteDate, quoteSender, readerDate, senderLabel, senderName } from './mail-format'

test('sender name comes from the display part of the From header', () => {
  assert.equal(senderName('faith okoroji <okorojifaith@gmail.com>'), 'faith okoroji')
  assert.equal(senderName('"Okoroji, Faith" <f@x.com>'), 'Okoroji, Faith')
  assert.equal(senderName('f@x.com'), '')
  assert.equal(senderLabel('f@x.com'), 'f@x.com')
})

test('quoted sender reads as Name <address>, or the bare address', () => {
  assert.equal(quoteSender('faith okoroji <okorojifaith@gmail.com>'), 'faith okoroji <okorojifaith@gmail.com>')
  assert.equal(quoteSender(' f@x.com '), 'f@x.com')
})

test('quote date follows Gmail: weekday, month, day, year at time', () => {
  const local = new Date(2026, 11, 8, 22, 46)
  assert.equal(quoteDate(local.toISOString()), 'Tue, Dec 8, 2026 at 10:46 PM'.replace(' ', quoteDate(local.toISOString()).includes(' ') ? ' ' : ' '))
  assert.equal(quoteDate('nonsense'), '')
})

test('reader date adds how long ago within a week, and the year only when it differs', () => {
  const sent = new Date(2026, 11, 8, 10, 0)
  const twoHours = readerDate(sent.toISOString(), sent.getTime() + 2 * 3_600_000)
  assert.match(twoHours, /Tue, Dec 8.*\(2 hours ago\)$/)
  const later = readerDate(sent.toISOString(), new Date(2027, 2, 1).getTime())
  assert.match(later, /2026/)
  assert.doesNotMatch(later, /ago/)
  assert.match(readerDate(sent.toISOString(), sent.getTime() + 5000), /\(just now\)$/)
})
