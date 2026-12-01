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
