import assert from 'node:assert/strict'
import test from 'node:test'
import { carriesOriginal, isForwardSubject, isReplySubject } from './regroup-sent.ts'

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

test('a reply subject is recognised, and a forward is not taken for one', () => {
  for (const subject of ['Re: Quote', 'RE: Quote', 're:Quote']) assert.ok(isReplySubject(subject), subject)
  for (const subject of ['Fwd: Re: Quote', 'Quote', 'Regarding the quote']) assert.ok(!isReplySubject(subject), subject)
})

test('a reply joins the message it quotes', () => {
  const original = '<p>Could you confirm the excess on the fleet policy before Friday? The board meets on Monday.</p>'
  const reply = `<p>The excess is 10% of each claim.</p><p>On Mon, 2 Nov 2026, Tunde wrote:</p><blockquote>${original}</blockquote>`
  assert.ok(carriesOriginal(reply, original))
  assert.ok(!carriesOriginal('<p>The excess is 10% of each claim.</p>', original))
})
