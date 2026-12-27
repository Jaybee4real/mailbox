import assert from 'node:assert/strict'
import test from 'node:test'
import { isPublicAddress, isPublicHttpsUrl, publicLookup } from './public-address.ts'

test('only real push services are accepted as a push endpoint', () => {
  for (const endpoint of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-by3p.notify.windows.com/w/?token=abc',
  ]) assert.equal(isPublicHttpsUrl(endpoint), true, endpoint)
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/abc', 'https://127.0.0.1/x', 'https://2130706433/x', 'https://0x7f.1/x', 'https://[::1]/x',
    'https://169.254.169.254/latest', 'https://localhost/x', 'https://app.localhost/x', 'https://coolify/x', 'https://db.internal/x',
    'https://printer.local./x', 'https://example.com:8443/x', 'https://user:pass@example.com/x', 'file:///etc/passwd', '',
  ]) assert.equal(isPublicHttpsUrl(endpoint), false, endpoint)
})

test('private, loopback, link-local and mapped addresses are not public', () => {
  for (const address of ['8.8.8.8', '142.250.1.1', '2607:f8b0::1']) assert.equal(isPublicAddress(address), true, address)
  for (const address of ['10.0.1.4', '172.18.0.2', '192.168.1.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', 'nonsense']) {
    assert.equal(isPublicAddress(address), false, address)
  }
})

test('a name that resolves to this machine is refused when connecting', async () => {
  const err = await new Promise<Error | null>(resolve => publicLookup('localhost', {}, failure => resolve(failure)))
  assert.match(String(err), /not a public address/)
})
