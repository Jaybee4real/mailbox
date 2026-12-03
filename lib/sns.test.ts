import assert from 'node:assert/strict'
import test from 'node:test'
import { verifySns } from './sns.ts'

const topic = 'arn:aws:sns:eu-north-1:000000000000:example-ses-events'

test('an SHA1-signed message is refused before its certificate is fetched', async () => {
  const originalFetch = globalThis.fetch
  let fetched = false
  globalThis.fetch = (async () => {
    fetched = true
    throw new Error('no network in tests')
  }) as typeof fetch
  try {
    const envelope = {
      Type: 'Notification',
      MessageId: 'message-1',
      TopicArn: topic,
      Message: '{}',
      Timestamp: new Date().toISOString(),
      SignatureVersion: '1',
      Signature: Buffer.from('signature').toString('base64'),
      SigningCertURL: 'https://sns.eu-north-1.amazonaws.com/SimpleNotificationService-example.pem',
    }
    assert.equal(await verifySns(envelope, topic), false)
    assert.equal(await verifySns({ ...envelope, SignatureVersion: undefined }, topic), false)
    assert.equal(fetched, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})
