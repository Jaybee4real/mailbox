import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEchoTracker } from './editor-echo'

test('older text coming back late is never written over newer letters', () => {
  const echoes = createEchoTracker()
  for (const html of ['<p>a</p>', '<p>ab</p>', '<p>abc</p>']) echoes.sent(html)
  assert.equal(echoes.isEcho('<p>ab</p>'), true)
  assert.equal(echoes.isEcho('<p>abc</p>'), true)
})

test('text put in from outside still replaces what is in the editor', () => {
  const echoes = createEchoTracker()
  for (const html of ['<p>a</p>', '<p>ab</p>']) echoes.sent(html)
  assert.equal(echoes.isEcho('<p>ab</p>'), true)
  assert.equal(echoes.isEcho('<p>a</p>'), false)
  assert.equal(echoes.isEcho(''), false)
})
