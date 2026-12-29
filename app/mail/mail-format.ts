import { parseAddress } from './recipients'

export function senderName(raw: string): string {
  const match = /^\s*"?([^"<]*?)"?\s*<[^>]+>\s*$/.exec(raw)
  return match?.[1]?.trim() ?? ''
}

export const senderLabel = (raw: string): string => senderName(raw) || parseAddress(raw)

export function quoteSender(raw: string): string {
  const address = parseAddress(raw)
  const name = senderName(raw)
  return name ? `${name} <${address}>` : address
}

const GOOGLE_REDIRECT = /https?:\/\/(?:www\.)?google\.com\/url\?[^\s<>"]+/gi

/** Gmail's plain-text part writes every link as a Google redirect; this puts the real address back. */
export const withoutGoogleRedirects = (text: string): string =>
  text.replace(GOOGLE_REDIRECT, link => {
    const { searchParams } = new URL(link)
    const target = searchParams.get('q') ?? searchParams.get('url') ?? ''
    return /^https?:\/\//i.test(target) ? target : link
  })

const valid = (date: Date) => !Number.isNaN(date.getTime())

export function quoteDate(iso: string): string {
  const date = new Date(iso)
  if (!valid(date)) return ''
  const day = date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${day} at ${time}`.replace(/\u202f/g, ' ')
}

const RELATIVE_STEPS: Array<[number, Intl.RelativeTimeFormatUnit]> = [
  [60, 'second'],
  [60, 'minute'],
  [24, 'hour'],
  [7, 'day'],
]

function ago(diffMs: number): string {
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  let value = diffMs / 1000
  for (const [size, unit] of RELATIVE_STEPS) {
    if (Math.abs(value) < size) return unit === 'second' ? 'just now' : format.format(-Math.floor(value), unit)
    value /= size
  }
  return ''
}

export function readerDate(iso: string, now = Date.now()): string {
  const date = new Date(iso)
  if (!valid(date)) return ''
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  const stamp = date.toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  })
  const relative = now >= date.getTime() ? ago(now - date.getTime()) : ''
  return relative ? `${stamp} (${relative})` : stamp
}
