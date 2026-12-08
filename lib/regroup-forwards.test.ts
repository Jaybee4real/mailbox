import assert from 'node:assert/strict'
import test from 'node:test'
import { carriesOriginal, isForwardSubject } from './regroup-forwards.ts'

test('a forward subject is recognised in the usual spellings', () => {
  for (const subject of ['Fwd: Quote', 'FW: Quote', 'fw:Quote', 'TR: Devis']) assert.ok(isForwardSubject(subject), subject)
  for (const subject of ['Re: Quote', 'Quote for forwarding', 'Forward planning']) assert.ok(!isForwardSubject(subject), subject)
})

test('a forward joins only the message whose words it carries', () => {
  const original = '<p>Please find the marine cargo quote for the Lagos shipment attached, valid until Friday.</p>'
  const forward = `<p>See below.</p><div>---------- Forwarded message ---------<br>From: Ops<br>Subject: Quote</div>${original}`
  assert.ok(carriesOriginal(forward, original))
  assert.ok(!carriesOriginal('<p>See below.</p><p>A different message about the same quote.</p>', original))
  assert.ok(!carriesOriginal(forward, '<p>Thanks</p>'))
})
