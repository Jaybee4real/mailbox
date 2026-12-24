import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pressedLetter, resolveShortcut, type ShortcutContext, type ShortcutKey } from './shortcuts'

const press = (key: string, extra: Partial<ShortcutKey> = {}): ShortcutKey => ({ key, shift: false, mod: false, alt: false, ...extra })
const folder: ShortcutContext = { enabled: true, typing: false, inCompose: false, chord: null }

test('letter shortcuts act only when switched on and focus is not in a field', () => {
  assert.deepEqual(resolveShortcut(press('e'), folder), { action: 'archive' })
  assert.equal(resolveShortcut(press('e'), { ...folder, enabled: false }), null)
  assert.equal(resolveShortcut(press('e'), { ...folder, typing: true }), null)
  assert.equal(resolveShortcut(press('e'), { ...folder, inCompose: true }), null)
})

test('u goes back to the list; Shift+U and Shift+I set read state, as in Gmail', () => {
  assert.deepEqual(resolveShortcut(press('u'), folder), { action: 'backToList' })
  assert.deepEqual(resolveShortcut(press('U', { shift: true }), folder), { action: 'markUnread' })
  assert.deepEqual(resolveShortcut(press('I', { shift: true }), folder), { action: 'markRead' })
  assert.equal(resolveShortcut(press('E', { shift: true }), folder), null)
})

test('shifted symbols keep their meaning', () => {
  assert.deepEqual(resolveShortcut(press('#', { shift: true }), folder), { action: 'delete' })
  assert.deepEqual(resolveShortcut(press('!', { shift: true }), folder), { action: 'spam' })
  assert.deepEqual(resolveShortcut(press('?', { shift: true }), folder), { action: 'help' })
  assert.deepEqual(resolveShortcut(press('*', { shift: true }), folder), { chord: '*' })
})

test('g and * start two-key shortcuts', () => {
  assert.deepEqual(resolveShortcut(press('g'), folder), { chord: 'g' })
  assert.deepEqual(resolveShortcut(press('i'), { ...folder, chord: 'g' }), { action: 'goInbox' })
  assert.deepEqual(resolveShortcut(press('t'), { ...folder, chord: 'g' }), { action: 'goSent' })
  assert.deepEqual(resolveShortcut(press('u'), { ...folder, chord: '*' }), { action: 'selectUnread' })
  assert.equal(resolveShortcut(press('q'), { ...folder, chord: 'g' }), null)
})

test('browser keys with a modifier stay the browser’s, except undo and select all', () => {
  assert.equal(resolveShortcut(press('c', { mod: true }), folder), null)
  assert.deepEqual(resolveShortcut(press('z', { mod: true }), folder), { action: 'undo' })
  assert.deepEqual(resolveShortcut(press('a', { mod: true }), { ...folder, enabled: false }), { action: 'selectAll' })
  assert.equal(resolveShortcut(press('a', { mod: true }), { ...folder, typing: true }), null)
  assert.equal(resolveShortcut(press('z', { mod: true }), { ...folder, inCompose: true }), null)
})

test('compose keys need the panel focused and shortcuts on', () => {
  const compose = { ...folder, inCompose: true, typing: true }
  assert.deepEqual(resolveShortcut(press('C', { mod: true, shift: true }), compose), { action: 'addCc' })
  assert.deepEqual(resolveShortcut(press('d', { mod: true, shift: true }), compose), { action: 'discard' })
  assert.equal(resolveShortcut(press('c', { mod: true, shift: true }), { ...compose, enabled: false }), null)
  assert.equal(resolveShortcut(press('c', { mod: true, shift: true }), folder), null)
})

test('arrows move through the list even with shortcuts off', () => {
  assert.deepEqual(resolveShortcut(press('ArrowDown'), { ...folder, enabled: false }), { action: 'next' })
  assert.equal(resolveShortcut(press('ArrowDown'), { ...folder, typing: true }), null)
})

test('a keydown from browser autofill has no key and does nothing', () => {
  const autofill = { ...press(''), key: undefined } as unknown as ShortcutKey
  assert.equal(resolveShortcut(autofill, folder), null)
  assert.equal(pressedLetter({}), '')
  assert.equal(pressedLetter({ key: 'F' }), 'f')
})
