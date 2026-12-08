import assert from 'node:assert/strict'
import { absoluteUrls, inlineEmailStyles, keepBlankLines, keepSpaces, numberNestedLists, htmlToPlainText, safeHref, dropUnreachableImages, outlookSafeImages, healGooglePrivateImages, outgoingBody, OWN_PIXEL } from './email-html.ts'

// A paragraph with no styling of its own gets the base inline style.
assert.match(inlineEmailStyles('<p>Hello</p>'), /<p style="font-family:Arial[^"]*">Hello<\/p>/)

// The author's own colour survives, and sits after the base so it wins.
const coloured = inlineEmailStyles('<p style="color:#ff0000">Red</p>')
assert.ok(coloured.includes('color:#ff0000'), 'author colour kept')
assert.ok(coloured.indexOf('font-family') < coloured.indexOf('color:#ff0000'), 'author style wins')

// Tags we do not style are left exactly as they were.
assert.equal(inlineEmailStyles('<strong>bold</strong>'), '<strong>bold</strong>')

// Lists, links and tables all pick up styles.
assert.match(inlineEmailStyles('<a href="https://x.test">x</a>'), /style="color:/)
assert.match(inlineEmailStyles('<td>c</td>'), /border:1px solid/)

// Plain text falls out readable, with list bullets preserved.
assert.equal(htmlToPlainText('<p>One</p><ul><li>A</li><li>B</li></ul>'), 'One\n\n  • A\n  • B')
assert.equal(htmlToPlainText('<p>a &amp; b</p>'), 'a & b')

// A bare domain becomes https, an address becomes mailto.
assert.equal(safeHref('example.com'), 'https://example.com')
assert.equal(safeHref('  claims@example.com '), 'mailto:claims@example.com')

// Addresses that already carry an allowed scheme are left alone.
assert.equal(safeHref('https://x.test/a'), 'https://x.test/a')
assert.equal(safeHref('tel:+2348000000000'), 'tel:+2348000000000')

// Script-bearing schemes are refused outright, in any casing or padding.
assert.equal(safeHref('javascript:alert(1)'), null)
assert.equal(safeHref('  JavaScript:alert(1)'), null)
assert.equal(safeHref('data:text/html;base64,PHN2Zz4='), null)
assert.equal(safeHref('file:///etc/passwd'), null)
assert.equal(safeHref('   '), null)

// A path-bearing value with an @ in it is a URL, not an email address.
assert.equal(safeHref('x.test/u@v'), 'https://x.test/u@v')

console.log('email-html: all assertions passed')

// A signature pasted from Outlook carries a file:// image nobody else can load.
assert.equal(
  dropUnreachableImages('<p></p><img src="file:///C:/Users/x/logo.png"><p>Name</p><img src="https://a.b/l.png" alt="">'),
  '<p></p><p>Name</p><img src="https://a.b/l.png" alt="">',
)
assert.equal(dropUnreachableImages('<img src="cid:abc">x<img src="/api/mail/signature-logo?key=signatures/a.png">'), 'x<img src="/api/mail/signature-logo?key=signatures/a.png">')

// A profile's default font reaches every paragraph, but headings keep their own size.
const based = inlineEmailStyles('<p>Hi</p><h1>Title</h1>', { family: 'Poppins', size: '17px' })
assert.match(based, /<p style="font-family:'Poppins',Arial,Helvetica,sans-serif;font-size:17px;/)
assert.match(based, /<h1 style="font-family:'Poppins',Arial,Helvetica,sans-serif;font-size:24px;/)

// A plain left-aligned image is not worth a table, so it is left exactly as it was.
const plainImage = '<img src="https://x.test/m.png" style="display:block;width:200px;height:auto;border:0;">'
assert.equal(outlookSafeImages(plainImage), plainImage)

// A framed one becomes a one-cell table, because Word ignores borders on an image.
const framed = outlookSafeImages('<img src="https://x.test/m.png" style="display:block;width:140px;border:1px solid #a90317;padding:8px;border-radius:8px;">')
assert.match(framed, /<table[^>]*>/, 'framed image is wrapped in a table')
assert.ok(!framed.includes('align="left"'), 'and never floated, which would wrap the signature around it')
assert.match(framed, /<td style="[^"]*border:1px solid #a90317/, 'the border moves to the cell')
assert.match(framed, /<td style="[^"]*padding:8px/, 'so does the padding')
assert.match(framed, /<img[^>]+style="display:block;width:140px;height:auto;border:0"/, 'the image itself is left plain')

// Centring needs the table too, and the alignment marker never reaches the recipient.
const centred = outlookSafeImages('<img src="https://x.test/m.png" data-align="center" style="display:block;width:90px;border:0;">')
assert.match(centred, /<table[^>]+align="center"/, 'centred image is wrapped')
assert.ok(!centred.includes('data-align'), 'the editor marker is stripped')

// A linked logo keeps its link, inside the cell rather than around the table.
const linked = outlookSafeImages('<a href="https://x.test"><img src="https://x.test/m.png" style="display:block;width:100px;border:1px solid #000;"></a>')
assert.match(linked, /<td[^>]*><a href="https:\/\/x\.test"><img/, 'the anchor sits inside the cell')

// A Gmail-hosted signature logo cannot load outside that mailbox: drop it, or put ours back.
assert.equal(
  healGooglePrivateImages('<p>Hi</p><img src="https://ci3.googleusercontent.com/mail-sig/ABC"><p>Regards</p>'),
  '<p>Hi</p><p>Regards</p>',
)
assert.equal(
  healGooglePrivateImages('<img src="https://ci3.googleusercontent.com/mail-sig/ABC" alt="logo">', 'https://mail.example.com/brand/mark.png'),
  '<img src="https://mail.example.com/brand/mark.png" alt="logo">',
)
// Entity-encoded query strings still match, and everything else is left alone.
assert.equal(healGooglePrivateImages('<img src="https://mail.google.com/mail/u/0?ui=2&amp;ik=x">'), '')
assert.equal(
  healGooglePrivateImages('<img src="cid:abc"><img src="https://lh3.googleusercontent.com/real.png">'),
  '<img src="cid:abc"><img src="https://lh3.googleusercontent.com/real.png">',
)

assert.equal(
  absoluteUrls('<img src="/api/mail/signature-logo?key=signatures%2Fa.png">', 'https://mail.example.com'),
  '<img src="https://mail.example.com/api/mail/signature-logo?key=signatures%2Fa.png">',
)
assert.equal(
  absoluteUrls('<img src="/brand/mark-email.png">', 'https://mail.example.com/'),
  '<img src="https://mail.example.com/brand/mark-email.png">',
)
// A forwarded sender's own relative links stay theirs: our hostname must not end up behind them.
assert.equal(
  absoluteUrls('<a href="/unsubscribe">stop</a><img src="/img/header.png">', 'https://mail.example.com'),
  '<a href="/unsubscribe">stop</a><img src="/img/header.png">',
)
assert.equal(
  absoluteUrls('<img src="https://cdn.example.com/a.png"><img src="//cdn/b.png">', 'https://mail.example.com'),
  '<img src="https://cdn.example.com/a.png"><img src="//cdn/b.png">',
)
assert.equal(absoluteUrls('<a href="mailto:a@b.com">a</a>', 'https://mail.example.com'), '<a href="mailto:a@b.com">a</a>')
// Idempotent: already-absolute addresses survive a second pass unchanged.
const once = absoluteUrls('<img src="/api/mail/pixel/x">', 'https://mail.example.com')
assert.equal(absoluteUrls(once, 'https://mail.example.com'), once)

const resent = '<p>Hi</p><img src="https://mail.example.com/api/mail/pixel/old" alt="" />'
const tracked = outgoingBody(resent, 'https://mail.example.com', 'fresh')
assert.equal(tracked.match(OWN_PIXEL)?.length, 1, 'a tracked send carries exactly one pixel')
assert.ok(tracked.includes('/api/mail/pixel/fresh'), 'and it is the pixel for this send')
assert.equal(outgoingBody(resent, 'https://mail.example.com', null).match(OWN_PIXEL), null, 'an untracked send carries no pixel, not even one it was handed')
assert.equal(outgoingBody('<p>Hi</p>', 'https://mail.example.com', null), '<p>Hi</p>', 'an untracked send is otherwise unchanged')

assert.equal(keepBlankLines('<p>One</p><p></p><p>Two</p>'), '<p>One</p><p><br></p><p>Two</p>')
assert.equal(keepBlankLines('<p style="margin:0"> &nbsp; </p>'), '<p style="margin:0"><br></p>')
assert.equal(keepBlankLines('<p>Kept</p>'), '<p>Kept</p>')
assert.equal(
  numberNestedLists('<ol><li>a<ol><li>b<ol><li>c<ol><li>d</li></ol></li></ol></li></ol></li></ol><ol><li>e</li></ol>'),
  '<ol><li>a<ol type="a"><li>b<ol type="i"><li>c<ol><li>d</li></ol></li></ol></li></ol></li></ol><ol><li>e</li></ol>',
)
assert.equal(numberNestedLists('<ol><li><ol type="I"><li>x</li></ol></li></ol>'), '<ol><li><ol type="I"><li>x</li></ol></li></ol>')
assert.match(inlineEmailStyles('<ol type="i"><li>x</li></ol>'), /<ol type="i" style="list-style-type:lower-roman;[^"]*padding-left:40px;/)
assert.match(inlineEmailStyles('<ol><li>x</li></ol>'), /<ol style="list-style-type:decimal;/)
assert.match(inlineEmailStyles('<ul><li>x</li></ul>'), /<ul style="[^"]*padding-left:40px;/)
assert.equal(keepSpaces('<p>Total:   10</p>'), '<p>Total:&nbsp; &nbsp;10</p>')
assert.equal(keepSpaces('<p>a  b</p>'), '<p>a&nbsp; b</p>')
assert.equal(keepSpaces('<p> indented</p><p>x <b>y</b></p>'), '<p>&nbsp;indented</p><p>x <b>y</b></p>')
assert.equal(keepSpaces('<p>a\tb</p>'), '<p>a&nbsp; &nbsp; b</p>')
assert.equal(keepSpaces('<p style="a:  b">one two</p>'), '<p style="a:  b">one two</p>')
assert.equal(keepSpaces('<pre>x    y</pre><p>x  y</p>'), '<pre>x    y</pre><p>x&nbsp; y</p>')
assert.match(htmlToPlainText(keepBlankLines('<p>One</p><p></p><p>Two</p>')), /One\n\n+Two/)
