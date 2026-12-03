import assert from 'node:assert/strict'
import test from 'node:test'

process.env.DATABASE_URL = 'file::memory:'
process.env.MAIL_SEATS = '[]'

test('the app path stops after ten stored wrong passwords in an hour, whatever the caller IP', async () => {
  const mailbox = await import('./mailbox')
  const { nativeAccountCeiling, NATIVE_WRONG_PASSWORDS_PER_HOUR } = await import('./native-ceiling')
  const victim = 'admin@example.com'
  for (let attempt = 0; attempt < NATIVE_WRONG_PASSWORDS_PER_HOUR - 1; attempt += 1) {
    await mailbox.recordSignin(victim, { ip: `198.51.100.${attempt}`, userAgent: null, method: 'password', outcome: 'wrong-password' })
  }
  await mailbox.recordSignin(victim, { ip: '198.51.100.99', userAgent: null, method: 'password', outcome: 'human-check-failed' })
  assert.equal(await nativeAccountCeiling(victim), null, 'nine wrong passwords still leave room')

  await mailbox.recordSignin(victim, { ip: '203.0.113.7', userAgent: null, method: 'password', outcome: 'wrong-password' })
  assert.equal((await nativeAccountCeiling(victim))?.status, 429)
  assert.equal(await nativeAccountCeiling('someone-else@example.com'), null, 'other accounts are untouched')
  assert.equal(await nativeAccountCeiling(victim, Date.now() + 61 * 60 * 1000), null, 'the ceiling lifts after an hour')
})

test('a slow spray under the hourly limit still stops at twenty wrong passwords a day', async () => {
  const mailbox = await import('./mailbox')
  const { nativeAccountCeiling, NATIVE_WRONG_PASSWORDS_PER_DAY } = await import('./native-ceiling')
  const victim = 'hello@example.com'
  for (let attempt = 0; attempt < NATIVE_WRONG_PASSWORDS_PER_DAY; attempt += 1) {
    await mailbox.recordSignin(victim, { ip: `192.0.2.${attempt}`, userAgent: null, method: 'password', outcome: 'wrong-password' })
  }
  const twoHoursLater = Date.now() + 2 * 60 * 60 * 1000
  assert.equal((await nativeAccountCeiling(victim, twoHoursLater))?.status, 429, 'the daily ceiling holds once the hour has passed')
  assert.equal(await nativeAccountCeiling(victim, Date.now() + 25 * 60 * 60 * 1000), null, 'and lifts after a day')
})

test('the right password clears the count, so a stranger cannot keep the owner out of the app', async () => {
  const mailbox = await import('./mailbox')
  const { nativeAccountCeiling, NATIVE_WRONG_PASSWORDS_PER_HOUR } = await import('./native-ceiling')
  const owner = 'owner@example.com'
  const wrong = (ip: string) => mailbox.recordSignin(owner, { ip, userAgent: null, method: 'password', outcome: 'wrong-password' })
  for (let attempt = 0; attempt < NATIVE_WRONG_PASSWORDS_PER_HOUR - 1; attempt += 1) await wrong(`198.51.100.${attempt}`)
  await new Promise(resolve => setTimeout(resolve, 5))
  await mailbox.recordSignin(owner, { ip: '203.0.113.1', userAgent: null, method: 'password', outcome: 'signed-in' })
  await new Promise(resolve => setTimeout(resolve, 5))
  for (let attempt = 0; attempt < NATIVE_WRONG_PASSWORDS_PER_HOUR - 1; attempt += 1) await wrong(`192.0.2.${attempt}`)
  assert.equal(await nativeAccountCeiling(owner), null, 'only the guesses since the last good sign-in count')
  await wrong('192.0.2.200')
  assert.equal((await nativeAccountCeiling(owner))?.status, 429, 'ten fresh guesses still stop the app path')
})
