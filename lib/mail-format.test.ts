import assert from 'node:assert/strict'
import test from 'node:test'
import { withoutGoogleRedirects } from '../app/mail/mail-format.ts'

test('a Google redirect gives way to the link it hides, and nothing else changes', () => {
  assert.equal(
    withoutGoogleRedirects('Open <https://www.google.com/url?q=https://shop.example.com/a?b%3D1%26c%3D2&source=gmail&ust=1&usg=x> now'),
    'Open <https://shop.example.com/a?b=1&c=2> now',
  )
  for (const kept of [
    'https://www.google.com/url?q=javascript:alert(1)&source=gmail',
    'https://www.google.com/url?source=gmail',
    'https://www.google.com/search?q=tea',
    'https://example.com/?next=1',
  ]) assert.equal(withoutGoogleRedirects(kept), kept)
})
