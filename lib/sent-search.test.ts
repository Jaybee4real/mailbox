import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith('@/') ? new URL(specifier.slice(2), root).href : specifier
    const local = target.startsWith('.') || target.startsWith('file:')
    if (local && !/\.[cm]?[jt]sx?$/.test(target)) {
      const absolute = new URL(target, context.parentURL)
      if (existsSync(`${fileURLToPath(absolute)}.ts`)) return nextResolve(`${absolute.href}.ts`, context)
    }
    return nextResolve(target, context)
  },
})

process.env.DATABASE_URL = 'file::memory:'
process.env.MAIL_SEATS = '[]'
process.env.MAIL_SUPPORT_EMAIL = 'hello@example.com'

const modules = Promise.all([import('./mailbox.ts'), import('../app/mail/search.ts')])

const sent = async (id: string, subject: string, text: string, to = 'client@elsewhere.com') =>
  (await modules)[0].recordSentMessage({ id, from: 'hello@example.com', to: [to], cc: [], bcc: [], replyTo: [], subject, html: null, text, createdAt: new Date().toISOString(), lastEvent: null })

const search = async (raw: string) => {
  const [mailbox, { parseQuery }] = await modules
  const rows = await mailbox.readSentArchive({ query: parseQuery(raw), includeAuto: true })
  return rows.map(row => row.id).sort()
}

test('Sent search finds words in the body through the index, and addresses and subjects as before', async () => {
  await sent('renewal', '2027 renewal', 'Please find the fire policy renewals attached.', 'ada@harbour.example')
  await sent('claim', 'Claim update', 'The marine claim was settled on Monday.')
  await sent('quote', 'Quote', 'Our quotation for the "goods in transit" cover.')

  assert.deepEqual(await search('settled'), ['claim'])
  assert.deepEqual(await search('polic'), ['renewal'], 'the start of a word in the body matches')
  assert.deepEqual(await search('harbour'), ['renewal'], 'part of an address still matches')
  assert.deepEqual(await search('body:transit'), ['quote'])
  assert.deepEqual(await search('"goods in'), ['quote'], 'a stray quote cannot break the search')
  assert.deepEqual(await search('zebra'), [])
})

