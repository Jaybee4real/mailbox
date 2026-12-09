import assert from 'node:assert/strict'
import { adaptiveEmail, designedForLight, designsForDark, nestsAdaptive, pinColorScheme, unwrapAdaptive } from './color-scheme.ts'

const ruleFor = (html: string, element: RegExp) => {
  const name = html.match(element)?.[1]
  assert.ok(name, `no class on ${element}`)
  return html.match(new RegExp(`\\.${name}\\{([^}]*)\\}`))?.[1] ?? ''
}

const composed = adaptiveEmail('<div style="color:#030712;"><p style="color:#030712">Hi</p><a href="https://example.com" style="color:rgb(109, 40, 217)">link</a></div>')
assert.match(composed, /<meta name="color-scheme" content="light dark">/)
assert.match(composed, /@media \(prefers-color-scheme: dark\)/)
assert.ok(composed.includes('style="color:#030712;"'), 'the light rendering keeps its inline colours')
const bodyRule = ruleFor(composed, /<div class="(nc-d\d+)"/)
assert.match(bodyRule, /color:#[ef][0-9a-f]{5}!important/, 'near-black text turns near-white')
assert.equal(composed.match(/<p class="(nc-d\d+)"/)?.[1], composed.match(/<div class="(nc-d\d+)"/)?.[1], 'identical overrides share one class')
assert.ok(!/<a[^>]*><\/a>|<span class=/.test(adaptiveEmail('<div style="color:#030712"><span>plain</span></div>')), 'an uncoloured child inherits and needs no class')
assert.match(ruleFor(composed, /<a class="(nc-d\d+)"/), /color:#[89ab][0-9a-f]{5}!important/, 'the violet link lightens')

const button = adaptiveEmail('<td style="background:#6d28d9"><a style="color:#FFFFFF">Go</a></td>')
assert.ok(!/<a class=/.test(button), 'white on a mid-tone button already reads and is left alone')
assert.ok(!/background-color/.test(button), 'mid-tone fills keep their colour')

const highlight = adaptiveEmail('<p style="color:#030712"><span style="background-color:#fde68a">marked</span></p>')
const highlightRule = ruleFor(highlight, /<span class="(nc-d\d+)"/)
assert.match(highlightRule, /background-color:#[0-5][0-9a-f]{5}!important/, 'a pale highlight darkens')

const merged = adaptiveEmail('<p class="lead" style="color:#000">x</p>')
assert.match(merged, /<p class="lead nc-d\d+"/, 'an existing class is kept alongside ours')

const untouched = '<style>p{color:#000}</style><script>var a = "<p style=\\"color:#000\\">"</script>'
assert.ok(adaptiveEmail(untouched).includes(untouched), 'stylesheet and script text are never rewritten')

const ownDesign = '<style>@media (prefers-color-scheme: dark){.a{color:#fff}}</style><p style="color:#000">x</p>'
assert.equal(adaptiveEmail(ownDesign), ownDesign, 'mail with its own dark design is left as written')
assert.ok(designsForDark(ownDesign))
assert.ok(!designsForDark('<p>x</p>'))

const template = adaptiveEmail('<!doctype html><html><body style="margin:0;background:#050309"><div style="color:#F5F2FA">Title</div></body></html>', 'dark')
assert.match(template, /<html><head><meta name="color-scheme"/, 'a document without a head gains one')
assert.match(template, /@media \(prefers-color-scheme: light\)/)
assert.match(ruleFor(template, /<body class="(nc-l\d+)"/), /background-color:#f[0-9a-f]{5}!important/, 'the dark page turns light')
assert.match(ruleFor(template, /<div class="(nc-l\d+)"/), /color:#[0-2][0-9a-f]{5}!important/, 'pale text turns dark')

assert.equal(adaptiveEmail('<img src="x.png" />'), '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme: dark){}</style></head><body><img src="x.png" /></body></html>')

const queries = '<style>@media (prefers-color-scheme: dark){a{}} @media screen and (prefers-color-scheme:light){b{}}</style><source media="(prefers-color-scheme: dark)">'
assert.equal(pinColorScheme(queries, true), '<style>@media (min-width:0px){a{}} @media screen and (max-width:0px){b{}}</style><source media="(min-width:0px)">')
assert.equal(pinColorScheme(queries, false), '<style>@media (max-width:0px){a{}} @media screen and (min-width:0px){b{}}</style><source media="(max-width:0px)">')

console.log('color-scheme: ok')

const original = adaptiveEmail('<div style="color:#030712"><p style="color:#030712">Earlier</p></div>')
const forwarded = `<div style="color:#030712"><p style="color:#030712">Hello there</p></div><div>---------- Forwarded message ----------</div>${original}`
assert.ok(nestsAdaptive(forwarded), 'an adapted original inside a forward is found')
assert.ok(!nestsAdaptive(original), 'a message adapted once, around the whole of it, is left as it is')
const unwrapped = unwrapAdaptive(forwarded)
assert.ok(!/prefers-color-scheme|<html|<body|nc-d\d/.test(unwrapped), 'our wrapper and classes come back out')
const resent = adaptiveEmail(forwarded)
assert.equal((resent.match(/@media \(prefers-color-scheme: dark\)/g) ?? []).length, 1, 'one scheme block for the whole message')
assert.match(resent, /<p class="nc-d\d+" style="color:#030712">Hello there<\/p>/, 'the new text is adapted too')
assert.ok(!nestsAdaptive(resent))

const gmailForward = adaptiveEmail('<p style="color:#030712">Note</p><html><head><style>.x{margin:0}</style></head><body><div dir="auto">Comment</div></body></html><br><div class="gmail_attr">Forwarded</div>')
assert.match(gmailForward, /^<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme"/, 'the scheme block sits at the top, not inside the carried document')
assert.ok(gmailForward.includes('<style>.x{margin:0}</style></head>'), 'the carried head joins ours')
assert.equal((gmailForward.match(/<html|<body/g) ?? []).length, 2, 'one document wraps the whole message')

assert.equal(designedForLight('<div dir="ltr">Hello<br><blockquote style="border-left:1px solid #ccc">old</blockquote></div>'), false, 'plain mail can be recoloured for dark')
assert.equal(designedForLight('<div style="color:#030712;background:#ffffff">Hi</div>'), false, 'a white surface is no design')
assert.equal(designedForLight('<table bgcolor="#1a73e8"><tr><td>Sale</td></tr></table>'), true, 'a coloured surface keeps its light design')
assert.equal(designedForLight('<td style="background-image:url(https://x/y.png)">x</td>'), true, 'a background picture keeps its light design')
assert.equal(designedForLight('<style>.a{background:#000}</style><p>Hi</p>'), false, 'stylesheet rules are not surfaces')
