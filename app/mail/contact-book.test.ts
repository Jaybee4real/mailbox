import assert from 'node:assert/strict'
import test from 'node:test'
import { matchContacts, mergeContacts } from './contact-book.ts'

const book = [
  { email: 'info@metroperilinsbrokers.com', name: 'Metro Peril' },
  { email: 'rokoeman@metroperilinsbrokers.com', name: 'R. Okoeman' },
  { email: 'tom@example.com', name: 'Tom Petrol' },
  { email: 'okorojijaybee1@gmail.com', name: null },
]

test('a typed fragment matches address or name, word starts first, in book order', () => {
  assert.deepEqual(matchContacts(book, 'ok', 8).map(contact => contact.email), ['rokoeman@metroperilinsbrokers.com', 'okorojijaybee1@gmail.com', 'info@metroperilinsbrokers.com'])
  assert.deepEqual(matchContacts(book, 'pet', 8).map(contact => contact.email), ['tom@example.com'])
  assert.deepEqual(matchContacts(book, 'METRO', 1).map(contact => contact.email), ['info@metroperilinsbrokers.com'])
  assert.deepEqual(matchContacts(book, '  ', 8), [])
})

test('server results add only addresses not already suggested', () => {
  const merged = mergeContacts([book[0]], [{ email: 'INFO@metroperilinsbrokers.com', name: null }, book[2]], 8)
  assert.deepEqual(merged.map(contact => contact.email), ['info@metroperilinsbrokers.com', 'tom@example.com'])
})
