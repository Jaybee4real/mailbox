import assert from 'node:assert/strict'
import test from 'node:test'
import { frameSandbox, ownLinkTargets, takeLinkElements } from './mail-frame.ts'

const here = { origin: 'https://mail.example.com', href: 'https://mail.example.com/mail' }
const RESEND = '<a href="https://mail.example.com/mail?resend=1&amp;to=x">Send again</a>'

test('only a resend link into this mailbox may open in the same tab', () => {
  const own = ownLinkTargets(`<p>${RESEND}<a target="_top" href="https://evil.example">x</a></p>`, here)
  assert.equal(own.opensHere, true)
  assert.equal(own.html, '<p><a href="https://mail.example.com/mail?resend=1&amp;to=x" target="_top">Send again</a><a href="https://evil.example">x</a></p>')
  assert.equal(ownLinkTargets('<a href="https://evil.example/mail?resend=1">x</a>', here).opensHere, false)
})

test('a hidden target never gets the right to replace the mailbox page', () => {
  for (const hidden of [
    '<a title=">" target="_top" href="https://evil.example">x</a>',
    '<a title=">" target\n=\n_top href="https://evil.example">x</a>',
    '<svg><a title=">" TARGET=_parent href="https://evil.example">x</a></svg>',
    '<base target="_top">',
  ]) {
    const { html, opensHere } = ownLinkTargets(`${RESEND}${hidden}`, here)
    assert.equal(opensHere, false, hidden)
    assert.ok(!html.includes(' target="_top">Send again'), 'the resend link falls back to a new tab')
  }
})

test('the frame may leave its own page only when a resend link needs it', () => {
  assert.equal(frameSandbox({ sameOrigin: true, opensHere: false }), 'allow-same-origin allow-popups allow-popups-to-escape-sandbox')
  assert.equal(frameSandbox({ sameOrigin: false, opensHere: true }), 'allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation')
  assert.ok(!frameSandbox({ sameOrigin: true, opensHere: true }).includes('allow-scripts'))
})

test('link elements that only contact the sender are removed, stylesheets are kept for last', () => {
  const { html, stylesheets } = takeLinkElements('<link rel="preconnect" href="https://t.example"><link rel=dns-prefetch href="//u1.t.example"><p>Hi</p><link rel="stylesheet" href="https://fonts.example/a.css">')
  assert.equal(html, '<p>Hi</p>')
  assert.deepEqual(stylesheets, ['<link rel="stylesheet" href="https://fonts.example/a.css">'])
})
