/**
 * Long conversations for the dev mailbox's Sent folder: each starts with a message we sent and
 * runs back and forth with the client, wired with Message-ID, In-Reply-To and References the
 * way real mail is, so the app threads them itself. Re-running replaces the `devthread-` rows.
 *
 *   npx tsx scripts/seed-sent-threads.ts
 */

import { readFileSync } from 'node:fs'

for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^"|"$/g, '')
}

const OWNER = 'test@example.com'
const US = `Test Account <${OWNER}>`
const COLLEAGUE = 'Ada Obi <ada@example.com>'
const DAY = 24 * 60 * 60 * 1000

type Step = { from: 'us' | 'them' | 'colleague'; text: string; to?: string[]; cc?: string[]; subject?: string; hoursLater: number }
type Previous = { ref: string; author: string; text: string; when: number }
type Conversation = { key: string; subject: string; client: string; cc?: string[]; startDaysAgo: number; steps: Step[] }

const CONVERSATIONS: Conversation[] = [
  {
    key: 'fleet',
    subject: 'Fleet renewal for Ikeja Motors, 18 vehicles',
    client: 'Tunde Bakare <tunde@ikejamotors.example>',
    cc: [COLLEAGUE],
    startDaysAgo: 21,
    steps: [
      { from: 'us', hoursLater: 0, text: 'Good morning Tunde,\n\nYour fleet policy renews on the 31st. Attached is the schedule of the 18 vehicles we hold. Please confirm the list is still correct before we approach the insurers.' },
      { from: 'them', hoursLater: 5, text: 'Thanks. Two of the Hilux pickups were sold in October and we bought three new Corollas. I will send the papers this afternoon.' },
      { from: 'us', hoursLater: 2, text: 'Noted. Please include the chassis numbers and the purchase invoices for the Corollas, the insurers will ask for both.' },
      { from: 'them', hoursLater: 20, text: 'Papers attached. The Corollas are KJA 512 XB, KJA 513 XB and KJA 514 XB.' },
      { from: 'us', hoursLater: 3, text: 'Received, thank you. We have three quotes coming in. Leadway is first back at 4.1% with a 10% fleet discount.' },
      { from: 'them', hoursLater: 26, text: 'What are the other two? Last year AXA was cheapest.' },
      { from: 'us', hoursLater: 4, text: 'AXA came in at 4.4% and Custodian at 3.9%, but Custodian excludes riot and strike unless we pay an extra 0.25%. With that added, Custodian and Leadway are level.' },
      { from: 'them', hoursLater: 30, text: 'Then Leadway, since we had a good claims experience with them. Please also add a second driver for the MD car.' },
      { from: 'us', hoursLater: 2, text: 'Will do. I need the second driver\'s licence and date of birth.' },
      { from: 'them', hoursLater: 6, text: 'Driver is Mr Femi Ade, licence LAG 77821, born 12 March 1984.' },
      { from: 'us', hoursLater: 3, text: 'Thank you. The debit note is attached. Once payment lands we issue the certificates for all 19 vehicles.' },
      { from: 'them', hoursLater: 22, text: 'Payment made this morning, reference IKM/INS/2026/118.' },
    ],
  },
  {
    key: 'flood',
    subject: 'Claim: warehouse flood at Apapa',
    client: 'Grace Eze <grace@harbourtraders.example>',
    startDaysAgo: 17,
    steps: [
      { from: 'us', hoursLater: 0, text: 'Dear Grace,\n\nSorry to hear about the flooding. To open the claim we need photographs, a list of the damaged stock with values, and the date and time water entered the warehouse.' },
      { from: 'them', hoursLater: 4, text: 'Water came in around 2am on Sunday. Photos attached. The stock list will take a day, most of it is rice and vegetable oil.' },
      { from: 'us', hoursLater: 1, text: 'Thank you. I have notified the insurer and they are appointing a loss adjuster. Please do not dispose of any damaged stock until the adjuster has seen it.' },
      { from: 'us', hoursLater: 2, to: ['Loss Adjusters Desk <desk@adjusters.example>'], subject: 'Fwd: Claim: warehouse flood at Apapa', text: 'Please find below the notification for Harbour Traders. The client is expecting your visit this week.' },
      { from: 'them', hoursLater: 28, text: 'Stock list attached. Total is about 38 million naira at cost.' },
      { from: 'us', hoursLater: 5, text: 'Received. The adjuster, Mr Okon, will visit on Thursday at 10am. Please have your stock records for the last three months ready.' },
      { from: 'them', hoursLater: 52, text: 'Mr Okon came today. He said the drainage outside is the council\'s, will that affect the claim?' },
      { from: 'us', hoursLater: 3, text: 'It should not. Your policy covers flood from any cause outside your control. The adjuster may note it for the insurer\'s own recovery against the council.' },
      { from: 'them', hoursLater: 70, text: 'Any news? Our bank is asking about the stock financing.' },
      { from: 'us', hoursLater: 4, text: 'The adjuster\'s report recommends 35.2 million after salvage. The insurer has accepted it and the discharge voucher is attached for your signature.' },
    ],
  },
  {
    key: 'grouplife',
    subject: 'Group life quote for Nova Foods',
    client: 'Kemi Adeyemi <kemi@novafoods.example>',
    startDaysAgo: 12,
    steps: [
      { from: 'us', hoursLater: 0, text: 'Hello Kemi,\n\nAs discussed, here is the census template for the group life quote. We need each staff member\'s date of birth and annual basic salary.' },
      { from: 'us', hoursLater: 50, text: 'Just checking in on the census. The insurers need about three working days once we have it.' },
      { from: 'them', hoursLater: 6, text: 'Apologies, payroll was closing. Census attached, 42 staff.' },
      { from: 'us', hoursLater: 26, text: 'Thank you. Quotes are in. The cheapest is 0.38% of annual salary, with cover at three times salary.' },
      { from: 'them', hoursLater: 8, text: 'Can we do four times salary for managers only?' },
      { from: 'us', hoursLater: 5, text: 'Yes. Splitting the scheme brings the rate to 0.41% overall. I have attached both options side by side.' },
      { from: 'them', hoursLater: 30, text: 'We will go with the split scheme. Please send the proposal form.' },
      { from: 'us', hoursLater: 2, text: 'Proposal form attached. Please sign page 3 and return it with the first premium.' },
    ],
  },
  {
    key: 'marine',
    subject: 'Marine open cover wording, Delta Shipping',
    client: 'Ibrahim Musa <ibrahim@deltashipping.example>',
    cc: [COLLEAGUE],
    startDaysAgo: 10,
    steps: [
      { from: 'us', hoursLater: 0, text: 'Dear Ibrahim,\n\nAttached is the draft wording for your marine open cover. Please review clauses 4 to 7 on declarations.' },
      { from: 'them', hoursLater: 7, text: 'Clause 5 says we must declare within 7 days. Our shipping office cannot always manage that.' },
      { from: 'us', hoursLater: 3, text: 'I will ask the insurer for 14 days. Is there anything else?' },
      { from: 'them', hoursLater: 2, text: 'Clause 6, the limit per bottom. We sometimes ship 600 million on one vessel.' },
      { from: 'us', hoursLater: 4, text: 'The draft limit is 500 million. Raising it to 750 million adds a small amount to the deposit premium. I will get the figure.' },
      { from: 'them', hoursLater: 18, text: 'Fine. Also, are war and strikes included?' },
      { from: 'us', hoursLater: 2, text: 'War and strikes are included for sea transit. Inland transit after discharge is covered for 30 days.' },
      { from: 'them', hoursLater: 24, text: 'Good. What about containers left at the port beyond 30 days?' },
      { from: 'us', hoursLater: 5, text: 'Those need an extension. The insurer offers 60 days for an extra 0.05%.' },
      { from: 'them', hoursLater: 9, text: 'Add the 60 days.' },
      { from: 'us', hoursLater: 20, text: 'The insurer agreed: 14 days to declare, 750 million per bottom and 60 days at port. Revised wording attached.' },
      { from: 'them', hoursLater: 6, text: 'Our legal team will read it tonight.' },
      { from: 'them', hoursLater: 16, text: 'Legal is happy. One typo in clause 9, "vesel".' },
      { from: 'us', hoursLater: 1, text: 'Corrected. Final wording attached for signature.' },
    ],
  },
  {
    key: 'builders',
    subject: 'Builders liability, Ikoyi site',
    client: 'Segun Lawal <segun@buildright.example>',
    startDaysAgo: 8,
    steps: [
      { from: 'us', hoursLater: 0, text: 'Hello Segun,\n\nThe contractors all risks policy for the Ikoyi site needs the contract value and the project timeline.' },
      { from: 'us', hoursLater: 48, text: 'Following up on the contract value. The insurer is holding the quote until Friday.' },
      { from: 'us', hoursLater: 30, text: 'A gentle reminder that the quote expires tomorrow.' },
      { from: 'us', hoursLater: 26, text: 'The quote has expired. I have asked the insurer to hold the rate another week as a courtesy.' },
      { from: 'them', hoursLater: 4, text: 'Sorry, I was on site all week. Contract value is 1.2 billion, 14 months from January.' },
      { from: 'us', hoursLater: 3, text: 'Thank you. The insurer held the rate. Premium is 0.22% of contract value, invoice attached.' },
    ],
  },
  {
    key: 'formm',
    subject: 'Certificate for Form M, Apex Manufacturing',
    client: 'Chidi Nwosu <chidi@apexmfg.example>',
    startDaysAgo: 5,
    steps: [
      { from: 'us', hoursLater: 0, text: 'Hi Chidi,\n\nTo issue the certificate for your Form M we need the proforma invoice and the bill of lading number.' },
      { from: 'them', hoursLater: 3, text: 'Proforma attached. The B/L number is MSKU 4471 2290.' },
      { from: 'us', hoursLater: 2, text: 'Thank you. The goods description on the proforma says "machine parts". The bank will want it to match the Form M exactly.' },
      { from: 'them', hoursLater: 5, text: 'Form M says "industrial packaging machine parts".' },
      { from: 'us', hoursLater: 1, text: 'Updated. Certificate attached.' },
      { from: 'them', hoursLater: 20, text: 'The bank says the sum insured must be CIF plus 10%.' },
      { from: 'us', hoursLater: 2, text: 'Revised certificate attached at CIF plus 10%, 48,400 dollars.' },
    ],
  },
]

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const paragraphs = (text: string) => text.split('\n\n').map(part => `<p>${escapeHtml(part).replace(/\n/g, '<br>')}</p>`).join('')
const nameOf = (address: string) => address.replace(/\s*<[^>]+>\s*$/, '').trim() || address
const bare = (address: string) => (address.match(/<([^>]+)>/)?.[1] ?? address).toLowerCase()

