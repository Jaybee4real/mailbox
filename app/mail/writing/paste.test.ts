import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanPastedHtml, nextTabStop, parseStylesheet } from './paste.ts'

test('Word styling is stripped and meaning is kept', () => {
  const word = '<!--[if gte mso 9]><xml><o:x/></xml><![endif]--><p class="MsoNormal" style="margin:0;font-family:Calibri;mso-bidi-font-weight:bold"><b>Premium</b> due<o:p></o:p></p>'
  assert.equal(cleanPastedHtml(word), '<p><b>Premium</b> due</p>')
})

test('Excel tables survive with their structure', () => {
  const excel = '<style>td{mso-number-format:General}</style><table class="x"><tr><td class="xl65" style="font-family:Calibri">Vehicle</td><td style="text-align:right;font-size:11pt">N150,000</td></tr></table>'
  assert.equal(cleanPastedHtml(excel), '<table><tr><td>Vehicle</td><td style="text-align:right">N150,000</td></tr></table>')
})

test('meaningful inline colour survives, bare font wrappers do not', () => {
  assert.equal(cleanPastedHtml('<font face="Arial">plain</font> <span style="color:red;font-family:Arial">red</span>'), 'plain <span style="color:red">red</span>')
})

test('a stylesheet is read into rules a class can be matched by', () => {
  const rules = parseStylesheet("p.p1 {margin: 0px; font: 10px 'Times New Roman'}\n span.s1 {text-decoration: underline}\n @media print { p {color: red} }\n div > p {color: blue}")
  assert.deepEqual(rules.slice(0, 2), [
    { selector: 'p.p1', declarations: "margin: 0px; font: 10px 'Times New Roman'" },
    { selector: 'span.s1', declarations: 'text-decoration: underline' },
  ])
  assert.ok(!rules.some(rule => rule.selector.includes('>')))
})

test('a tab moves to the next stop, a whole stop on when already on one', () => {
  assert.equal(nextTabStop(10, 36), 36)
  assert.equal(nextTabStop(36, 36), 72)
  assert.equal(nextTabStop(71.9, 36), 72)
})

test('Quick Look repeats a class to raise its weight, and the rule still applies', () => {
  const [rule] = parseStylesheet('.s9.s9.s9 {margin-left:36; text-indent:-18;}')
  assert.equal(rule.selector, '.s9.s9.s9')
  assert.equal(rule.declarations.replace(/\s/g, ''), 'margin-left:36;text-indent:-18')
})
