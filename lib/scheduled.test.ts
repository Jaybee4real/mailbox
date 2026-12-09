import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sendPreview } from './scheduled'

test('a waiting send previews only the new text, not the quote it carries', () => {
  assert.equal(sendPreview({ text: 'Sounds good, see you then.\n\nOn Tue, Dec 8, 2026 at 10:46 PM, Faith <f@x.com> wrote:\n> hi' }), 'Sounds good, see you then.')
  assert.equal(sendPreview({ html: '<p>Have a look</p><div>---------- Forwarded message ----------<br>From: a@b.c</div>' }), 'Have a look')
  assert.equal(sendPreview(undefined), '')
})
