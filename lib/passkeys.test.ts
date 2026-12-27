import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  androidOrigin, cleanName, completeRegistration, completeSignin, listPasskeys, registrationOptions, relyingParty,
  removeAllPasskeys, removePasskey, signinOptions, userHandle,
} from './passkeys'
import { Authenticator, b64url } from './test-authenticator'
import { GET as assetLinks } from '../app/.well-known/assetlinks.json/route'

test('the relying party is the mailbox host, and only release-signed Android builds are trusted', () => {
  const rp = relyingParty('https://mail.metroperilinsbrokers.com', ['AC:EF:96:D7:AD:40:9A:9C:37:9C:A9:DA:93:C4:81:82:BA:DE:26:78:6E:D5:9D:B9:BB:78:2B:6F:78:BD:47:B8'])
  assert.equal(rp.id, 'mail.metroperilinsbrokers.com')
  assert.deepEqual(rp.origins, ['https://mail.metroperilinsbrokers.com', 'android:apk-key-hash:rO-W161Ampw3nKnak8SBgrreJnhu1Z25u3grb3i9R7g'])
  assert.equal(androidOrigin('00:'.repeat(31) + '00'), `android:apk-key-hash:${b64url(Buffer.alloc(32))}`)
  assert.deepEqual(userHandle('Ada@Example.com'), userHandle('ada@example.com'))
  assert.equal(cleanName('  iPhone\u0000 15 '), 'iPhone 15')
})

test('assetlinks.json lists the three Play signing keys and the upload key', async () => {
  const [statement] = await assetLinks().json()
  assert.equal(statement.target.package_name, 'africa.novacraft.velamail')
  assert.deepEqual(statement.target.sha256_cert_fingerprints.map((fingerprint: string) => fingerprint.slice(0, 11)),
    ['AC:EF:96:D7', 'A5:82:88:C8', 'E0:22:1F:44', '6B:11:8D:FD'])
})

test('a passkey registers with the account password flow and signs that account in, once per challenge', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vela-passkey-test-'))
  process.env.DATABASE_URL = `file:${directory}/test.sqlite`
  try {
    const rp = relyingParty()
    const phone = new Authenticator(rp.origins[0], rp.id)
    const ada = { email: 'ada@example.com', address: 'ada@example.com', name: 'Ada' }

    const created = await registrationOptions(ada)
    assert.ok(created)
    assert.equal(created.options.rp.id, rp.id)
    assert.equal(created.options.authenticatorSelection?.residentKey, 'required')
    assert.equal(await completeRegistration('grace@example.com', created.challenge, phone.register(created.options.challenge), 'x'), null,
      "another account cannot finish Ada's registration")

    const again = await registrationOptions(ada)
    const passkey = await completeRegistration(ada.email, again!.challenge, phone.register(again!.options.challenge), 'Ada’s iPhone')
    assert.equal(passkey?.name, 'Ada’s iPhone')
    assert.equal((await listPasskeys(ada.email)).length, 1)
    assert.equal(await completeRegistration(ada.email, again!.challenge, phone.register(again!.options.challenge), 'replay'), null,
      'a registration challenge works once')

    const signin = await signinOptions()
    assert.equal(signin.options.rpId, rp.id)
    assert.deepEqual(signin.options.allowCredentials, [], 'sign-in options never reveal which accounts have passkeys')
    assert.equal(await completeSignin(signin.challenge, phone.assert(signin.options.challenge, ada.email)), ada.email)
    assert.equal(await completeSignin(signin.challenge, phone.assert(signin.options.challenge, ada.email)), null, 'a sign-in challenge works once')

    const phishing = new Authenticator('https://mail.example.com.evil.test', rp.id)
    const evilReg = await registrationOptions(ada)
    assert.equal(await completeRegistration(ada.email, evilReg!.challenge, phishing.register(evilReg!.options.challenge), 'evil'), null,
      'a response from another origin is refused')

    const second = await signinOptions()
    assert.equal(await completeSignin(second.challenge, phone.assert(second.options.challenge, 'grace@example.com')), null,
      'a passkey cannot claim to be another account')

    const [stored] = await listPasskeys(ada.email)
    assert.ok(stored.lastUsedAt)
    assert.equal(await removePasskey('grace@example.com', stored.id), false)
    assert.equal(await removePasskey(ada.email, stored.id), true)
    const third = await signinOptions()
    assert.equal(await completeSignin(third.challenge, phone.assert(third.options.challenge, ada.email)), null, 'a removed passkey stops working')

    const fourth = await registrationOptions(ada)
    await completeRegistration(ada.email, fourth!.challenge, new Authenticator(rp.origins[0], rp.id).register(fourth!.options.challenge), 'Mac')
    await removeAllPasskeys(ada.email)
    assert.equal((await listPasskeys(ada.email)).length, 0)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
