import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_SWITCHES, backAtText, contactRows, readSwitches } from './notice.ts'
import pictures from './notice-pictures.json' with { type: 'json' }

const HOST = 'mail.example.com'
const maintenance = (fields: Record<string, unknown>) => readSwitches({ v: 1, maintenance: { on: true, ...fields } }, HOST)?.maintenance

test('an unknown answer is no answer, and only an explicit true closes the mailbox', () => {
  for (const value of [null, 'on', [], {}, { v: 2, maintenance: { on: true } }]) assert.equal(readSwitches(value, HOST), null)
  for (const on of [false, 'true', 1, undefined]) assert.equal(readSwitches({ v: 1, maintenance: { on } }, HOST)?.maintenance, null)
  assert.deepEqual(readSwitches({ v: 1 }, HOST), DEFAULT_SWITCHES)
})

test('maintenance covers every mailbox, or only the ones named', () => {
  assert.ok(maintenance({ mailboxes: null }))
  assert.ok(maintenance({ mailboxes: ['mail.other.com', ' Mail.Example.com '] }))
  assert.equal(maintenance({ mailboxes: ['mail.other.com'] }), null)
  assert.equal(maintenance({ mailboxes: [] }), null)
})

test('empty words fall back to ours, and long ones are cut', () => {
  assert.match(maintenance({ title: '  ', message: 5 })?.title ?? '', /right back/)
  const long = maintenance({ title: 'a'.repeat(500), message: `first\r\nsecond${'b'.repeat(900)}` })
  assert.equal(long?.title.length, 80)
  assert.equal(long?.message.length, 600)
  assert.ok(long?.message.startsWith('first\nsecond'))
})

test('a button or a picture with an unsafe address is left out', () => {
  const button = (url: unknown) => maintenance({ button: { label: 'Go', url } })?.button?.url ?? null
  assert.equal(button('https://status.example.com/now'), 'https://status.example.com/now')
  assert.equal(button('mailto:help@example.com'), 'mailto:help@example.com')
  assert.equal(button('tel:+234 803 000 0000'), 'tel:+234 803 000 0000')
  for (const url of ['http://example.com', 'javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', '//example.com', 'https://user:pass@example.com', 'mailto:', 7])
    assert.equal(button(url), null, String(url))
  assert.equal(maintenance({ image: { url: 'http://example.com/a.png' } })?.image, null)
  assert.deepEqual(maintenance({ image: { url: 'https://example.com/a.png', alt: 'A kite' } })?.image, { url: 'https://example.com/a.png', alt: 'A kite' })
})

test('an empty contact hides its row', () => {
  assert.deepEqual(contactRows({ phone: '', whatsapp: '', email: '' }), [])
  assert.deepEqual(contactRows(DEFAULT_SWITCHES.support).map(row => row.kind), ['email'])
  assert.equal(contactRows({ phone: '', whatsapp: '+234 (0)803-1', email: '' })[0].url, 'https://wa.me/23408031')
})

test('a return time that has passed is not shown', () => {
  const now = new Date('2026-12-29T10:00:00')
  assert.equal(backAtText(null, now), null)
  assert.equal(backAtText('2026-12-29T09:59:00', now), null)
  assert.doesNotMatch(backAtText('2026-12-29T11:00:00', now) ?? '', / on /)
  assert.match(backAtText('2026-12-31T11:00:00', now) ?? '', / on .*31/)
})

test('the built-in pictures hold no scripts, links or gradients', () => {
  assert.deepEqual(Object.keys(pictures), ['resting', 'sorting', 'closed'])
  for (const svg of Object.values(pictures)) assert.doesNotMatch(svg.replace('http://www.w3.org/2000/svg', ''), /script|href|http|gradient|\son\w+=/i)
})