async function main() {
  const mailbox = await import('../lib/mailbox')
  const sql = mailbox.db()
  await mailbox.ensureMailSchema()

  const stale = await sql`SELECT DISTINCT thread_id FROM mail_inbox WHERE id LIKE 'devthread-%' AND thread_id IS NOT NULL`
  await sql`DELETE FROM mail_inbox WHERE id LIKE 'devthread-%'`
  await sql`DELETE FROM mail_sent WHERE id LIKE 'devthread-%'`
  await sql`DELETE FROM mail_sent_meta WHERE email_id LIKE 'devthread-%'`
  for (const row of stale) await mailbox.refreshThread(OWNER, String(row.thread_id))

  let sentCount = 0
  let inboundCount = 0
  for (const conversation of CONVERSATIONS) {
    let at = Date.now() - conversation.startDaysAgo * DAY
    const references: string[] = []
    let previous = null as Previous | null
    for (const [index, step] of conversation.steps.entries()) {
      at += step.hoursLater * 60 * 60 * 1000
      const id = `devthread-${conversation.key}-${String(index + 1).padStart(2, '0')}`
      const subject = step.subject ?? (index === 0 ? conversation.subject : `Re: ${conversation.subject}`)
      const quoted = previous
        ? `<p>On ${new Date(previous.when).toUTCString()}, ${escapeHtml(previous.author)} wrote:</p><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${paragraphs(previous.text)}</blockquote>`
        : ''
      const quotedText = previous ? `\n\nOn ${new Date(previous.when).toUTCString()}, ${previous.author} wrote:\n> ${previous.text.replace(/\n/g, '\n> ')}` : ''
      const isLast = index === conversation.steps.length - 1
      if (step.from === 'us') {
        const to = step.to ?? [conversation.client]
        await mailbox.recordSentMessage({
          id,
          from: US,
          to,
          cc: step.to ? [] : conversation.cc ?? [],
          bcc: [],
          replyTo: [],
          subject,
          html: `${paragraphs(step.text)}<p>Kind regards,<br>Test Account</p>${quoted}`,
          text: `${step.text}\n\nKind regards,\nTest Account${quotedText}`,
          createdAt: new Date(at).toISOString(),
          lastEvent: 'delivered',
          providerId: id,
        })
        await mailbox.recordSentMeta(id, OWNER, false, previous?.ref ?? null)
        sentCount++
        if (step.to) continue
        previous = { ref: id, author: US, text: step.text, when: at }
        references.push(`<${id}@example.com>`)
        continue
      }
      const messageId = `${id}@${bare(conversation.client).split('@')[1]}`
      await mailbox.appendInbound({
        id,
        from: conversation.client,
        to: [US],
        cc: conversation.cc ?? [],
        bcc: [],
        replyTo: [],
        subject,
        html: `${paragraphs(step.text)}<p>${escapeHtml(nameOf(conversation.client))}</p>${quoted}`,
        text: `${step.text}\n\n${nameOf(conversation.client)}${quotedText}`,
        headers: {
          'message-id': `<${messageId}>`,
          'in-reply-to': references[references.length - 1] ?? '',
          references: references.join(' '),
          'authentication-results': 'mx.example.com; spf=pass; dkim=pass; dmarc=pass',
        },
        receivedAt: new Date(at).toISOString(),
        read: !isLast,
        attachments: [],
        owner: OWNER,
      })
      await mailbox.recordContact(conversation.client, nameOf(conversation.client))
      inboundCount++
      previous = { ref: messageId, author: conversation.client, text: step.text, when: at }
      references.push(`<${messageId}>`)
    }
  }
  console.log(`Seeded ${CONVERSATIONS.length} conversations: ${sentCount} sent, ${inboundCount} received`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
