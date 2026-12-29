export type NoticePicture = 'resting' | 'sorting' | 'closed'
export type NoticeButton = { label: string; url: string }
export type Notice = {
  title: string
  message: string
  picture: NoticePicture
  image: { url: string; alt: string } | null
  button: NoticeButton | null
  backAt: string | null
}
export type SupportContacts = { phone: string; whatsapp: string; email: string }
export type Switches = { maintenance: Notice | null; noAccess: Notice; support: SupportContacts }

export const NOTICE_HEADER = 'x-mail-notice'
export const NOTICE_EVENT = 'mailbox:notice'

const LIMITS = { title: 80, message: 600, label: 40, url: 500, alt: 160, contact: 120 }
const PICTURES: readonly NoticePicture[] = ['resting', 'sorting', 'closed']

const MAINTENANCE: Notice = {
  title: 'We’ll be right back',
  message: 'Your mailbox is having a short tune-up. New mail keeps arriving, and anything you scheduled still goes out on time.',
  picture: 'resting',
  image: null,
  button: null,
  backAt: null,
}

const NO_ACCESS: Notice = {
  title: 'This mailbox isn’t open to you',
  message: 'Your access has been removed. If you still need it, ask the person who runs your company’s mail to add you again.',
  picture: 'closed',
  image: null,
  button: null,
  backAt: null,
}

export const DEFAULT_SWITCHES: Switches = {
  maintenance: null,
  noAccess: NO_ACCESS,
  support: { phone: '', whatsapp: '', email: 'hello@contact.novacraft.africa' },
}

type Fields = Record<string, unknown>

const fieldsOf = (value: unknown): Fields | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : null)

const plainText = (value: unknown, limit: number): string =>
  typeof value === 'string'
    ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, limit)
    : ''

const oneLine = (value: unknown, limit: number): string => plainText(value, limit).replace(/\s+/g, ' ')

function secureUrl(value: unknown): string | null {
  const text = oneLine(value, LIMITS.url)
  if (!URL.canParse(text)) return null
  const parsed = new URL(text)
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null
}

function buttonUrl(value: unknown): string | null {
  const text = oneLine(value, LIMITS.url)
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(text) || /^tel:\+?[\d ().-]{3,}$/i.test(text)) return text
  return secureUrl(text)
}

function readNotice(value: unknown, fallback: Notice): Notice {
  const fields = fieldsOf(value) ?? {}
  const image = fieldsOf(fields.image)
  const imageUrl = secureUrl(image?.url)
  const button = fieldsOf(fields.button)
  const label = oneLine(button?.label, LIMITS.label)
  const url = buttonUrl(button?.url)
  const backAt = typeof fields.backAt === 'string' ? Date.parse(fields.backAt) : NaN
  return {
    title: oneLine(fields.title, LIMITS.title) || fallback.title,
    message: plainText(fields.message, LIMITS.message) || fallback.message,
    picture: PICTURES.find(picture => picture === fields.picture) ?? fallback.picture,
    image: imageUrl ? { url: imageUrl, alt: oneLine(image?.alt, LIMITS.alt) } : null,
    button: label && url ? { label, url } : null,
    backAt: Number.isFinite(backAt) ? new Date(backAt).toISOString() : null,
  }
}

function coversHost(value: unknown, host: string): boolean {
  if (value === null || value === undefined) return true
  return Array.isArray(value) && value.some(entry => typeof entry === 'string' && entry.trim().toLowerCase() === host.toLowerCase())
}

export function readSwitches(value: unknown, host: string): Switches | null {
  const fields = fieldsOf(value)
  if (!fields || fields.v !== 1) return null
  const maintenance = fieldsOf(fields.maintenance)
  const support = fieldsOf(fields.support)
  return {
    maintenance: maintenance?.on === true && coversHost(maintenance.mailboxes, host) ? readNotice(maintenance, MAINTENANCE) : null,
    noAccess: readNotice(fields.noAccess, NO_ACCESS),
    support: support
      ? {
          phone: oneLine(support.phone, LIMITS.contact),
          whatsapp: oneLine(support.whatsapp, LIMITS.contact),
          email: oneLine(support.email, LIMITS.contact),
        }
      : DEFAULT_SWITCHES.support,
  }
}

export type ContactRow = { kind: 'phone' | 'whatsapp' | 'email'; label: string; value: string; url: string }

export function contactRows(support: SupportContacts): ContactRow[] {
  const digits = support.whatsapp.replace(/\D/g, '')
  const rows: ContactRow[] = [
    { kind: 'email', label: 'Email', value: support.email, url: `mailto:${support.email}` },
    { kind: 'phone', label: 'Phone', value: support.phone, url: `tel:${support.phone.replace(/[^\d+]/g, '')}` },
    { kind: 'whatsapp', label: 'WhatsApp', value: digits ? support.whatsapp : '', url: `https://wa.me/${digits}` },
  ]
  return rows.filter(row => row.value)
}

export function backAtText(backAt: string | null, now: Date): string | null {
  if (!backAt) return null
  const back = new Date(backAt)
  if (back.getTime() <= now.getTime()) return null
  const time = back.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (back.toDateString() === now.toDateString()) return `We expect to be back by ${time}.`
  const day = back.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  return `We expect to be back by ${time} on ${day}.`
}
