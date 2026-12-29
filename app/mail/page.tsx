'use client'

import { Fragment, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { extractUrls, inspectUrl, type LinkVerdict } from '@/lib/link-safety'
import AttachmentLightbox, { ProgressiveImage, attachmentKind, formatSize, inlineUrl, thumbUrl, type PreviewItem } from './AttachmentLightbox'
import AccessCheck from './AccessCheck'
import ActionMenu, { type MenuAction } from './ActionMenu'
import LoginShell from './LoginShell'
import { usePasskeyDevice } from './passkey-support'
import { parseQuery, matchesQuery, serverSearchParams, splitForServer } from './search'
import { useConfirm, usePrompt } from './ConfirmDialog'
import { matchContacts, mergeContacts, type BookContact } from './contact-book'
import { subscribePush, unsubscribePush, useInstall, useNotifications } from './pwa'
import { InstallGuide } from './InstallGuide'
import RichEditor from './RichEditor'
import type { Editor } from '@tiptap/react'
import { draftText, inlineEmailStyles, htmlToPlainText, dropUnreachableImages, keepBlankLines, keepSpaces, outlookSafeImages, stripOwnPixel, healGooglePrivateImages } from '@/lib/email-html'
import { frameSandbox, ownLinkTargets, takeLinkElements } from '@/lib/mail-frame'
import { adaptiveEmail, designedForLight, designsForDark, nestsAdaptive, pinColorScheme } from '@/lib/color-scheme'
import { BUILTIN_FONTS, DEFAULT_LINE_SPACING, EMPTY_FONT, FONT_SIZES, LINE_SPACINGS, fontFaceCss, fontStack, lineSpacingOf, type BaseFont, type CustomFont, paragraphGap } from '@/lib/fonts'
import MailSelect, { GLYPH } from './MailSelect'
import { fittedScale } from './scale'
import { writingSettingsFrom, type WritingSettings } from './writing/settings'
import { sendIssues, type SendIssue } from './writing/checks'
import { firstNameFromAddress, type MailTemplate } from './writing/templates'

/** Which product an address belongs to, so the picker can wear its mark. */
function productOf(address: string): 'vela' | 'hosting' | 'person' {
  const local = address.split('@')[0].toLowerCase()
  if (local === 'vela') return 'vela'
  if (local === 'hosting') return 'hosting'
  return 'person'
}

const MAILBOX_GLYPH: Record<'all' | 'vela' | 'hosting' | 'person', React.ReactNode> = {
  all: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden>
      <rect x="2.5" y="4.5" width="15" height="11" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 6l7 5 7-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  vela: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden>
      <path d="M3.4 16h13.2L10 3.2z" fill="#2FB574" fillOpacity="0.55" />
      <path d="M10 3.2V16" stroke="#6FD3A2" strokeWidth="1.6" />
    </svg>
  ),
  hosting: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden>
      <path d="M10 2.6l6.4 3.7v7.4L10 17.4 3.6 13.7V6.3z" fill="#8B4FF5" fillOpacity="0.45" stroke="#A578FF" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  ),
  person: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden>
      <circle cx="10" cy="7" r="3.1" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4.2 16.4c.8-2.7 3-4.2 5.8-4.2s5 1.5 5.8 4.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  ),
}
import InboxFilters from './InboxFilters'
import { useOutsideClose } from './useOutsideClose'
import qrcode from 'qrcode-generator'
import Ticker, { TICKER_SPOTS, tickerDefault, tickerSettingsFrom, type TickerSettings, type TickerSpot } from './Ticker'
import { dropForwardedRepeats, dropForwardedRepeatsText, splitQuotedTail, splitQuotedText } from './quoted'
import { ATTACH_TOTAL_LIMIT_BYTES, carriedBytes, isEmbedded, overAttachmentTotal, referencedCids, resolveInlineImages } from '@/lib/attachments'
import { applyThreadFlagDeltas, applyThreadMove, earlierConversation, freshJoins, normalizeSubject, providerEmailId, sesLocalPart } from '@/lib/threads'
import { matchesInboxFilters, normalizeInboxFilters, type InboxFilter, type ListShow } from '@/lib/inbox-filters'
import { FIRST_MESSAGE_REASON, isLookalikeReason } from '@/lib/risk'
import { defaultSignature, fillSignature } from '@/lib/default-signature'
import styles from './page.module.css'
import HumanCheck from './HumanCheck'
import PeopleList, { type Person } from './PeopleList'
import { APP_VERSION, BUILD_LABEL, BUILD_NUMBER, BUILD_SHA, builtAt } from '@/lib/build-info'
import PasskeySettings from './PasskeySettings'
import IdentityCheck, { type IdentityMethods, type IdentityProof } from './IdentityCheck'
import PasskeySignIn from './PasskeySignIn'
import RequestPause, { PauseAnnouncer, useCountdown, usePause } from './RequestPause'
import { formatWait, readPause, readThrottle } from './pause'
import { readDeepLink, spacedCode, type DeepLink } from '@/lib/deep-links'
import { startProductAnalytics } from '@/lib/monitoring.client'
import { parseAddress, replyAllFor, replyFor } from './recipients'
import { quoteDate, quoteSender, readerDate, senderLabel, senderName, withoutGoogleRedirects } from './mail-format'
import { openSummary } from './open-tracking'
import { namesShownIn, peopleTitle, personLabel, personShort, type NameDisplay } from './people'
import PeopleNames from './PeopleNames'
import TipCarousel, { type Tip } from './TipCarousel'
import EmptyState from './EmptyState'
import { SHORTCUT_SHEET, resolveShortcut, type Chord, type ShortcutAction } from './shortcuts'
import LinkSettings, { defaultLinkSettings, linkSettingsFromShare, linkSettingsPayload, linkSummary, linkTerms, type LinkSettingsValue } from './LinkSettings'
import { shareGate, type ShareAccess } from '@/lib/share-policy'

// Files up to this size ride along as real email attachments; larger ones are
// linked as a download button in the body (email providers cap total size).
const ATTACH_LIMIT_BYTES = 20 * 1024 * 1024

// No bytes for this long means the connection has gone, however healthy the request looks.
const STALL_AFTER_MS = 45_000

import { CLIENT_BRAND, LS, clientSignatureMarkStyle } from '@/lib/brand.client'
import { accentScale, hexToHsl } from '@/lib/accent-ramp'

const LS_EMAIL_KEY = LS('email')
const LS_DOMAIN_KEY = LS('domain')
const LS_INBOX_CACHE_KEY = LS('inbox_cache')
const LS_PASSWORD_KEY = LS('password')
const LS_PENDING_SIGNIN_KEY = LS('pending_signin')
const LS_PENDING_ENROL_KEY = LS('pending_enrol')
const PENDING_TTL_MS = 10 * 60 * 1000

function forgetSavedInboxes(exceptFor?: string): void {
  const prefix = `${LS_INBOX_CACHE_KEY}:`
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      const [owner] = key.slice(prefix.length).split('?')
      if (owner.toLowerCase() !== exceptFor?.toLowerCase()) localStorage.removeItem(key)
    }
  } catch {}
}

function readPending<T>(key: string): T | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? 'null') as (T & { savedAt?: number }) | null
    return parsed && Date.now() - Number(parsed.savedAt) < PENDING_TTL_MS ? parsed : null
  } catch {
    return null
  }
}

function writePending(key: string, value: object | null): void {
  try {
    if (value) localStorage.setItem(key, JSON.stringify({ ...value, savedAt: Date.now() }))
    else localStorage.removeItem(key)
  } catch {}
}
const LS_THEME_KEY = LS('theme')
const LS_RAIL_KEY = LS('rail_collapsed')
const LS_EARLIER_DISMISSED_KEY = LS('earlier_dismissed')
const LS_LIST_W_KEY = LS('list_width')
const LS_LIST_IDLE_W_KEY = LS('list_width_idle')
const LS_SCALE_KEY = LS('ui_scale')
const SCALE_MIN = 80
const SCALE_MAX = 140
const LIST_W_MIN = 280
const LIST_W_MAX = 720
const LIST_W_DEFAULT = 400
const LIST_IDLE_SHARE = 0.7
const LIST_EASE_MS = 460
const LS_COMPOSE_SIZE_KEY = LS('compose_size')
const COMPOSE_MIN_W = 480
const COMPOSE_MIN_H = 380
const QUOTE_GROW_MS = 320
const SIGNATURE_GROW_MS = 360
const COMPOSE_TYPING_MIN = 140

const followInCompose = (element: HTMLElement, duration: number) => {
  const body = element.closest<HTMLElement>(`.${styles.composeBody}`)
  if (!body) return
  const until = performance.now() + duration + 80
  const step = () => {
    const scale = body.getBoundingClientRect().height / body.offsetHeight || 1
    const bodyRect = body.getBoundingClientRect()
    const rect = element.getBoundingClientRect()
    const hidden = Math.min(rect.bottom - bodyRect.bottom, rect.top - bodyRect.top) / scale
    if (hidden > 0) body.scrollTop += hidden
    if (performance.now() < until) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

const composeFloor = (panel: HTMLElement, scale: number): number => {
  const body = panel.querySelector<HTMLElement>(`.${styles.composeBody}`)
  const content = body?.querySelector<HTMLElement>(`.${styles.rteContent}`)
  if (!body || !content) return COMPOSE_MIN_H
  const bodyTop = body.getBoundingClientRect().top
  const inBody = (element: Element, edge: 'top' | 'bottom') => (element.getBoundingClientRect()[edge] - bodyTop) / scale + body.scrollTop
  const growth = Math.max(0, content.offsetHeight - COMPOSE_TYPING_MIN)
  let needed = inBody(content, 'top') + COMPOSE_TYPING_MIN
  const openQuote = body.querySelector<HTMLElement>(`details.${styles.composeQuote}[open] .${styles.composeQuoteFrame}`)
  for (const element of body.querySelectorAll(`.${styles.composeQuoteLabel}, .${styles.composeSignatureBar}, .${styles.attachTrayHead}`)) {
    const afterQuote = openQuote && openQuote.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING
    needed = Math.max(needed, inBody(element, 'bottom') - growth - (afterQuote ? openQuote.offsetHeight : 0) + 8)
  }
  const ceiling = Math.round(window.innerHeight / scale) - 48
  return Math.min(ceiling, Math.max(COMPOSE_MIN_H, Math.ceil(panel.offsetHeight - body.clientHeight + needed)))
}

const LS_LAYOUT_KEY = LS('layout')
const ROLE_OPTIONS = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
]

type ThemeBase = 'light' | 'dim' | 'dark'
type ThemePref = 'system' | ThemeBase

const LS_ACCENT_KEY = LS('accent')
const LS_THEME_CUSTOM_KEY = LS('theme_custom')

const ACCENT_PRESETS: Array<{ key: string; label: string; hex: string }> = [
  { key: 'brand', label: 'Brand', hex: CLIENT_BRAND.accent },
  { key: 'indigo', label: 'Indigo', hex: '#4F5BD5' },
  { key: 'teal', label: 'Teal', hex: '#0E8F8F' },
  { key: 'emerald', label: 'Emerald', hex: '#12855B' },
  { key: 'amber', label: 'Amber', hex: '#B4700A' },
  { key: 'rose', label: 'Rose', hex: '#C22B58' },
]

// The individually themeable surfaces, in the order they appear in the editor. Each maps
// onto the token the whole UI already reads, so overriding one repaints every use of it.
const THEME_FIELDS: Array<{ key: string; label: string; vars: string[] }> = [
  { key: 'surface', label: 'Message area', vars: ['--nc-ink-0'] },
  { key: 'sidebar', label: 'Sidebar', vars: ['--nc-ink-1'] },
  { key: 'panel', label: 'Cards & panels', vars: ['--nc-ink-2'] },
  { key: 'raised', label: 'Hover / raised', vars: ['--nc-ink-3'] },
  { key: 'text', label: 'Primary text', vars: ['--nc-fg-1'] },
  { key: 'muted', label: 'Secondary text', vars: ['--nc-fg-2'] },
  { key: 'faint', label: 'Muted text', vars: ['--nc-fg-3'] },
  { key: 'border', label: 'Borders', vars: ['--nc-line-1', '--nc-line-2'] },
]

type ThemeCustom = Record<string, string>

// Full presets: a base for anything not overridden, an accent, and surface overrides.
const THEME_PRESETS: Array<{ key: string; label: string; base: ThemeBase; accent: string; vars: ThemeCustom }> = [
  { key: 'brand', label: CLIENT_BRAND.name, base: 'light', accent: CLIENT_BRAND.accent, vars: {} },
  { key: 'aubergine', label: 'Aubergine', base: 'dark', accent: '#8B5CF6', vars: { surface: '#1A1023', sidebar: '#3F0E40', panel: '#241430', raised: '#32203F', border: '#4A2A54', muted: '#D6C7E0' } },
  { key: 'slate', label: 'Slate', base: 'dim', accent: '#4F8CD5', vars: {} },
  { key: 'forest', label: 'Forest', base: 'dark', accent: '#2F9E68', vars: { surface: '#0C1512', sidebar: '#122019', panel: '#16281F', raised: '#1D3529', border: '#25412F' } },
  { key: 'ember', label: 'Ember', base: 'dark', accent: '#D2632A', vars: { surface: '#160F0B', sidebar: '#1F1611', panel: '#271B14', raised: '#33241A', border: '#3F2C20' } },
  { key: 'paper', label: 'Paper', base: 'light', accent: CLIENT_BRAND.accent, vars: {} },
  { key: 'sand', label: 'Sand', base: 'light', accent: '#A6600F', vars: { surface: '#FDFBF6', sidebar: '#F5EFE2', panel: '#FFFDF8', raised: '#EFE6D3', border: '#E2D6BE' } },
]

// Each base's actual token values, mirroring the CSS. Used for the preview swatches and
// so the surface pickers show the colour that is really in effect rather than black.
const BASE_TOKENS: Record<ThemeBase, ThemeCustom> = {
  light: { surface: '#ffffff', sidebar: '#f7f7fa', panel: '#ffffff', raised: '#f0f0f5', text: '#16121f', muted: '#45414f', faint: '#6e6a7c', border: '#e4e4ec' },
  dim: { surface: '#1b1f27', sidebar: '#222732', panel: '#2a303c', raised: '#333a48', text: '#eef1f6', muted: '#c3cad6', faint: '#97a0af', border: '#39414f' },
  dark: { surface: '#000000', sidebar: '#0a0a0a', panel: '#141414', raised: '#1f1f1f', text: '#f4f4f7', muted: '#c6c4d0', faint: '#928fa1', border: '#262626' },
}

const BASE_PREVIEW = BASE_TOKENS

/** Accent scale + any per-surface overrides, as inline custom properties. */
function themeVars(accent: string, base: ThemeBase, custom: ThemeCustom): React.CSSProperties {
  const vars: Record<string, string> = { ...accentScale(accent, base) }
  for (const field of THEME_FIELDS) {
    const value = custom[field.key]
    if (value && hexToHsl(value)) for (const cssVar of field.vars) vars[cssVar] = value
  }
  return vars as React.CSSProperties
}
type MailAccountInfo = { email: string; address: string | null; name?: string | null; role: 'admin' | 'member'; defaultPassword?: boolean; passkeys?: number | null; twoStepRequired?: boolean; trackOpens?: boolean }
type Accessor = Person

type Folder = 'inbox' | 'starred' | 'snoozed' | 'sent' | 'scheduled' | 'drafts' | 'archived' | 'spam' | 'trash'

type SentEmail = {
  id: string
  providerId?: string | null
  conversation?: string
  conversationCount?: number
  from: string
  to: string[]
  cc?: string[]
  bcc?: string[]
  searchText?: string
  subject: string
  createdAt: string
  scheduledAt: string | null
  lastEvent: string
  attachmentCount?: number
  starred: boolean
  archived: boolean
  trashed: boolean
  unread?: boolean
  labels?: string[]
  snoozedUntil?: string | null
  opened: boolean
  openCount: number
  openedAt: string | null
  lastOpenedAt?: string | null
  tracked?: boolean
  owner?: string
  inReplyTo?: string | null
  joinedTo?: string | null
  /** Sent by the app itself — an invite, a reset, an auto-reply. */
  isAuto?: boolean
  /** Waiting out the send delay; it belongs in Sent with a countdown, not in Scheduled. */
  delayed?: boolean
  preview?: string
  origin?: { device: string | null; location: string | null; ip: string | null } | null
}

type DownloadAttachment = { filename: string; size: number; downloadUrl: string; shareId?: string; contentType?: string; contentId?: string }

type SentDetail = SentEmail & {
  cc: string[]
  bcc: string[]
  replyTo: string | null
  html: string | null
  text: string | null
  attachments: DownloadAttachment[]
  inlineImages?: Record<string, string>
}

type ConversationRow = {
  addressed?: 'direct' | 'copied' | 'other'
  risk?: 'clean' | 'suspicious' | 'spam' | 'virus'
  threadId: string
  snoozedUntil?: string | null
  subject: string
  firstAt: string
  latestAt: string
  latestId: string | null
  count: number
  unreadCount: number
  starredCount: number
  inboxCount: number
  archivedCount: number
  trashedCount: number
  spamCount: number
  attachCount: number
  senders: string[]
  snippet: string
  labels: string[]
}

type ThreadList = { rows: ConversationRow[]; cursor: string | null }
const NO_THREADS: ConversationRow[] = []

type InboundEmail = {
  id: string
  snoozedUntil?: string | null
  from: string
  to: string[]
  cc: string[]
  /** Written to, copied in, or reached some other way — judged for the holding mailbox. */
  addressed?: 'direct' | 'copied' | 'other'
  risk?: 'clean' | 'suspicious' | 'spam' | 'virus'
  riskReasons?: string[]
  spam?: boolean
  bcc: string[]
  replyTo: string[]
  subject: string
  html: string | null
  text: string | null
  headers: Record<string, unknown>
  receivedAt: string
  read: boolean
  attachments: Array<{ filename: string; contentType?: string; size?: number; shareId?: string; url?: string; contentId?: string }>
  starred: boolean
  archived: boolean
  trashed: boolean
  labels: string[]
  owner?: string | null
  threadId?: string | null
  inlineImages?: Record<string, string>
}

type Attachment = {
  /** Identifies the entry across updates. Progress replaces the object, so the row
      cannot be found again by identity once the first byte has moved. */
  uid?: string
  filename: string
  url: string
  /** Bucket object key for a file that rides along on the email. */
  key?: string
  size: number
  uploading?: boolean
  /** Set when the file went to object storage instead of riding along on the email. */
  shareId?: string
  shareUrl?: string
  link?: LinkSettingsValue
  progress?: number
  error?: string
  /** Briefly true after the bytes land, so the chip can confirm rather than just stop moving. */
  uploaded?: boolean
  /** Kept so a failed upload can be retried without asking for the file again. */
  file?: File
  /** Object URL for an image, so the chip and the preview panel can show the real thing. */
  preview?: string
}

// A single message in a conversation — either an inbound email or one of our sent replies.
type ThreadItem =
  | { kind: 'inbound'; id: string; date: string; inbound: InboundEmail }
  | { kind: 'sent'; id: string; date: string; sent: SentEmail }

type ForwardSource = {
  id: string
  kind: 'inbound' | 'sent'
  subject: string
  from: string
  date: string
  to: string[]
  cc: string[]
  html: string | null
  text: string | null
  images?: Record<string, string>
}

type MailEvent = {
  emailId: string
  type: string
  at: string
  meta?: Record<string, string>
}

type Campaign = {
  kind: '' | 'academy' | 'contact'
  firstName: string
  courses: string[]
  cohortDate: string
  projectType: string
  includeAcademy: boolean
}

type ComposeData = {
  fromName: string
  /** What the editor holds. `markdown` stays for drafts written before the editor. */
  bodyHtml: string
  to: string[]
  cc: string[]
  bcc: string[]
  replyTo: string
  subject: string
  markdown: string
  htmlSource: string
  htmlDirty: boolean
  useSignature: boolean
  track: boolean | null
  delayKey: string
  customDate: string
  campaign: Campaign
  quoteHtml?: string
  /** Where the quote's `cid:` pictures load from while composing. */
  quoteImages?: Record<string, string>
  /** The quoted message's own pictures, sent inline so the quote shows them. */
  inlineParts?: InlinePart[]
  inReplyTo?: string
  intent?: ComposeIntent
  /** Blocked recipients the writer chose to send this message to anyway. */
  sendAnyway?: string[]
}

type ComposeIntent = { kind: 'reply' | 'forward'; to?: string }

const composeTitle = (data: ComposeData): string => {
  if (data.intent?.kind === 'forward') return data.subject.trim() ? `Forward: ${data.subject.trim()}` : 'Forward'
  const who = data.intent?.to || (data.to[0] ? senderLabel(data.to[0]) : '')
  if (data.intent?.kind === 'reply' || data.inReplyTo) {
    const others = data.to.length > 1 ? ` and ${data.to.length - 1} more` : ''
    return who ? `Reply to ${who}${others}` : 'Reply'
  }
  return 'New message'
}

type ParkedCompose = { key: string; data: ComposeData; attachments: Attachment[]; mailbox?: string }

const DOCKED_COMPOSE_W = 700
const CONTACT_BOOK_STALE_MS = 10 * 60_000
const CONTACT_SUGGESTION_COUNT = 8

const replySubject = (subject: string, prefix?: boolean) => (!prefix || /^\s*re:/i.test(subject) ? subject : `Re: ${subject}`)
const forwardSubject = (subject: string, prefix?: boolean) => (!prefix || /^\s*fwd?:/i.test(subject) ? subject : `Fwd: ${subject}`)

const composeHasRoom = () => typeof window !== 'undefined' && window.innerWidth >= DOCKED_COMPOSE_W * 2

type InlinePart = { filename: string; key: string; size: number; contentType?: string; contentId: string }

/** The inline quick-reply still has its own views; the composer is now one editor. */
type ReplyMode = 'write' | 'preview' | 'plain' | 'html' | 'raw'

type SavedAttachment = { filename: string; url: string; key?: string; size: number }
type Draft = {
  id: string
  savedAt: string
  data: ComposeData & { attachments?: SavedAttachment[] }
  mailbox?: string
  /** Set on a draft that came with the list: its words only, the body still on the server. */
  preview?: string
}

const wordsOf = (draft: Draft) => draft.preview ?? draftText(draft.data)

const EMPTY_CAMPAIGN: Campaign = {
  kind: '',
  firstName: '',
  courses: [],
  cohortDate: 'June 1st',
  projectType: 'Web app',
  includeAcademy: false,
}

const EMPTY_COMPOSE: ComposeData = {
  // Filled in from the signed-in account when compose opens.
  fromName: '',
  bodyHtml: '',
  to: [],
  cc: [],
  bcc: [],
  replyTo: '',
  subject: '',
  markdown: '',
  htmlSource: '',
  htmlDirty: false,
  useSignature: true,
  track: null,
  delayKey: '20',
  customDate: '',
  campaign: EMPTY_CAMPAIGN,
}

function normaliseDraft(raw: unknown): Draft['data'] {
  const stored = (raw && typeof raw === 'object' ? raw : {}) as Partial<Draft['data']>
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])
  const markdown = typeof stored.markdown === 'string' ? stored.markdown : ''
  const bodyHtml = typeof stored.bodyHtml === 'string' && stored.bodyHtml.trim() ? stored.bodyHtml : markdown.trim() ? markdownToHtml(markdown) : ''
  return {
    ...EMPTY_COMPOSE,
    ...stored,
    bodyHtml,
    markdown,
    to: list(stored.to),
    cc: list(stored.cc),
    bcc: list(stored.bcc),
    sendAnyway: list(stored.sendAnyway),
    subject: typeof stored.subject === 'string' ? stored.subject : '',
    htmlSource: typeof stored.htmlSource === 'string' ? stored.htmlSource : '',
    campaign: { ...EMPTY_CAMPAIGN, ...(stored.campaign ?? {}) },
    attachments: Array.isArray(stored.attachments) ? stored.attachments : [],
  }
}

type SecondStep = {
  challenge: string
  email: string
  methods: Array<'authenticator' | 'email'>
  method: 'authenticator' | 'email'
  emailHint: string | null
  emailSent: boolean
  resendAt: number | null
  throttled: boolean
}

type SecurityInfo = {
  authenticator: boolean
  email: boolean
  recoveryEmail: string | null
  recoveryVerified: boolean
  signins: Array<{ at: string; ip: string | null; device: string; location?: string | null; method: string | null; outcome: string }>
}

const SIGNIN_OUTCOMES: Record<string, string> = {
  'signed-in': 'Signed in',
  'wrong-password': 'Wrong password',
  'wrong-password-passkey': 'Wrong password while adding a passkey',
  'second-step': 'Password accepted, code asked for',
  'wrong-code': 'Wrong code',
  'admin-two-step-off': 'Two-step sign-in turned off by an admin',
  'admin-password': 'Password set by an admin',
  'human-check-failed': 'Blocked: human check not passed',
}

type MailSettings = {
  signature: string
  signatureLogo: string
  senderName: string
  confirmSend: boolean
  showRemoteImages: boolean
  notifications: boolean
  desktopNotifications: boolean
  density: 'compact' | 'relaxed'
  /** Percent. Scales the whole interface, not only the type. */
  uiScale: number
  mobile: string
  replyAllDefault: boolean
  subjectPrefixes?: boolean
  keyboardShortcuts?: boolean
  showNames?: NameDisplay
  /** Whether a message in a conversation folds away, or stays open so the thread reads straight through. */
  threadMessages?: 'collapsible' | 'open'
  ticker?: TickerSettings
  writing?: WritingSettings
  notifyEmail: string
  fonts: CustomFont[]
  defaultFont: BaseFont
  prefs?: { theme?: ThemePref; accent?: string; themeCustom?: ThemeCustom; layout?: 'list' | 'bubbles' }
  inboxFilters?: InboxFilter[]
}

const flagUndoLabel = (flags: { read?: boolean; starred?: boolean; archived?: boolean; trashed?: boolean }): string => {
  if (flags.trashed !== undefined) return flags.trashed ? 'Moved to Trash' : 'Restored from Trash'
  if (flags.archived !== undefined) return flags.archived ? 'Archived' : 'Moved to the inbox'
  if (flags.starred !== undefined) return flags.starred ? 'Starred' : 'Unstarred'
  return flags.read ? 'Marked as read' : 'Marked as unread'
}

const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const NOTIFY_NOTICE_KEY = 'mail:notify-notice-until'
const PASSKEY_NOTICE_KEY = 'mail:passkey-notice-until'
const NOTICE_SNOOZE_MS = 14 * 86400_000

const DEFAULT_SETTINGS: MailSettings = {
  signature: '',
  signatureLogo: '',
  senderName: '',
  confirmSend: false,
  showRemoteImages: true,
  notifications: false,
  notifyEmail: '',
  desktopNotifications: false,
  density: 'compact',
  uiScale: 100,
  mobile: '',
  replyAllDefault: false,
  fonts: [],
  defaultFont: EMPTY_FONT,
}

type SettingsTab = 'profile' | 'security' | 'signature' | 'appearance' | 'notifications' | 'mail' | 'people' | 'blocked' | 'app'

type BlockedEntry = { address: string; reason: 'bounce' | 'complaint' | 'manual'; detail: string | null; createdAt: string }

const BLOCK_REASON: Record<BlockedEntry['reason'], string> = {
  bounce: 'Mail to it bounced',
  complaint: 'Its owner marked our mail as spam',
  manual: 'Blocked by an admin',
}

const blockedReason = (entry: BlockedEntry) =>
  `${BLOCK_REASON[entry.reason] ?? 'Blocked'} on ${new Date(entry.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`

type ShareLink = {
  id: string
  filename: string
  size: number
  hasPassword: boolean
  expiresAt: string | null
  downloads: number
  maxDownloads: number | null
  revoked: boolean
  availableAt: string | null
  maxViews: number | null
  views: number
  access: ShareAccess
}

type LinkEdit =
  | { kind: 'attachment'; uid: string; filename: string; big: boolean; asLink: boolean; value: LinkSettingsValue; busy: boolean; error: string; note: string }
  | { kind: 'share'; id: string; filename: string; value: LinkSettingsValue; busy: boolean; error: string; note: string }

type LibraryFile = {
  messageId: string
  filename: string
  size: number
  contentType?: string
  url: string
  subject: string
  from: string
  at: string
  sent?: boolean
}

const SETTINGS_TABS: Array<{ key: SettingsTab; label: string; hint: string; adminOnly?: boolean }> = [
  { key: 'profile', label: 'Mailbox', hint: 'Your address, name and number' },
  { key: 'security', label: 'Security', hint: 'Password, two-step sign-in and sign-ins' },
  { key: 'signature', label: 'Signature', hint: 'What goes at the end of your mail' },
  { key: 'mail', label: 'Writing & reading', hint: 'Fonts, replies and images' },
  { key: 'appearance', label: 'Appearance', hint: 'Theme, size and density' },
  { key: 'notifications', label: 'Notifications', hint: 'How you hear about mail' },
  { key: 'people', label: 'People with access', hint: 'Mailboxes and roles', adminOnly: true },
  { key: 'blocked', label: 'Blocked addresses', hint: "Addresses mail won't be sent to" },
  { key: 'app', label: 'Installed app', hint: 'Install, version, sign out' },
]

// Addresses that count as "us" when working out who a reply should go back to.
const MAIL_ADDRESSES: string[] = CLIENT_BRAND.addresses

/** Everyone here signs in at the same domain, so only the part before it is worth typing. */
const LOGIN_DOMAINS: string[] = CLIENT_BRAND.addressDomains.length
  ? CLIENT_BRAND.addressDomains
  : [(MAIL_ADDRESSES[0] ?? `@${CLIENT_BRAND.domain}`).split('@')[1] ?? CLIENT_BRAND.domain]
const DEFAULT_MAIL_DOMAIN = LOGIN_DOMAINS[0]

const LABELS: Array<{ id: string; name: string; color: string }> = [
  { id: 'important', name: 'Important', color: '#F5A623' },
  { id: 'follow-up', name: 'Follow-up', color: '#8B4FF5' },
  { id: 'client', name: 'Client', color: '#34D399' },
  { id: 'receipt', name: 'Receipt', color: '#5AA9F0' },
]
const LABEL_BY_ID = new Map(LABELS.map(label => [label.id, label]))

const ACADEMY_COURSES = ['Graphic Design', 'Programming', 'Networking & IT', 'UI/UX Design']
const MAX_COURSES = 2
const PROJECT_TYPES = ['Web app', 'Mobile app', 'Web platform', 'Advanced', 'Design', 'Automation', 'Other']

const DELAY_OPTIONS = [
  { key: '0', label: 'Send now' },
  { key: '20', label: 'Delay 20s' },
  { key: '60', label: 'Delay 1 min' },
  { key: '600', label: 'Delay 10 min' },
  { key: '3600', label: 'Delay 1 hour' },
  { key: 'custom', label: 'Pick date & time' },
]
const LONGEST_DELAY_MS = Math.max(...DELAY_OPTIONS.map(option => Number(option.key) || 0)) * 1000 + 60_000


/** The copy with the brand colour in its pixels; the site's own mark is alpha-only. */
const PRINT_MARK_URL = CLIENT_BRAND.markUrl

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function uid(): string {
  return Math.random().toString(36).slice(2, 10)
}

function escapeHtml(src: string): string {
  return src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function inlineMd(src: string): string {
  return src
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code style="background:#F4EEFF;color:#5418C2;padding:2px 5px;border-radius:4px;font-size:13px;">$1</code>')
    // Images before links — otherwise the link rule swallows ![alt](src) and leaves a stray "!".
    .replace(
      /!\[(.*?)\]\((.+?)\)/g,
      '<img src="$2" alt="$1" style="max-width:100%;height:auto;display:block;margin:12px 0;border-radius:8px;" />',
    )
    .replace(
      /\[button:(.+?)\]\((.+?)\)/g,
      '<a href="$2" style="display:inline-block;background:${CLIENT_BRAND.accent};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px;margin:6px 0;">$1</a>',
    )
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" style="color:${CLIENT_BRAND.accent};">$1</a>')
}

// Signatures used to be stored as markdown. Anything without tags is still run through
// the markdown path so an existing signature keeps rendering after the editor switch.
const asRichHtml = (value: string): string =>
  /<[a-z][\s\S]*>/i.test(value) ? value : markdownToHtml(value)

/** A signature is set solid: single line spacing and no paragraph gaps, whatever the message uses. */
const tightenSignature = (html: string): string =>
  html.replace(/<(p|div|li|td|th)(\s[^>]*)?>/gi, (match, tag: string, attrs = '') => {
    const tight = 'line-height:1;margin:0 0 2px;'
    if (/\sstyle="/i.test(attrs)) return `<${tag}${attrs.replace(/\sstyle="([^"]*)"/i, (_whole: string, css: string) => ` style="${css.trim().replace(/;?$/, ';')}${tight}"`)}>`
    return `<${tag}${attrs} style="${tight}">`
  })

// A long reply chain re-embeds the sender's signature and social icons on every hop, so
// one message can carry a hundred of them. They are part of the body, not files anyone
// attached, and listing them buries the two or three real documents.
const EMBEDDED_NAME = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|image\d*)\.(png|gif|jpe?g)$/i

const inlinePayload = (parts: InlinePart[] | undefined) =>
  (parts ?? []).map(({ filename, key, contentType, contentId }) => ({ filename, key, contentType, contentId }))

function isEmbeddedImage(entry: { filename?: string; contentType?: string; size?: number }): boolean {
  if (!entry.contentType?.startsWith('image/')) return false
  if ((entry.size ?? 0) > 20_000) return false
  return EMBEDDED_NAME.test(entry.filename ?? '')
}

function markdownToHtml(src: string): string {
  const lines = escapeHtml(src).split('\n')
  const out: string[] = []
  let list: string[] = []
  let paragraph: string[] = []
  let quote: string[] = []

  const flushList = () => {
    if (!list.length) return
    out.push(`<ul style="margin:0 0 16px;padding-left:22px;">${list.map(item => `<li style="margin:0 0 6px;">${item}</li>`).join('')}</ul>`)
    list = []
  }
  const flushParagraph = () => {
    if (!paragraph.length) return
    out.push(`<p style="margin:0 0 16px;">${paragraph.join('<br/>')}</p>`)
    paragraph = []
  }
  const flushQuote = () => {
    if (!quote.length) return
    out.push(
      `<blockquote style="margin:0 0 16px;padding:4px 0 4px 14px;border-left:3px solid #C9BCEC;color:#6B6480;">${quote.join('<br/>')}</blockquote>`,
    )
    quote = []
  }
  const flushBlocks = () => {
    flushList()
    flushParagraph()
    flushQuote()
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    if (!line.trim()) {
      flushBlocks()
      continue
    }
    // escapeHtml has already turned a leading ">" into "&gt;"
    if (line.startsWith('&gt;')) {
      flushList(); flushParagraph()
      const inner = line.replace(/^&gt;\s?/, '')
      quote.push(inner ? inlineMd(inner) : '')
    } else if (line.startsWith('### ')) {
      flushBlocks()
      out.push(`<h3 style="margin:22px 0 10px;font-size:17px;">${inlineMd(line.slice(4))}</h3>`)
    } else if (line.startsWith('## ')) {
      flushBlocks()
      out.push(`<h2 style="margin:26px 0 12px;font-size:21px;">${inlineMd(line.slice(3))}</h2>`)
    } else if (line === '---') {
      flushBlocks()
      out.push('<hr style="border:none;border-top:1px solid #E5DEF5;margin:22px 0;"/>')
    } else if (line.startsWith('- ')) {
      flushParagraph(); flushQuote()
      list.push(inlineMd(line.slice(2)))
    } else {
      flushList(); flushQuote()
      paragraph.push(inlineMd(line))
    }
  }
  flushBlocks()
  return out.join('\n')
}

function buildEmailHtml(
  data: ComposeData,
  signatureHtml: string,
  fontCss = '',
  base: BaseFont = EMPTY_FONT,
  /**
   * Links to files too big to attach. They belong with the message, above the signature —
   * appended at the end they landed below the sign-off AND below the quoted thread, which
   * in Outlook is behind the "show trimmed content" fold, so the recipient saw a covering
   * note with no sign of the document it was about.
   */
  linksHtml = '',
): string {
  if (data.htmlDirty && data.htmlSource.trim()) return data.htmlSource + linksHtml
  // Editor HTML for anything composed here; markdown only for drafts saved before it.
  const body = data.bodyHtml.trim() ? data.bodyHtml : markdownToHtml(data.markdown)
  const inner = body + linksHtml + (data.useSignature ? signatureHtml : '')
  const fonts = fontCss ? `<style>${fontCss}</style>` : ''
  return `${fonts}<div style="font-family:${fontStack(base.family)};font-size:${base.size || '15px'};line-height:${lineSpacingOf(base)};color:#030712;">${outlookSafeImages(inlineEmailStyles(keepBlankLines(keepSpaces(inner)), base))}</div>${data.quoteHtml ?? ''}`
}

function buildEmailText(data: ComposeData, signatureText: string, linksText = ''): string {
  // Every message carries a text part: some clients prefer it, and its absence reads as spam.
  const quoteText = data.quoteHtml ? `\n\n${htmlToPlainText(data.quoteHtml)}` : ''
  if (data.bodyHtml.trim()) {
    return (htmlToPlainText(data.bodyHtml) + linksText + (data.useSignature ? signatureText : '') + quoteText).trim()
  }
  const body = data.markdown + linksText + (data.useSignature ? signatureText : '') + quoteText
  return body
    // Images first, for the same precedence reason as inlineMd. The replacement must not
    // contain brackets, or the link rule below matches across it and mangles the line.
    .replace(/!\[(.*?)\]\((.+?)\)/g, (_match, alt: string, url: string) => (alt ? `${alt} — ${url}` : `Image — ${url}`))
    .replace(/\[button:(.+?)\]\((.+?)\)/g, '$1: $2')
    .replace(/\[(.+?)\]\((.+?)\)/g, '$1 ($2)')
    .replace(/[*#`]/g, '')
    .trim()
}

// Preview text for lists. Email bodies routinely carry inlined base64 images, tracking
// URLs and entity soup — none of which reads as a preview, so strip it and fall back to
// naming the media when that's all the message contains.
function cleanSnippet(raw: string): string {
  return raw
    .replace(/\[?\s*data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+\]?/gi, ' ')
    .replace(/\bcid:[^\s"'>]+/gi, ' ')
    .replace(/\s*<(?:https?|mailto):[^>\s]*>/gi, '')
    .replace(/\*([^*\n]{1,80})\*/g, '$1')
    .replace(/https?:\/\/\S{120,}/gi, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&zwnj;|&#8204;|‌|​|­/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function htmlToSnippetText(html: string | null, text: string | null): string {
  const fromText = text?.trim() ? cleanSnippet(text) : ''
  if (fromText) return fromText
  if (!html) return ''
  const images = (html.match(/<img\b/gi) ?? []).length
  const body = cleanSnippet(
    html
      .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
  if (body) return body
  if (images) return images > 1 ? `${images} images` : 'Image'
  return ''
}

function htmlToQuoteText(html: string | null, text: string | null): string {
  if (text?.trim()) return withoutGoogleRedirects(text.trim())
  if (!html) return ''
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#3[49];/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Parts the body embeds — a sender's signature icons, pasted pictures — are not files to list.
 * Only embedded parts carry a Content-ID, and stored bodies hold them as data: URIs, so a
 * small image with an id is embedded whether or not a cid: reference survives. Archives
 * imported without ids fall back to the names mail clients give such parts. Anything
 * larger, or not an image, is a real file.
 */
// Some senders put the plain-text body straight into the HTML part. Rendered as markup its
// line breaks are just whitespace and the message collapses into one paragraph, so a part
// carrying no tags has to be treated as the text it actually is.
const hasMarkup = (html: string | null | undefined): html is string =>
  typeof html === 'string' && /<[a-z!/][^>]*>/i.test(html)

/** Images the body itself draws: those are part of the message, not files offered to the reader. */
function inlineAttachmentNames(message: InboundEmail): Set<string> {
  const referenced = referencedCids(message.html)
  return new Set(message.attachments.filter(entry => isEmbedded(entry, referenced)).map(entry => entry.filename))
}
function visibleAttachments(message: InboundEmail): InboundEmail['attachments'] {
  const inline = inlineAttachmentNames(message)
  return message.attachments.filter(entry => !inline.has(entry.filename))
}

// Real, visible images in an email (skips the 1x1 tracking pixel and inline cid: parts).
function extractBubbleImages(html: string | null): string[] {
  if (!html) return []
  const out: string[] = []
  const tags = html.match(/<img\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    const src = tag.match(/\bsrc=["']([^"']+)["']/i)?.[1]
    if (!src) continue
    if (/\/api\/dev\/mail\/pixel\//.test(src)) continue
    if (/\bwidth=["']?1\b/.test(tag) && /\bheight=["']?1\b/.test(tag)) continue
    if (/display\s*:\s*none/i.test(tag)) continue
    if ((src.startsWith('data:image') || /^https?:\/\//i.test(src)) && !out.includes(src)) out.push(src)
  }
  return out
}

// The new part of a message for a chat bubble: drop the quoted reply history and signature.
function cleanBubbleText(html: string | null, text: string | null): string {
  const raw = htmlToQuoteText(html, text)
  if (!raw) return ''
  const kept: string[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (/^On\b.+\bwrote:\s*$/i.test(trimmed)) break
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(trimmed)) break
    if (/^_{5,}$/.test(trimmed)) break
    if (/^>+/.test(trimmed)) break
    if (/^(From|Sent|To|Subject):\s/i.test(trimmed) && kept.length > 3) break
    kept.push(line)
  }
  let body = kept.join('\n')
  const signature = body.search(/\n--[ \t]*\n/)
  if (signature >= 0) body = body.slice(0, signature)
  return body.replace(/\n{3,}/g, '\n\n').trim()
}


/**
 * Inbound noise generated by this app itself. Deliberately narrower than isForwarded:
 * a real person replying on a forwarded thread keeps "Fwd:" in the subject, and hiding
 * those made genuinely addressed mail invisible in the inbox.
 */
function isAppNotification(subject: string): boolean {
  return /^\s*new mail\s*:/i.test(subject)
}

const STATUS_ORDER = [
  'email.scheduled',
  'email.queued',
  'email.sent',
  'email.delivery_delayed',
  'email.delivered',
  'email.opened',
  'email.clicked',
  'email.bounced',
  'email.complained',
  'email.failed',
]
function statusRank(type: string): number {
  const index = STATUS_ORDER.indexOf(type)
  return index === -1 ? STATUS_ORDER.length : index
}

/** Turns a status code into something a person can act on. */
function describeHttp(status: number): string {
  if (status === 401 || status === 403) return 'Your session is not authorised. Sign in again.'
  if (status === 429) return 'Too many requests. Wait a moment and retry.'
  if (status >= 500) return 'The mail server is not responding. This is usually temporary.'
  return `The mail server refused the request (${status}).`
}

function ReaderSkeleton() {
  return (
    <div className={styles.readerSkeleton} role="status" aria-label="Opening conversation">
      <span className={`${styles.skelBar} ${styles.skelSubject}`} />
      <div className={styles.skelHeadRow}>
        <span className={styles.skelAvatar} />
        <div className={styles.skelHeadLines}>
          <span className={styles.skelBar} />
          <span className={styles.skelBar} />
        </div>
      </div>
      <div className={styles.skelActions}>
        <span className={styles.skelBar} />
        <span className={styles.skelBar} />
        <span className={styles.skelBar} />
      </div>
      <BodySkeleton />
    </div>
  )
}

function BodySkeleton() {
  return (
    <div className={styles.bodySkeleton} role="status" aria-label="Loading email">
      <div className={styles.skelHeadRow}>
        <span className={styles.skelAvatar} />
        <div className={styles.skelHeadLines}>
          <span className={styles.skelBar} />
          <span className={styles.skelBar} />
        </div>
      </div>
      <span className={styles.skelBar} />
      <span className={styles.skelBar} />
      <span className={styles.skelBar} />
      <span className={styles.skelBar} />
      <span className={styles.skelBlock} />
      <span className={styles.skelBar} />
      <span className={styles.skelBar} />
      <span className={styles.skelBar} />
    </div>
  )
}

const FRAME_REVEAL_MS = 1200

function LoadingFrame({ fill = false, onLoad, ...frame }: React.IframeHTMLAttributes<HTMLIFrameElement> & { fill?: boolean }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), FRAME_REVEAL_MS)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div className={`${styles.frameShell} ${fill ? styles.frameShellFill : ''}`} data-ready={ready}>
      <iframe
        {...frame}
        onLoad={event => {
          setReady(true)
          onLoad?.(event)
        }}
      />
      {!ready && (
        <div className={styles.frameSkeleton} aria-hidden>
          <BodySkeleton />
        </div>
      )}
    </div>
  )
}

function countRemoteRefs(html: string | null): number {
  if (!html) return 0
  return (html.match(/(?:src|background)\s*=\s*["']?https?:\/\//gi) ?? []).length
}

// Mail laid out on its own light surfaces keeps its true colours on a light "paper" card in
// the dark reader. Mail with its own dark design, or plain mail recoloured for dark by
// adaptiveEmail, is shown with no card.
const readerTheme = (spacing: number, dark: boolean, ownDark: boolean) => `<style>
  :root { color-scheme: ${ownDark ? 'dark' : 'light'}; }
  /* Transparent so the framed document takes the app's themed surface from the
     iframe element behind it. Theme variables do not cross the document boundary,
     so anything set here would be a colour frozen against one theme. */
  html { background: transparent; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  body { margin: 0; background: transparent; padding: 0 0 12px; }
  .nc-paper {
    max-width: 860px;
    color: ${ownDark ? '#ECEAF2' : '#1A1030'};
    background: ${dark && !ownDark ? '#ffffff' : 'transparent'};
    border-radius: ${dark && !ownDark ? '6px' : '0'};
    padding: ${dark && !ownDark ? '14px 16px' : '6px 0 12px'};
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    font-size: 15px;
    line-height: ${spacing};
    -webkit-font-smoothing: antialiased;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .nc-paper p { margin: 0 0 ${paragraphGap(spacing)}; }
  .nc-paper ol[style*="padding-left:22px"], .nc-paper ul[style*="padding-left:22px"] { padding-left: 40px !important; }
  .nc-paper img { max-width: 100%; height: auto; }
  .nc-paper a { color: ${ownDark ? '#B69CFF' : '#5418C2'}; }
  details.nc-quote { margin: 4px 0 0; }
  details.nc-quote > summary { display: block; margin: 6px 0 14px; list-style: none; cursor: pointer; user-select: none; }
  details.nc-quote > summary::-webkit-details-marker { display: none; }
  /* Folded, the line is the last thing in the message: no margin under it, and none of the
     paper's own bottom padding. */
  details.nc-quote:not([open]) > summary { margin-bottom: 0; }
  .nc-paper:has(> details.nc-quote:not([open]):last-child) { padding-bottom: 0; }
  body:has(details.nc-quote:not([open])) { padding-bottom: 0; }
  .nc-quote-line { display: flex; align-items: center; justify-content: flex-start; }
  .nc-quote-line > span {
    display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; padding: 4px 11px;
    border: 1px solid ${ownDark ? '#2E2A3A' : '#E4E1EA'}; border-radius: 999px;
    color: ${ownDark ? '#A39DB3' : '#6B6480'}; font: 500 11.5px/1 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
  }
  details.nc-quote > summary:hover .nc-quote-line > span { color: ${ownDark ? '#ECEAF2' : '#1A1030'}; }
  .nc-quote-line svg { width: 11px; height: 8px; }
  details.nc-quote[open] .nc-quote-line svg { transform: rotate(180deg); }
  details.nc-quote .nc-quote-hide, details.nc-quote[open] .nc-quote-show { display: none; }
  details.nc-quote[open] .nc-quote-hide { display: inline; }
  /* A glimpse of what is folded, fading out under the line; clicking it opens the rest. */
  .nc-quote-peek {
    max-height: 48px; overflow: hidden; margin-top: 4px; pointer-events: none; opacity: .75;
    -webkit-mask-image: linear-gradient(to bottom, #000 42%, transparent 100%);
    mask-image: linear-gradient(to bottom, #000 42%, transparent 100%);
  }
  details.nc-quote[open] .nc-quote-peek { display: none; }
</style>`

/**
 * The repeated thread under a reply, folded inside the message itself. The frame runs no
 * script, so a native disclosure is what can open it; and being part of the message, the
 * line sits right under what was written rather than at the foot of a tall frame.
 */
const foldQuote = (head: string, tail: string) =>
  `${head}<details class="nc-quote"><summary><div class="nc-quote-line"><span><svg viewBox="0 0 12 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1.5l5 5 5-5"/></svg><b class="nc-quote-show" style="font-weight:inherit">Show earlier messages</b><b class="nc-quote-hide" style="font-weight:inherit">Hide earlier messages</b></span></div><div class="nc-quote-peek" aria-hidden="true">${tail}</div></summary>${tail}</details>`

/** Grows a message frame with its content, including when a folded quote is opened. */
const fitFrame = (frame: HTMLIFrameElement) => {
  try {
    const doc = frame.contentDocument
    if (!doc) return
    // The body, not the root: the root is at least as tall as the frame, so it never
    // reports the frame shrinking back when a quote is folded away again.
    const fit = () => {
      const folded = Boolean(doc.querySelector('details.nc-quote:not([open])'))
      const slack = folded ? 0 : 8
      frame.toggleAttribute('data-quote-folded', folded)
      frame.style.height = `${Math.min(1600, (doc.body?.scrollHeight ?? doc.documentElement.scrollHeight) + slack)}px`
    }
    const refit = () => requestAnimationFrame(fit)
    fit()
    doc.addEventListener('toggle', refit, true)
    doc.addEventListener('load', refit, true)
    doc.addEventListener('click', event => {
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link) return
      const url = new URL(link.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname !== '/mail' || !url.searchParams.has('resend')) return
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('mailbox:resend', { detail: url.searchParams.get('resend') }))
    })
    void doc.fonts?.ready.then(refit)
    const view = doc.defaultView
    const paper = doc.querySelector('.nc-paper')
    if (view && paper && 'ResizeObserver' in view) new view.ResizeObserver(refit).observe(paper)
  } catch {}
}

// Reading our own sent mail must not register as the recipient opening it, so the
// tracking pixel is removed before the message is ever rendered in this app.
/**
 * Our own hosts stay allowed even with remote images off. Blocking a sender's images
 * is what that setting is for; the mark in our own signature is not a tracking pixel,
 * and blocking it put a broken image on the end of every message we send.
 */
const OWN_IMAGE_HOSTS = `${CLIENT_BRAND.websiteUrl} ${CLIENT_BRAND.publicUrl}`

/** Mail one of our own addresses sent, so a signature logo in it was ours to restore. */
function sentByUs(address: string): boolean {
  const email = (address.match(/<([^>]+)>/)?.[1] ?? address).trim().toLowerCase()
  if (!email.includes('@')) return false
  const domain = email.slice(email.lastIndexOf('@') + 1)
  return MAIL_ADDRESSES.includes(email) || LOGIN_DOMAINS.includes(domain)
}

// When allowRemote is false the CSP blocks remote fetches so tracking pixels never load.
function mailFrame(
  source: string,
  { allowRemote, sameOrigin = false, spacing = DEFAULT_LINE_SPACING, theme = 'light' }: { allowRemote: boolean; sameOrigin?: boolean; spacing?: number; theme?: ThemeBase },
): { sandbox: string; srcDoc: string } {
  const dark = theme === 'dark'
  const unpinned = nestsAdaptive(source) ? adaptiveEmail(source) : source
  const html = theme !== 'light' && !designsForDark(unpinned) && !designedForLight(unpinned) ? adaptiveEmail(unpinned) : unpinned
  const csp = allowRemote
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data:; style-src 'unsafe-inline' *; font-src * data:; media-src * data:">`
    : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${window.location.origin} ${OWN_IMAGE_HOSTS} data:; style-src 'unsafe-inline'; font-src data:">`
  // Links open in a new tab, which a sandboxed frame may only do with allow-popups. Without
  // it every link in every message was dead: the click was swallowed with no error and no
  // navigation, which reads as a broken button rather than a blocked one. Scripts are still
  // not allowed, so nothing here can open a tab on its own — only a real click can.
  const ownDark = theme !== 'light' && designsForDark(html)
  // A stylesheet link holds back painting of everything after it until it loads, so a slow
  // font host left the whole message blank. Placed last, the text paints and restyles later.
  const { html: content, stylesheets } = takeLinkElements(html)
  const links = ownLinkTargets(stripOwnPixel(pinColorScheme(content, theme !== 'light')), window.location)
  const srcDoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><meta name="viewport" content="width=device-width, initial-scale=1">${csp}${readerTheme(spacing, dark, ownDark)}<base target="_blank"></head><body><div class="nc-paper">${links.html}</div>${stylesheets.join('')}</body>`
  return { sandbox: frameSandbox({ sameOrigin, opensHere: links.opensHere }), srcDoc }
}

const fullFrom = (email: InboundEmail): string => headerValue(email, 'from') || email.from

function headerValue(email: InboundEmail, key: string): string {
  const headers = email.headers || {}
  const match = Object.keys(headers).find(name => name.toLowerCase() === key.toLowerCase())
  return match ? String((headers as Record<string, unknown>)[match] ?? '') : ''
}


// Message-IDs this email is connected to: its own, the one it replies to, and the
// full References chain. Used to stitch replies into a conversation.
function messageTokens(email: InboundEmail): string[] {
  const ids: string[] = []
  const own = headerValue(email, 'message-id')
  const inReplyTo = headerValue(email, 'in-reply-to')
  const references = headerValue(email, 'references')
  if (own) ids.push(own)
  if (inReplyTo) ids.push(inReplyTo)
  if (references) ids.push(...references.split(/\s+/))
  return ids.map(id => id.replace(/[<>]/g, '').trim()).filter(Boolean)
}

function computeThreadKeys(emails: InboundEmail[]): Map<string, string> {
  const parent = new Map<string, string>()
  emails.forEach(email => parent.set(email.id, email.id))
  const find = (node: string): string => {
    let root = node
    while (parent.get(root) !== root) root = parent.get(root)!
    while (parent.get(node) !== root) {
      const next = parent.get(node)!
      parent.set(node, root)
      node = next
    }
    return root
  }
  const union = (left: string, right: string) => {
    const rootLeft = find(left)
    const rootRight = find(right)
    if (rootLeft !== rootRight) parent.set(rootLeft, rootRight)
  }
  const signalOwner = new Map<string, string>()
  for (const email of emails) {
    if (email.threadId) continue
    const subject = normalizeSubject(email.subject)
    for (const signal of messageTokens(email).map(token => `mid:${token}|${subject}`)) {
      const owner = signalOwner.get(signal)
      if (owner) union(email.id, owner)
      else signalOwner.set(signal, email.id)
    }
  }
  const keys = new Map<string, string>()
  emails.forEach(email => keys.set(email.id, email.threadId ? `thread:${email.threadId}` : find(email.id)))
  return keys
}

// Distil the SPF / DKIM / DMARC results into a one-line trust summary.
function authSummary(email: InboundEmail): string {
  const results = headerValue(email, 'authentication-results').toLowerCase()
  if (!results) return ''
  const parts: string[] = []
  for (const mech of ['spf', 'dkim', 'dmarc']) {
    const found = results.match(new RegExp(`${mech}=(\\w+)`))
    if (found) parts.push(`${mech.toUpperCase()} ${found[1]}`)
  }
  return parts.join(' · ')
}

function rawInboundMessage(email: InboundEmail): string {
  const messageId = headerValue(email, 'message-id') || email.id
  return [
    `From: ${email.from}`,
    `To: ${email.to.join(', ')}`,
    email.cc.length ? `Cc: ${email.cc.join(', ')}` : null,
    email.bcc.length ? `Bcc: ${email.bcc.join(', ')}` : null,
    email.replyTo.length ? `Reply-To: ${email.replyTo.join(', ')}` : null,
    `Subject: ${email.subject}`,
    `Date: ${new Date(email.receivedAt).toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    `Content-Type: ${email.html ? 'text/html' : 'text/plain'}; charset=utf-8`,
    '',
    email.html ? formatHtmlSource(email.html) : email.text ?? '',
  ]
    .filter(line => line !== null)
    .join('\n')
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

/** Re-indent HTML/XML source so it reads like code. Regex-based, tolerant of malformed email markup. */
function formatHtmlSource(html: string): string {
  if (!html?.trim()) return '(no HTML part)'
  const lines = html
    .replace(/>\s*</g, '>\n<')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
  let indent = 0
  const out: string[] = []
  for (const line of lines) {
    const closing = /^<\//.test(line)
    const openMatch = line.match(/^<([a-zA-Z][\w-]*)/)
    const tagName = openMatch?.[1]?.toLowerCase()
    const selfClose = /\/>\s*$/.test(line) || (!!tagName && VOID_TAGS.has(tagName))
    const comment = /^<!/.test(line)
    const opensAndCloses = !!tagName && new RegExp(`</${tagName}>\\s*$`).test(line)
    if (closing) indent = Math.max(0, indent - 1)
    out.push('  '.repeat(indent) + line)
    if (!closing && !selfClose && !comment && openMatch && !opensAndCloses) indent += 1
  }
  return out.join('\n')
}

/**
 * When a message in a conversation arrived, said outright rather than as "3h".
 * A relative age suits a list being scanned; a thread being read is a record, and a record
 * wants the day and the hour. The year appears only once it is no longer the current one.
 */
function formatStamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  })
}

function sentAsleep(entry: { snoozedUntil?: string | null }): boolean {
  return Boolean(entry.snoozedUntil && Date.parse(entry.snoozedUntil) > Date.now())
}

function formatRelative(iso: string, now: number): string {
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return ''
  const diff = now - time
  if (diff < 0) return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  if (diff < 60_000) return 'now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function formatCountdown(msLeft: number): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000))
  if (total < 60) return `${total}s`
  if (total < 3600) return `${Math.floor(total / 60)}m ${total % 60}s`
  return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function shareLinkRowHtml(entry: Attachment): string {
  const terms = linkTerms(entry.link)
  const note = terms ? `<div style="font-family:Arial,sans-serif;font-size:12px;color:#5A5170;margin-top:6px">${escapeHtml(terms)}</div>` : ''
  return `<tr><td style="padding:6px 0"><a href="${entry.shareUrl ?? entry.url}" style="display:inline-block;background:${CLIENT_BRAND.accent};color:#fff;text-decoration:none;font-weight:600;padding:9px 16px;border-radius:8px;font-family:Arial,sans-serif;font-size:14px">${entry.link?.access === 'view' ? 'View' : 'Download'} ${escapeHtml(entry.filename)} (${formatBytes(entry.size)})</a>${note}</td></tr>`
}

function shareLinkText(entry: Attachment): string {
  const terms = linkTerms(entry.link)
  return `${entry.filename} — ${entry.shareUrl ?? entry.url}${terms ? ` (${terms})` : ''}`
}

type StashHeaders = Record<string, string>

type StashItem = { id: string; data: unknown; updatedAt: string; mailbox?: string; preview?: string }

async function fetchStash(kind: 'draft' | 'template', headers: StashHeaders, mailbox?: string): Promise<StashItem[]> {
  try {
    const response = await fetch(`/api/mail/stash?kind=${kind}${kind === 'draft' ? '&view=list' : ''}${mailbox ? `&mailbox=${encodeURIComponent(mailbox)}` : ''}`, { headers })
    const data = await response.json()
    return data.ok ? data.items : []
  } catch {
    return []
  }
}

async function fetchDraft(id: string, headers: StashHeaders): Promise<Draft | null> {
  try {
    const response = await fetch(`/api/mail/stash?kind=draft&id=${encodeURIComponent(id)}`, { headers })
    const data = await response.json()
    return data.ok ? toDraft(data.item) : null
  } catch {
    return null
  }
}

const toDraft = (item: StashItem): Draft => ({ id: item.id, savedAt: item.updatedAt, data: normaliseDraft(item.data), mailbox: item.mailbox, preview: item.preview })

function putStash(kind: 'draft' | 'template', id: string, data: unknown, headers: StashHeaders, mailbox?: string): Promise<boolean> {
  return fetch('/api/mail/stash', { method: 'PUT', headers, body: JSON.stringify({ kind, id, data, mailbox }) })
    .then(response => response.ok)
    .catch(() => false)
}

function deleteStashItem(kind: 'draft' | 'template', id: string, headers: StashHeaders): Promise<void> {
  return fetch(`/api/mail/stash?kind=${kind}&id=${encodeURIComponent(id)}`, { method: 'DELETE', headers }).then(
    () => {},
    () => {},
  )
}

function releaseOutgoingFiles(keys: Array<string | undefined>, headers: StashHeaders): void {
  const wanted = keys.filter((key): key is string => Boolean(key))
  if (!wanted.length) return
  fetch('/api/mail/outgoing/release', { method: 'POST', headers, body: JSON.stringify({ keys: wanted }), keepalive: true }).catch(() => {})
}

function ChipField({
  chips,
  onChange,
  placeholder,
  suggest,
  blocked,
}: {
  chips: string[]
  onChange: (next: string[]) => void
  placeholder: string
  suggest?: (query: string) => Promise<Array<{ email: string; name: string | null }>>
  blocked?: Map<string, BlockedEntry>
}) {
  const [text, setText] = useState('')
  const [suggestions, setSuggestions] = useState<Array<{ email: string; name: string | null }>>([])
  const [highlight, setHighlight] = useState(0)
  const queryRef = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)
  // Chrome offers its own saved entries for a field it has seen under the same name, and
  // ignores autocomplete="off" doing it; a name it has never seen has nothing to offer.
  useEffect(() => {
    inputRef.current?.setAttribute('name', `recipient-${Math.random().toString(36).slice(2, 10)}`)
  }, [])

  const commit = (raw: string) => {
    const parts = raw.split(/[,;\s]+/).map(part => part.trim()).filter(Boolean)
    if (!parts.length) return
    const merged = [...chips]
    for (const part of parts) {
      if (!merged.includes(part)) merged.push(part)
    }
    onChange(merged)
    setText('')
    setSuggestions([])
  }

  const addContact = (candidate: string) => {
    if (!chips.includes(candidate)) onChange([...chips, candidate])
    setText('')
    setSuggestions([])
  }

  const onType = (value: string) => {
    setText(value)
    setHighlight(0)
    if (!suggest) return
    if (!value.trim()) {
      queryRef.current += 1
      setSuggestions([])
      return
    }
    const asked = ++queryRef.current
    void suggest(value.trim()).then(results => {
      if (asked === queryRef.current) setSuggestions(results.filter(entry => !chips.includes(entry.email)).slice(0, 6))
    })
  }

  return (
    <>
      {chips.map(chip => {
        const block = blocked?.get(parseAddress(chip).toLowerCase())
        return (
          <span
            key={chip}
            className={`${styles.addrChip} ${EMAIL_RE.test(chip) ? '' : styles.addrChipBad} ${block ? styles.addrChipBlocked : ''}`}
            title={block ? `Blocked: ${blockedReason(block)}${block.detail ? ` (${block.detail})` : ''}` : undefined}
          >
            {block && <span className={styles.addrChipFlag}>Blocked</span>}
            {chip}
            <button type="button" aria-label={`Remove ${chip}`} onClick={() => onChange(chips.filter(entry => entry !== chip))}>
              ×
            </button>
          </span>
        )
      })}
      <span className={styles.chipInputWrap}>
        <input
          value={text}
          ref={inputRef}
          placeholder={chips.length ? '' : placeholder}
          data-recipient-field
          autoComplete="vela-recipient"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
          onChange={event => onType(event.target.value)}
          onKeyDown={event => {
            if (suggestions.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault()
              setHighlight(current =>
                event.key === 'ArrowDown'
                  ? (current + 1) % suggestions.length
                  : (current - 1 + suggestions.length) % suggestions.length,
              )
            } else if (event.key === 'Enter' || event.key === ',' || event.key === 'Tab') {
              if (suggestions.length && event.key !== 'Tab') {
                event.preventDefault()
                addContact(suggestions[highlight].email)
              } else if (text.trim()) {
                event.preventDefault()
                commit(text)
              }
            } else if (event.key === 'Backspace' && !text && chips.length) {
              onChange(chips.slice(0, -1))
            } else if (event.key === 'Escape') {
              setSuggestions([])
            }
          }}
          onBlur={() => {
            window.setTimeout(() => setSuggestions([]), 150)
            commit(text)
          }}
        />
        {suggestions.length > 0 && (
          <div className={styles.suggestBox}>
            {suggestions.map((entry, index) => (
              <button
                type="button"
                key={entry.email}
                className={`${styles.suggestItem} ${index === highlight ? styles.suggestItemOn : ''}`}
                onMouseDown={event => {
                  event.preventDefault()
                  addContact(entry.email)
                }}
              >
                <span className={styles.suggestAvatar}>{(entry.name ?? entry.email)[0]?.toUpperCase()}</span>
                <span className={styles.suggestText}>
                  {entry.name && <span className={styles.suggestName}>{entry.name}</span>}
                  <span className={styles.suggestEmail}>{entry.email}</span>
                </span>
                {blocked?.has(entry.email.toLowerCase()) && <span className={styles.suggestBlocked}>Blocked</span>}
              </button>
            ))}
          </div>
        )}
      </span>
    </>
  )
}

const withoutChosen = (blocked: Map<string, BlockedEntry>, sendAnyway: string[] = []) =>
  sendAnyway.length ? new Map([...blocked].filter(([address]) => !sendAnyway.includes(address))) : blocked

const toggleAddress = (list: string[] = [], address: string) =>
  list.includes(address) ? list.filter(entry => entry !== address) : [...list, address]

const blockedHeadline = (refused: number, total: number) => {
  if (refused === 1) return 'This email will not be sent: a recipient is blocked'
  if (refused) return `This email will not be sent: ${refused} recipients are blocked`
  return total === 1 ? 'This email will be sent to a blocked address. It may bounce again.' : `This email will be sent to ${total} blocked addresses. It may bounce again.`
}

function BlockedNote({
  recipients,
  blocked,
  sendAnyway = [],
  isAdmin,
  onRemove,
  onToggleSendAnyway,
}: {
  recipients: string[]
  blocked: Map<string, BlockedEntry>
  sendAnyway?: string[]
  isAdmin: boolean
  onRemove: (address: string) => void
  onToggleSendAnyway: (address: string) => void
}) {
  const hits = [...new Set(recipients.map(chip => parseAddress(chip).toLowerCase()))]
    .map(address => blocked.get(address))
    .filter((entry): entry is BlockedEntry => Boolean(entry))
  if (!hits.length) return null
  const refused = hits.filter(entry => !sendAnyway.includes(entry.address)).length
  return (
    <div className={`${styles.blockedNote} ${refused ? '' : styles.blockedNoteChosen}`} role="alert">
      <span className={styles.blockedNoteIcon}>{ICONS.warn}</span>
      <div className={styles.blockedNoteBody}>
        <strong>{blockedHeadline(refused, hits.length)}</strong>
        {hits.map(entry => (
          <span key={entry.address} className={styles.blockedNoteRow}>
            <span className={styles.blockedNoteText}>{entry.address} · {blockedReason(entry)}</span>
            {(entry.reason !== 'manual' || isAdmin) && (
              <button type="button" onClick={() => onToggleSendAnyway(entry.address)}>
                {sendAnyway.includes(entry.address) ? 'Don’t send' : 'Send anyway'}
              </button>
            )}
            <button type="button" onClick={() => onRemove(entry.address)}>Remove</button>
          </span>
        ))}
      </div>
    </div>
  )
}

const withoutOrOnly = (ids: Set<string>, id: string, remove: boolean): Set<string> => {
  if (!remove) return new Set([id])
  const next = new Set(ids)
  next.delete(id)
  return next
}

const ICONS = {
  inbox: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6l3.5-7z"/></svg>,
  sent: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4 20-7z"/><path d="M22 2 11 13"/></svg>,
  scheduled: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>,
  info: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>,
  warn: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>,
  drafts: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>,
  refresh: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4-4"/></svg>,
  close: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>,
  copy: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>,
  check: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m20 6-11 11-5-5"/></svg>,
  reply: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 17 4 12l5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>,
  forward: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 17 5-5-5-5"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/></svg>,
  collapseAll: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/></svg>,
  expandAll: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>,
  forwardAll: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m17 17 5-5-5-5"/><path d="m12 17 5-5-5-5"/><path d="M2 18v-2a4 4 0 0 1 4-4h11"/></svg>,
  back: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>,
  attach: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m21.4 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>,
  replyAll: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m7 17-5-5 5-5"/><path d="m12 17-5-5 5-5"/><path d="M22 18v-2a4 4 0 0 0-4-4H7"/></svg>,
  star: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 15.09 8.26 22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14l-5-4.87 6.91-1.01L12 2z"/></svg>,
  archive: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/></svg>,
  trash: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>,
  unread: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 7l10 6 10-6"/><rect x="2" y="4" width="20" height="16" rx="2"/></svg>,
  print: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>,
  download: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>,
  image: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/></svg>,
  restore: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>,
  tag: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20.59 13.41 13.42 20.6a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.2"/></svg>,
  pencil: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>,
  pin: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5"/><path d="M9 10.8V4h6v6.8l2 3.2H7l2-3.2Z"/></svg>,
  menu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>,
  filter: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg>,
  settings: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>,
  sliders: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>,
  send: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>,
  snooze: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="13" r="8"/><path d="M11 9v4l2.5 1.6"/><path d="M16.5 2.5h4l-4 4h4"/></svg>,
  chevron: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>,
  bell: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>,
  bellOff: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M13.7 21a2 2 0 0 1-3.4 0"/><path d="M18.6 13A16.7 16.7 0 0 1 18 8a6 6 0 0 0-9.3-5"/><path d="M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="m2 2 20 20"/></svg>,
  eye: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>,
  eyeOff: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9.9 4.2A10.4 10.4 0 0 1 12 4c6.5 0 10 8 10 8a17.6 17.6 0 0 1-2.2 3.2"/><path d="M6.6 6.6C3.9 8.4 2 12 2 12s3.5 8 10 8c1.9 0 3.6-.6 5-1.5"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="m2 2 20 20"/></svg>,
  expand: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/></svg>,
  shrink: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="m14 10 7-7"/><path d="m3 21 7-7"/></svg>,
  minimise: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 18h14"/></svg>,
  users: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  install: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 7v7"/><path d="m9 11 3 3 3-3"/></svg>,
  play: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 4.5v15l13-7.5-13-7.5z"/></svg>,
  music: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>,
  file: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>,
  alert: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>,
  person: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
  palette: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="13.5" cy="6.5" r=".8"/><circle cx="17.5" cy="10.5" r=".8"/><circle cx="8.5" cy="7.5" r=".8"/><circle cx="6.5" cy="12.5" r=".8"/><path d="M12 2a10 10 0 0 0 0 20 2.5 2.5 0 0 0 2-4 2.5 2.5 0 0 1 2-4h2a4 4 0 0 0 4-4 10 10 0 0 0-10-8z"/></svg>,
  shield: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
  key: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 8.6-8.6"/><path d="m17 6 2.5 2.5"/><path d="m14.5 8.5 2.5 2.5"/></svg>,
}

const SETTINGS_TAB_ICONS: Record<SettingsTab, React.ReactNode> = {
  profile: ICONS.person,
  security: ICONS.shield,
  signature: ICONS.pencil,
  appearance: ICONS.palette,
  notifications: ICONS.bell,
  mail: ICONS.pencil,
  people: ICONS.users,
  blocked: ICONS.alert,
  app: ICONS.install,
}

const FOLDER_ICONS: Record<Folder, React.ReactNode> = {
  inbox: ICONS.inbox,
  starred: ICONS.star,
  snoozed: ICONS.snooze,
  sent: ICONS.sent,
  scheduled: ICONS.scheduled,
  drafts: ICONS.drafts,
  archived: ICONS.archive,
  spam: ICONS.warn,
  trash: ICONS.trash,
}

export default function DevMailPage() {
  const confirm = useConfirm()
  const promptFor = usePrompt()
  const [email, setEmail] = useState('')
  const shownFor = useRef('')
  // The page holds one person's mail, drafts and settings in dozens of places. Somebody else signing in starts it afresh.
  const enterMailbox = useCallback((signedInEmail: string) => {
    localStorage.setItem(LS_EMAIL_KEY, JSON.stringify(signedInEmail))
    forgetSavedInboxes(signedInEmail)
    if (shownFor.current && shownFor.current.toLowerCase() !== signedInEmail.toLowerCase()) {
      window.location.reload()
      return
    }
    shownFor.current = signedInEmail
    setEmail(signedInEmail)
    setIsLoggedIn(true)
  }, [])
  const [password, setPassword] = useState('')
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [checking, setChecking] = useState(true)
  const [loginError, setLoginError] = useState('')
  const [loginDetail, setLoginDetail] = useState('')
  const [loginDetailOpen, setLoginDetailOpen] = useState(false)
  const [loginBusy, setLoginBusy] = useState(false)
  const [secondStep, setSecondStep] = useState<SecondStep | null>(null)
  const [secondCode, setSecondCode] = useState('')
  const [resetMode, setResetMode] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [resetMessage, setResetMessage] = useState('')
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoverySaved, setRecoverySaved] = useState<{ address: string | null; verified: boolean }>({ address: null, verified: false })
  const [recoveryMsg, setRecoveryMsg] = useState('')
  const [recoveryBad, setRecoveryBad] = useState(false)
  const [recoveryBusy, setRecoveryBusy] = useState(false)
  const [recoveryConfirm, setRecoveryConfirm] = useState<IdentityMethods | null>(null)
  const [resetBusy, setResetBusy] = useState(false)
  const [humanKey, setHumanKey] = useState<string | null>(null)
  const [humanToken, setHumanToken] = useState('')
  const { pause: signinPaused, start: pauseSignin, end: endSigninPause, announcement: signinAnnouncement } = usePause('signin')
  const { pause: codePaused, start: pauseCode, end: endCodePause, announcement: codeAnnouncement } = usePause('code')
  const { pause: resetPaused, start: pauseReset, end: endResetPause, announcement: resetAnnouncement } = usePause('reset')
  const [resetAgainAt, setResetAgainAt] = useState<number | null>(null)
  const resendIn = useCountdown(secondStep?.resendAt ?? null)
  const [deepTarget, setDeepTarget] = useState<{ code: string | null; enrol: { challenge: string; sentTo: string } | null } | null>(null)
  const arrival = useRef<{
    link: DeepLink
    signin: Pick<SecondStep, 'challenge' | 'email' | 'methods' | 'emailHint'> | null
    enrol: { challenge: string; sentTo: string } | null
  } | null>(null)
  const resetAgainIn = useCountdown(resetAgainAt)
  const [humanRound, setHumanRound] = useState(0)
  const [showPassword, setShowPassword] = useState(false)
  const [loginDomain, setLoginDomain] = useState(DEFAULT_MAIL_DOMAIN)
  const [loginRaw, setLoginRaw] = useState('')
  const [domainOpen, setDomainOpen] = useState(false)
  const [addrCopied, setAddrCopied] = useState(false)

  const [folder, setFolder] = useState<Folder>('inbox')
  const [showFiltered, setShowFiltered] = useState(false)
  // The filter menu's Show choice, kept per folder. In the inbound folders it narrows the list
  // on the server, so it covers the whole mailbox rather than only what is already loaded.
  const [listShowByFolder, setListShowByFolder] = useState<Partial<Record<Folder, ListShow>>>({})
  const listShow = listShowByFolder[folder] ?? 'all'
  const setListShow = useCallback((show: ListShow) => setListShowByFolder(current => ({ ...current, [folder]: show })), [folder])
  const showFilteredRef = useRef(false)
  useEffect(() => { showFilteredRef.current = showFiltered }, [showFiltered])
  const [search, setSearch] = useState('')
  const [sentEmails, setSentEmails] = useState<SentEmail[]>([])
  // What is waiting to be sent lives here now, not at the provider: a delayed message is
  // held by this app, so the folder has to read the app's own queue to see it.
  const [queuedSends, setQueuedSends] = useState<SentEmail[]>([])
  const [inboxEmails, setInboxEmails] = useState<InboundEmail[]>([])
  // The server owns search and paging now; the client holds one page at a time
  // rather than the whole mailbox.
  const [inboxTotal, setInboxTotal] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [inboxCursor, setInboxCursor] = useState<string | null>(null)
  const [sentCursor, setSentCursor] = useState<string | null>(null)
  const inboxFetch = useRef<string | null>(null)
  type FolderTally = { inbox: number; unread: number; starred: number; archived: number; trashed: number; spam: number; snoozed: number }
  const [serverCounts, setServerCounts] = useState<(FolderTally & { conversations: FolderTally | null; filtered?: { total: number; unread: number } }) | null>(null)
  const [countsLoading, setCountsLoading] = useState(false)
  const [composeExpanded, setComposeExpanded] = useState(true)
  const [composeFull, setComposeFull] = useState(false)
  const [composeMinimised, setComposeMinimised] = useState(false)
  const [parkedComposes, setParkedComposes] = useState<ParkedCompose[]>([])
  const [activeSlot, setActiveSlot] = useState<number | null>(null)
  const composeRef = useRef<HTMLDivElement>(null)
  const pwSectionRef = useRef<HTMLDivElement | null>(null)
  const [pwHighlight, setPwHighlight] = useState(false)
  // A counter, not a boolean: asking twice in a row should scroll and flash again.
  const [pwFocusRequest, setPwFocusRequest] = useState(0)
  const listRef = useRef<HTMLDivElement | null>(null)
  const [events, setEvents] = useState<MailEvent[]>([])
  const [sentHistory, setSentHistory] = useState<Record<string, MailEvent[]>>({})
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailCache, setDetailCache] = useState<Record<string, SentDetail>>({})
  const [sentDetailFailed, setSentDetailFailed] = useState<ReadonlySet<string>>(() => new Set())
  const sentDetailLoads = useRef<Set<string>>(new Set())
  const sentDetailGaveUp = useRef<Set<string>>(new Set())
  const [showEmbedded, setShowEmbedded] = useState<Record<string, boolean>>({})
  const [inboundAttachments, setInboundAttachments] = useState<Record<string, DownloadAttachment[]>>({})
  const [attachmentsComplete, setAttachmentsComplete] = useState<Set<string>>(() => new Set())
  const [readerOpenMobile, setReaderOpenMobile] = useState(false)
  const [railOpen, setRailOpen] = useState(false)
  // Collapsed unless this browser has chosen otherwise, so the mail gets the width by default.
  // Below this width the reader covers the list, so there is genuinely something behind it.
  const [listHidden, setListHidden] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1100px)')
    const apply = () => setListHidden(media.matches)
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])
  // Below this the reader is the whole screen and a docked reply has nowhere to sit.
  const [isPhone, setIsPhone] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 720px)')
    const apply = () => setIsPhone(media.matches)
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])
  const [railCollapsed, setRailCollapsed] = useState(true)
  useEffect(() => {
    try {
      setRailCollapsed(localStorage.getItem(LS_RAIL_KEY) !== '0')
    } catch {}
  }, [])
  const [listWidth, setListWidth] = useState(LIST_W_DEFAULT)
  const [idleListWidth, setIdleListWidth] = useState<number | null>(null)
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(LS_LIST_W_KEY))
      if (saved >= LIST_W_MIN && saved <= LIST_W_MAX) setListWidth(saved)
      const savedIdle = Number(localStorage.getItem(LS_LIST_IDLE_W_KEY))
      if (savedIdle >= LIST_W_MIN) setIdleListWidth(savedIdle)
    } catch {}
  }, [])
  const [composeSize, setComposeSize] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_COMPOSE_SIZE_KEY) ?? 'null')
      if (saved?.width >= COMPOSE_MIN_W && saved?.height >= COMPOSE_MIN_H) setComposeSize({ width: saved.width, height: saved.height })
    } catch {}
  }, [])
  const startComposeResize = useCallback((event: React.PointerEvent<HTMLDivElement>, edges: { left: boolean; top: boolean }) => {
    const panel = event.currentTarget.parentElement
    if (!panel) return
    event.preventDefault()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const rect = panel.getBoundingClientRect()
    const scale = rect.width / panel.offsetWidth || 1
    let size = { width: Math.round(panel.offsetWidth), height: Math.round(panel.offsetHeight) }
    const move = (moveEvent: PointerEvent) => {
      size = {
        width: edges.left ? Math.max(COMPOSE_MIN_W, Math.round((rect.right - moveEvent.clientX) / scale)) : size.width,
        height: Math.max(composeFloor(panel, scale), edges.top ? Math.round((rect.bottom - moveEvent.clientY) / scale) : size.height),
      }
      setComposeSize(size)
    }
    const stop = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
      handle.removeEventListener('pointercancel', stop)
      try {
        localStorage.setItem(LS_COMPOSE_SIZE_KEY, JSON.stringify(size))
      } catch {}
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
  }, [])
  const resetComposeSize = useCallback(() => {
    setComposeSize(null)
    try {
      localStorage.removeItem(LS_COMPOSE_SIZE_KEY)
    } catch {}
  }, [])
  const listPaneRef = useRef<HTMLElement | null>(null)
  const listWidened = () => Boolean(listPaneRef.current?.closest(`.${styles.appListWide}`)) && window.matchMedia('(min-width: 1280px)').matches
  const startListResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const pane = listPaneRef.current
    if (!pane) return
    event.preventDefault()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const rect = pane.getBoundingClientRect()
    const idle = listWidened()
    const setWidth = idle ? setIdleListWidth : setListWidth
    const panesRight = pane.parentElement?.getBoundingClientRect().right ?? window.innerWidth
    const widest = idle ? Math.max(LIST_W_MAX, Math.round((panesRight - rect.left) * LIST_IDLE_SHARE)) : LIST_W_MAX
    let width = Math.round(rect.width)
    const move = (moveEvent: PointerEvent) => {
      width = Math.min(widest, Math.max(LIST_W_MIN, Math.round(moveEvent.clientX - rect.left)))
      setWidth(width)
    }
    const stop = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
      handle.removeEventListener('pointercancel', stop)
      try {
        localStorage.setItem(idle ? LS_LIST_IDLE_W_KEY : LS_LIST_W_KEY, String(width))
      } catch {}
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
  }, [])
  const toggleRail = useCallback(() => {
    setRailCollapsed(current => {
      try {
        localStorage.setItem(LS_RAIL_KEY, current ? '0' : '1')
      } catch {}
      return !current
    })
  }, [])
  const [hideForwarded] = useState(true)
  const [showRemote, setShowRemote] = useState(false)
  const [showFullHeaders, setShowFullHeaders] = useState(false)
  const [readerMode, setReaderMode] = useState<'preview' | 'plain' | 'html' | 'raw'>('preview')
  const [readerLayout, setReaderLayout] = useState<'list' | 'bubbles'>('list')
  const [attachBar, setAttachBar] = useState<'open' | 'collapsed' | 'closed'>('open')
  const attachBarRef = useRef<HTMLDivElement | null>(null)
  const actingBarRef = useRef<HTMLDivElement | null>(null)
  const [actingBarHeight, setActingBarHeight] = useState(0)
  // Ids marked read locally whose PATCH has not confirmed. A poll that lands in that
  // window would otherwise reinstate the server's stale unread flag.
  const pendingRead = useRef<Set<string>>(new Set())
  const [attachBarHeight, setAttachBarHeight] = useState(0)
  const [threadOrder, setThreadOrder] = useState<'newest' | 'oldest'>('newest')
  const [threadOpening, setThreadOpening] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchBoxRef = useRef<HTMLDivElement>(null)
  const [searchPick, setSearchPick] = useState(-1)
  const [threadExpanded, setThreadExpanded] = useState<Set<string>>(new Set())
  const [threadEverOpen, setThreadEverOpen] = useState<Set<string>>(new Set())
  const [threadCollapsedAll, setThreadCollapsedAll] = useState(false)
  const [quoteOpen, setQuoteOpen] = useState<Set<string>>(new Set())
  const [msgDetails, setMsgDetails] = useState<Set<string>>(new Set())
  const [linkVerdicts, setLinkVerdicts] = useState<Record<string, { verdict: LinkVerdict; reasons: string[] }>>({})
  const scanLinksRef = useRef<(urls: string[]) => void>(() => {})
  const [preview, setPreview] = useState<{ items: PreviewItem[]; index: number } | null>(null)
  const [labelMenuOpen, setLabelMenuOpen] = useState(false)
  const [selectedBulk, setSelectedBulk] = useState<Set<string>>(new Set())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile')
  const [pwCurrent, setPwCurrent] = useState('')
  const [pwReveal, setPwReveal] = useState(false)
  const [pwNext, setPwNext] = useState('')
  const [pwRepeat, setPwRepeat] = useState('')
  const [pwBusy, setPwBusy] = useState(false)
  const [pwMsg, setPwMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  // Dismissed for this session only: it should come back next sign-in while the
  // password is still the one the mailbox was created with.
  const [pwNoticeHidden, setPwNoticeHidden] = useState(false)
  const [twoStepNoticeHidden, setTwoStepNoticeHidden] = useState(false)
  const [notifyNoticeHidden, setNotifyNoticeHidden] = useState(true)
  useEffect(() => {
    try {
      if (Number(localStorage.getItem(NOTIFY_NOTICE_KEY) ?? 0) < Date.now()) setNotifyNoticeHidden(false)
    } catch {
      setNotifyNoticeHidden(false)
    }
  }, [])
  const dismissNotifyNotice = useCallback(() => {
    setNotifyNoticeHidden(true)
    try {
      localStorage.setItem(NOTIFY_NOTICE_KEY, String(Date.now() + NOTICE_SNOOZE_MS))
    } catch {}
  }, [])
  const passkeyDevice = usePasskeyDevice()
  const [passkeyAddRequest, setPasskeyAddRequest] = useState(0)
  const [passkeyNoticeHidden, setPasskeyNoticeHidden] = useState(true)
  useEffect(() => {
    try {
      if (Number(localStorage.getItem(PASSKEY_NOTICE_KEY) ?? 0) < Date.now()) setPasskeyNoticeHidden(false)
    } catch {
      setPasskeyNoticeHidden(false)
    }
  }, [])
  const dismissPasskeyNotice = useCallback(() => {
    setPasskeyNoticeHidden(true)
    try {
      localStorage.setItem(PASSKEY_NOTICE_KEY, String(Date.now() + NOTICE_SNOOZE_MS))
    } catch {}
  }, [])
  const [settings, setMailSettings] = useState<MailSettings>(DEFAULT_SETTINGS)
  const inboxFilters = useMemo(() => normalizeInboxFilters(settings.inboxFilters), [settings.inboxFilters])
  useEffect(() => {
    if (folder !== 'inbox') setShowFiltered(false)
  }, [folder])
  const tickerOn = (spot: TickerSpot) => settings.ticker?.[spot] ?? tickerDefault(spot)
  const messagesAlwaysOpen = settings.threadMessages === 'open'
  const { canInstall, installed, install, ios } = useInstall()
  const { permission: notifyPermission, request: requestNotifyPermission, announce } = useNotifications(
    settings.desktopNotifications,
  )

  const [themePref, setThemePref] = useState<ThemePref>('light')
  const [resolvedTheme, setResolvedTheme] = useState<ThemeBase>('light')
  const [accent, setAccent] = useState<string>(ACCENT_PRESETS[0].hex)
  const [themeCustom, setThemeCustom] = useState<ThemeCustom>({})
  // Hovering a swatch previews that whole theme — base, accent and surfaces — across the
  // entire app until the pointer leaves, so what you see is what applying would give you.
  const [themePreview, setThemePreview] = useState<{ base: ThemeBase; accent: string; vars: ThemeCustom } | null>(null)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const themeMenuTimer = useRef<number | undefined>(undefined)
  // Closing on a short delay (cancelled if the pointer comes back) means travelling from
  // the button down into the menu never dismisses it mid-journey.
  const openThemeMenu = useCallback(() => {
    window.clearTimeout(themeMenuTimer.current)
    setThemeMenuOpen(true)
  }, [])
  const closeThemeMenuSoon = useCallback(() => {
    window.clearTimeout(themeMenuTimer.current)
    themeMenuTimer.current = window.setTimeout(() => {
      setThemeMenuOpen(false)
      setThemePreview(null)
    }, 220)
  }, [])
  const [account, setAccount] = useState<MailAccountInfo | null>(null)
  const rememberPasskeyCount = useCallback((count: number) => {
    setAccount(current => (current ? { ...current, passkeys: count } : current))
  }, [])
  const [switchedTo, setSwitchedTo] = useState<string | null>(null)
  const [mailbox, setMailbox] = useState<string>('all')
  // Starts true so the very first fetch shows skeletons instead of the empty state.
  const [mailboxLoading, setMailboxLoading] = useState(true)
  const [mailboxStale, setMailboxStale] = useState(false)
  const lastRefreshAt = useRef(0)
  const [searching, setSearching] = useState(false)
  // A swallowed fetch error used to render as an empty inbox, which reads as "no mail"
  // rather than "we could not reach the server".
  const [loadError, setLoadError] = useState<string | null>(null)
  const mailboxFirstRun = useRef(true)
  const [filesOpen, setFilesOpen] = useState(false)
  const [shares, setShares] = useState<ShareLink[]>([])
  const [shareDraft, setShareDraft] = useState<LibraryFile | null>(null)
  const [shareLink, setShareLink] = useState<LinkSettingsValue>(() => defaultLinkSettings('', 7))
  const [shareBusy, setShareBusy] = useState(false)
  const [shareResult, setShareResult] = useState<string | null>(null)
  const [filesMsg, setFilesMsg] = useState('')
  const [accessors, setAccessors] = useState<Accessor[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [inviteRole, setInviteRole] = useState<'admin' | 'member'>('member')
  const [inviteHandle, setInviteHandle] = useState('')
  const [addressDomain, setAddressDomain] = useState(CLIENT_BRAND.domain)
  const [addressDomains, setAddressDomains] = useState<string[]>([])
  const [inviteDomain, setInviteDomain] = useState('')
  const [renameTarget, setRenameTarget] = useState<string | null>(null)
  const [renameHandle, setRenameHandle] = useState('')
  const [renameDomain, setRenameDomain] = useState('')
  const [inviteBusy, setInviteBusy] = useState(false)
  const [accessorsMsg, setAccessorsMsg] = useState('')
  const [accessorsBad, setAccessorsBad] = useState(false)
  const isAdmin = account?.role === 'admin'

  const [composeOpen, setComposeOpen] = useState(false)
  const [compose, setCompose] = useState<ComposeData>(EMPTY_COMPOSE)
  const [showCcBcc, setShowCcBcc] = useState(false)
  const [ccAuto, setCcAuto] = useState(false)
  const ccRowsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!showCcBcc || !ccAuto) return
    const timer = window.setTimeout(() => {
      setCcAuto(false)
      if (!ccRowsRef.current?.contains(document.activeElement)) setShowCcBcc(false)
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [showCcBcc, ccAuto])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [attachmentsLoading, setAttachmentsLoading] = useState(false)
  const [linkEdit, setLinkEdit] = useState<LinkEdit | null>(null)
  const [attachExpanded, setAttachExpanded] = useState<string | null>(null)
  const [attachCopied, setAttachCopied] = useState<{ uid: string; ok: boolean } | null>(null)
  const previewUrls = useRef<string[]>([])
  useEffect(() => {
    const urls = previewUrls.current
    return () => urls.forEach(url => URL.revokeObjectURL(url))
  }, [])
  // 'armed' = a file is loose over the window, 'over' = it's above the drop target.
  const [dragState, setDragState] = useState<'idle' | 'armed' | 'over'>('idle')
  const dragDepth = useRef(0)
  const [sending, setSending] = useState(false)
  const [composeFailure, setComposeFailure] = useState({ text: '', tick: 0 })
  const composeError = composeFailure.text
  const setComposeError = useCallback(
    (text: string) => setComposeFailure(current => ({ text, tick: text ? current.tick + 1 : current.tick })),
    [],
  )
  const [draftId, setDraftId] = useState<string | null>(null)
  const [draftMailbox, setDraftMailbox] = useState<string | undefined>(undefined)
  const [quickReply, setQuickReply] = useState('')
  const [replyFailure, setReplyFailure] = useState({ text: '', tick: 0 })
  const replyError = replyFailure.text
  const setReplyError = useCallback(
    (text: string) => setReplyFailure(current => ({ text, tick: text ? current.tick + 1 : current.tick })),
    [],
  )
  // Collapsed by default: the signature is long, and the composer is for the message.
  const [sigExpanded, setSigExpanded] = useState(false)
  const [sigPreviewOpen, setSigPreviewOpen] = useState(false)
  /** Clicking the folded signature opens it, unless the click was on a link inside it. */
  const expandSignatureFromBody = useCallback((event: React.MouseEvent<HTMLElement>) => {
    if (sigExpanded) return
    if ((event.target as HTMLElement).closest('a')) return
    setSigExpanded(true)
  }, [sigExpanded])

  const toggleSignature = useCallback(() => setSigExpanded(open => !open), [])
  const signatureFollowed = useRef(false)
  useEffect(() => {
    const opened = sigExpanded && !signatureFollowed.current
    signatureFollowed.current = sigExpanded
    const signature = composeRef.current?.querySelector<HTMLElement>(`.${styles.composeSignature}`)
    if (opened && signature) followInCompose(signature, SIGNATURE_GROW_MS)
  }, [sigExpanded])

  useLayoutEffect(() => {
    if (!composeOpen || composeMinimised || composeExpanded || composeFull || isPhone || !composeSize) return
    let frame = 0
    let tries = 0
    const check = () => {
      const panel = composeRef.current
      if (!panel?.querySelector(`.${styles.rteContent}`)) {
        if (tries++ < 60) frame = requestAnimationFrame(check)
        return
      }
      const floor = composeFloor(panel, panel.getBoundingClientRect().height / panel.offsetHeight || 1)
      if (composeSize.height < floor) setComposeSize({ ...composeSize, height: floor })
    }
    check()
    return () => cancelAnimationFrame(frame)
  }, [composeOpen, composeMinimised, composeExpanded, composeFull, isPhone, composeSize, compose.quoteHtml, compose.useSignature, attachments.length])

  const [quickSending, setQuickSending] = useState(false)
  const [replyMode, setReplyMode] = useState<ReplyMode>('write')
  const [replySig, setReplySig] = useState(true)
  const [replyHtml, setReplyHtml] = useState('')
  const [replyHtmlDirty, setReplyHtmlDirty] = useState(false)
  const [replyToList, setReplyToList] = useState<string[]>([])
  const [replyCc, setReplyCc] = useState<string[]>([])
  const [replyInline, setReplyInline] = useState<InlinePart[]>([])
  const [replyBcc, setReplyBcc] = useState<string[]>([])
  const [replySendAnyway, setReplySendAnyway] = useState<string[]>([])
  const toggleReplySendAnyway = (address: string) => {
    setReplyError('')
    setReplySendAnyway(list => toggleAddress(list, address))
  }
  // Once the recipients have been touched they are the writer's, including when emptied.
  const [replyRecipsEdited, setReplyRecipsEdited] = useState(false)
  const [replyBar, setReplyBar] = useState<null | 'reply' | 'all' | 'forward'>(null)
  const [replyFrom, setReplyFrom] = useState<{ id: string; address: string } | null>(null)
  const quickReplyRef = useRef<HTMLTextAreaElement>(null)
  const [replyRich, setReplyRich] = useState('')
  const [phoneRecipsOpen, setPhoneRecipsOpen] = useState(false)
  const phoneEditorRef = useRef<Editor | null>(null)
  const keepPhoneEditor = useCallback((editor: Editor | null) => {
    phoneEditorRef.current = editor
  }, [])
  useEffect(() => {
    if (!replyBar) return
    const focus = () => quickReplyRef.current?.focus({ preventScroll: true })
    const frame = requestAnimationFrame(focus)
    const settled = window.setTimeout(focus, 280)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settled)
    }
  }, [replyBar])
  useEffect(() => {
    setQuickReply('')
    setReplyRich('')
    setPhoneRecipsOpen(false)
    setReplyMode('write')
    setReplySig(true)
    setReplyHtml('')
    setReplyHtmlDirty(false)
    setReplyToList([])
    setReplyCc([])
    setReplyBcc([])
    setReplySendAnyway([])
    setReplyRecipsEdited(false)
    setReplyInline([])
    setReplyBar(null)
  }, [selectedId])
  // Grow the reply box to fit its content; the CSS max-height caps it (8 lines) and scrolls past it.
  useEffect(() => {
    const field = quickReplyRef.current
    if (!field || replyMode !== 'write') return
    field.style.height = 'auto'
    field.style.height = `${field.scrollHeight}px`
  }, [quickReply, replyMode])

  const [undo, setUndo] = useState<{ id: string; sendAt: number; snapshot: ComposeData; attachments: Attachment[] } | null>(null)
  const [sentFlash, setSentFlash] = useState('')
  const [lastUndo, setLastUndo] = useState<{ label: string; revert: () => void; toast: boolean } | null>(null)
  const undoingRef = useRef(false)
  const rememberUndo = useCallback((label: string, revert: () => void, toast = true) => {
    if (undoingRef.current) return
    setLastUndo({ label, revert, toast })
  }, [])
  useEffect(() => {
    if (!lastUndo?.toast) return
    const timer = window.setTimeout(() => setLastUndo(current => (current === lastUndo ? { ...current, toast: false } : current)), 8000)
    return () => window.clearTimeout(timer)
  }, [lastUndo])
  const [now, setNow] = useState(() => Date.now())

  const fileRef = useRef<HTMLInputElement>(null)
  // The composer's own input is unmounted while the composer is closed, so the reply
  // tray keeps one of its own rather than reaching for a ref that is null.
  const replyFileRef = useRef<HTMLInputElement>(null)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const apiHeaders = useCallback((): Record<string, string> => ({ 'Content-Type': 'application/json' }), [])
  const loadSentDetail = useCallback(
    (id: string, retry = false) => {
      if (sentDetailLoads.current.has(id) || (sentDetailGaveUp.current.has(id) && !retry)) return
      sentDetailLoads.current.add(id)
      fetch(`/api/mail/emails/${encodeURIComponent(id)}`, { headers: apiHeaders() })
        .then(response => response.json())
        .then(data => {
          if (!data?.ok) throw new Error(String(data?.error ?? 'Not found'))
          sentDetailGaveUp.current.delete(id)
          setSentDetailFailed(current => (current.has(id) ? new Set([...current].filter(entry => entry !== id)) : current))
          setDetailCache(cache => (cache[data.email.id] ? cache : { ...cache, [data.email.id]: data.email }))
        })
        .catch(() => {
          sentDetailGaveUp.current.add(id)
          setSentDetailFailed(current => (current.has(id) ? current : new Set(current).add(id)))
        })
        .finally(() => sentDetailLoads.current.delete(id))
    },
    [apiHeaders],
  )
  const [mailboxes, setMailboxes] = useState<{ address: string; name: string }[]>([])
  const [mailboxAll, setMailboxAll] = useState(false)

  useEffect(() => {
    if (!isLoggedIn) return
    let live = true
    fetch('/api/mail/mailboxes', { headers: apiHeaders() })
      .then(response => response.json())
      .then(data => {
        if (!live || !data?.ok) return
        setMailboxAll(Boolean(data.all))
        setMailboxes(Array.isArray(data.mailboxes) ? data.mailboxes : [])
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [isLoggedIn, apiHeaders])

  const mailboxQuery = mailboxAll && mailbox !== 'all' ? `?mailbox=${encodeURIComponent(mailbox)}` : ''
  const threadScope = mailboxAll ? mailbox : undefined

  useEffect(() => {
    if (!isLoggedIn) return
    let live = true
    fetchStash('draft', apiHeaders(), mailboxAll && mailbox !== 'all' ? mailbox : undefined).then(items => {
      if (!live) return
      setDrafts(items.map(toDraft))
    })
    return () => {
      live = false
    }
  }, [isLoggedIn, apiHeaders, mailboxAll, mailbox])

  const mailboxOptions = useMemo(
    () => [
      { value: 'all', label: 'All mail', hint: 'every mailbox', icon: MAILBOX_GLYPH.all },
      ...mailboxes.map(entry => ({
        value: entry.address,
        label: entry.name,
        hint: entry.address,
        icon: MAILBOX_GLYPH[productOf(entry.address)],
      })),
    ],
    [mailboxes],
  )

  const [blockedList, setBlockedList] = useState<BlockedEntry[]>([])
  const blockedMap = useMemo(() => new Map(blockedList.map(entry => [entry.address, entry])), [blockedList])
  const [blockInput, setBlockInput] = useState('')
  const [blockMsg, setBlockMsg] = useState<{ text: string; bad: boolean } | null>(null)
  const loadBlocked = useCallback(async () => {
    const data = await fetch('/api/mail/blocked', { headers: apiHeaders() }).then(response => response.json()).catch(() => null)
    if (data?.ok) setBlockedList(data.blocked)
  }, [apiHeaders])
  useEffect(() => {
    if (isLoggedIn) void loadBlocked()
  }, [isLoggedIn, loadBlocked])
  const mergeBlocked = useCallback((entries?: BlockedEntry[]) => {
    if (!entries?.length) return
    setBlockedList(current => [...entries, ...current.filter(entry => !entries.some(fresh => fresh.address === entry.address))])
  }, [])
  const changeBlocked = async (method: 'POST' | 'DELETE', address: string) => {
    setBlockMsg(null)
    const data = await fetch('/api/mail/blocked', {
      method,
      headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
    }).then(response => response.json()).catch(() => null)
    if (!data?.ok) {
      setBlockMsg({ text: data?.error ?? 'Could not reach the server.', bad: true })
      return
    }
    setBlockedList(data.blocked)
    if (method === 'POST') setBlockInput('')
    setBlockMsg({ text: data.warning ?? (method === 'POST' ? `${address.trim().toLowerCase()} is blocked.` : `${address} is unblocked.`), bad: Boolean(data.warning) })
  }

  const [threadLists, setThreadLists] = useState<Record<string, ThreadList>>({})
  const [priorityIds, setPriorityIds] = useState<Set<string>>(() => new Set())
  const [threadsResolvedKey, setThreadsResolvedKey] = useState<string | null>(null)
  const threadFolder = folder === 'inbox' && showFiltered ? 'filtered' : folder === 'archived' ? 'archive' : folder === 'trash' ? 'trash' : folder === 'starred' ? 'starred' : folder === 'snoozed' ? 'snoozed' : folder === 'spam' ? 'spam' : 'inbox'
  const threadsFetch = useRef<string | null>(null)
  const threadsConfirmed = useRef(new Set<string>())
  const THREAD_PAGE = 500
  const SENT_PAGE = 100
  // The key carries the mailbox as well as the folder: switching tabs has to refetch, and
  // the guard would otherwise treat the other mailbox's list as already loaded.
  const threadShow: ListShow = folder === 'sent' || folder === 'scheduled' || folder === 'drafts' ? 'all' : listShow
  const threadKey = `${mailboxQuery}|${threadFolder}|${threadShow}`
  const threads = threadLists[threadKey]?.rows ?? NO_THREADS
  const threadsCursor = threadLists[threadKey]?.cursor ?? null
  const threadsResolved = threadsResolvedKey === threadKey
  const setThreads = useCallback((update: (rows: ConversationRow[]) => ConversationRow[]) => {
    setThreadLists(lists => Object.fromEntries(Object.entries(lists).map(([key, list]) => [key, { ...list, rows: update(list.rows) }])))
  }, [])
  const moveThread = useCallback((threadId: string, change: (thread: ConversationRow) => ConversationRow) => {
    setThreadLists(lists => Object.fromEntries(Object.entries(lists).map(([key, list]) => [key, {
      ...list,
      rows: key === threadKey
        ? list.rows.filter(thread => thread.threadId !== threadId)
        : list.rows.map(thread => (thread.threadId === threadId ? change(thread) : thread)),
    }])))
  }, [threadKey])

  useEffect(() => {
    setThreadsResolvedKey(null)
    threadsFetch.current = null
    setInboxEmails([])
    setServerCounts(null)
  }, [mailboxQuery])
  const loadThreads = useCallback(async () => {
    if (!isLoggedIn) return
    if (threadsFetch.current === threadKey) return
    const requestKey = threadKey
    threadsFetch.current = requestKey
    try {
      const params = new URLSearchParams(mailboxQuery.replace(/^\?/, ''))
      params.set('folder', threadFolder)
      params.set('limit', String(THREAD_PAGE))
      const priorityParams = new URLSearchParams(params)
      if (threadShow !== 'all') params.set('show', threadShow)
      priorityParams.set('folder', 'priority')
      priorityParams.set('limit', '50')
      const [data, priorityData] = await Promise.all([
        fetch(`/api/mail/threads?${params.toString()}`, { headers: apiHeaders() }).then(response => response.json()).catch(() => null),
        threadFolder === 'inbox'
          ? fetch(`/api/mail/threads?${priorityParams.toString()}`, { headers: apiHeaders() }).then(response => response.json()).catch(() => null)
          : null,
      ])
      // Priority conversations are unread by definition; under Has attachments only those with files stay.
      const pinned = priorityData?.ok && Array.isArray(priorityData.threads)
        ? (priorityData.threads as ConversationRow[]).filter(thread => threadShow !== 'attachments' || thread.attachCount > 0)
        : null
      if (pinned) setPriorityIds(new Set(pinned.map(thread => thread.threadId)))
      if (data?.ok && Array.isArray(data.threads)) {
        const listed = data.threads as ConversationRow[]
        const listedIds = new Set(listed.map(entry => entry.threadId))
        // A rule can hold priority mail out of the inbox page, and old mail sits past it.
        const fresh = [...listed, ...(pinned ?? []).filter(entry => !listedIds.has(entry.threadId))]
        const nextCursor: string | null = data.nextCursor ?? null
        const replace = !threadsConfirmed.current.has(requestKey) || !nextCursor
        threadsConfirmed.current.add(requestKey)
        const pageEnd = listed.length ? listed[listed.length - 1].latestAt : ''
        setThreadLists(lists => {
          const current = lists[requestKey]
          if (replace || !current?.rows.length) return { ...lists, [requestKey]: { rows: fresh, cursor: nextCursor } }
          const freshIds = new Set(fresh.map(entry => entry.threadId))
          // Rows inside the page the server just sent that it no longer lists have left this folder.
          const deeper = current.rows.filter(entry => !freshIds.has(entry.threadId) && entry.latestAt < pageEnd)
          return { ...lists, [requestKey]: { rows: [...fresh, ...deeper], cursor: current.cursor ?? nextCursor } }
        })
      }
    } catch {
    } finally {
      if (threadsFetch.current === requestKey) threadsFetch.current = null
      setThreadsResolvedKey(requestKey)
    }
  }, [isLoggedIn, threadFolder, threadKey, threadShow, mailboxQuery, apiHeaders])

  const threadPageInFlight = useRef(false)
  const loadMoreThreads = useCallback(async () => {
    if (!threadsCursor || threadPageInFlight.current) return
    threadPageInFlight.current = true
    setLoadingMore(true)
    const requestKey = threadKey
    try {
      const moreParams = new URLSearchParams(mailboxQuery.replace(/^\?/, ''))
      moreParams.set('folder', threadFolder)
      moreParams.set('limit', String(THREAD_PAGE))
      moreParams.set('cursor', threadsCursor)
      if (threadShow !== 'all') moreParams.set('show', threadShow)
      const response = await fetch(`/api/mail/threads?${moreParams.toString()}`, { headers: apiHeaders() })
      const data = await response.json().catch(() => null)
      if (!data?.ok || !Array.isArray(data.threads)) return
      const fresh = data.threads as ConversationRow[]
      setThreadLists(lists => {
        const current = lists[requestKey]?.rows ?? []
        const seen = new Set(current.map(entry => entry.threadId))
        return { ...lists, [requestKey]: { rows: [...current, ...fresh.filter(entry => !seen.has(entry.threadId))], cursor: data.nextCursor ?? null } }
      })
    } catch {
    } finally {
      threadPageInFlight.current = false
      setLoadingMore(false)
    }
  }, [threadsCursor, threadKey, threadFolder, threadShow, mailboxQuery, apiHeaders])

  useEffect(() => {
    setThreadsResolvedKey(null)
    void loadThreads()
  }, [loadThreads])

  useEffect(() => {
    const saved = localStorage.getItem(LS_EMAIL_KEY) ? (JSON.parse(localStorage.getItem(LS_EMAIL_KEY)!) as string) : ''
    setEmail(saved)
    const savedDomain = localStorage.getItem(LS_DOMAIN_KEY)
    const [savedLocal, savedAt] = saved.split('@')
    const ownDomain = savedAt ? LOGIN_DOMAINS.includes(savedAt.toLowerCase()) : false
    setLoginRaw(savedAt && !ownDomain && LOGIN_DOMAINS.length > 1 ? saved : savedLocal)
    if (savedAt && ownDomain) setLoginDomain(savedAt.toLowerCase())
    else if (!savedAt && savedDomain && LOGIN_DOMAINS.includes(savedDomain)) setLoginDomain(savedDomain)
    // A saved address means this browser was signed in before. Draw the mailbox now on
    // that assumption and let the session check correct it: waiting for the check first
    // held even the cached list behind a round trip, on every single visit.
    if (saved) {
      shownFor.current = saved
      setIsLoggedIn(true)
      setChecking(false)
    }
    // Earlier builds kept the plaintext password here. Drop it on sight.
    localStorage.removeItem(LS_PASSWORD_KEY)
    if (!arrival.current) {
      const arrivedBy = readDeepLink(window.location.pathname, window.location.search)
      if (arrivedBy) {
        arrival.current = {
          link: arrivedBy,
          signin: readPending<Pick<SecondStep, 'challenge' | 'email' | 'methods' | 'emailHint'>>(LS_PENDING_SIGNIN_KEY),
          enrol: readPending<{ challenge: string; sentTo: string }>(LS_PENDING_ENROL_KEY),
        }
      }
    }
    if (arrival.current) {
      const { link } = arrival.current
      window.history.replaceState(null, '', '/mail')
      if (link.email) {
        const [linkLocal, linkDomain] = link.email.split('@')
        setEmail(link.email)
        if (LOGIN_DOMAINS.includes(linkDomain)) {
          setLoginRaw(linkLocal)
          setLoginDomain(linkDomain)
        } else {
          setLoginRaw(link.email)
        }
      }
      if (link.target === 'signin') {
        const pending = arrival.current.signin
        if (pending?.methods?.includes('email')) {
          setSecondStep({ ...pending, method: 'email', emailSent: true, resendAt: null, throttled: false })
          if (link.code) setSecondCode(spacedCode(link.code))
        }
      } else {
        if (link.target === 'forgot') setResetMode(true)
        setDeepTarget({ code: link.code, enrol: link.target === 'security' ? arrival.current.enrol : null })
      }
    }
    const storedTheme = localStorage.getItem(LS_THEME_KEY)
    if (storedTheme === 'light' || storedTheme === 'dim' || storedTheme === 'dark' || storedTheme === 'system') setThemePref(storedTheme)
    const storedAccent = localStorage.getItem(LS_ACCENT_KEY)
    if (storedAccent && hexToHsl(storedAccent)) setAccent(storedAccent)
    try {
      const storedCustom = localStorage.getItem(LS_THEME_CUSTOM_KEY)
      if (storedCustom) setThemeCustom(JSON.parse(storedCustom) as ThemeCustom)
    } catch {}
    const storedLayout = localStorage.getItem(LS_LAYOUT_KEY)
    if (storedLayout === 'list' || storedLayout === 'bubbles') setReaderLayout(storedLayout)
    // Read before the account's settings arrive, so the interface does not resize under
    // the reader a second after it opens.
    const storedScale = Number(localStorage.getItem(LS_SCALE_KEY))
    if (storedScale >= SCALE_MIN && storedScale <= SCALE_MAX) {
      setMailSettings(current => ({ ...current, uiScale: storedScale }))
    }
  }, [])

  // The signature the firm maintains, which everyone without one of their own sends under.
  const [companySignature, setCompanySignature] = useState('')
  const [companySignatureEdited, setCompanySignatureEdited] = useState(false)
  const [companyLogo, setCompanyLogo] = useState('')
  const [signatureTab, setSignatureTab] = useState<'personal' | 'company'>('personal')
  const [prefsLoaded, setPrefsLoaded] = useState(false)
  const [templates, setTemplates] = useState<MailTemplate[]>([])
  const [companyWords, setCompanyWords] = useState<string[]>([])
  useEffect(() => {
    if (!isLoggedIn || !prefsLoaded) return
    const timer = window.setTimeout(() => {
      setMailSettings(current => {
        const prefs = { theme: themePref, accent, themeCustom, layout: readerLayout }
        if (JSON.stringify(current.prefs ?? {}) === JSON.stringify(prefs)) return current
        const next = { ...current, prefs }
        void fetch('/api/mail/settings', { method: 'PUT', headers: apiHeaders(), body: JSON.stringify(next) }).catch(() => {})
        return next
      })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [isLoggedIn, prefsLoaded, themePref, accent, themeCustom, readerLayout, apiHeaders])

  const [windowSize, setWindowSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const measure = () => setWindowSize({ width: window.innerWidth, height: window.innerHeight })
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const chosenScale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(settings.uiScale || 100)))
  const appliedScale = fittedScale(chosenScale, windowSize.width, windowSize.height)

  useEffect(() => {
    // zoom rather than a font size: every measurement in this interface is in pixels, and
    // scaling only the type would leave the type in boxes that no longer fit it.
    document.documentElement.style.zoom = appliedScale === 100 ? '' : `${appliedScale}%`
    // A zoomed page still measures the window in unzoomed units, so every full-window
    // height or width is divided back down by this, or it overshoots the screen by the scale.
    document.documentElement.style.setProperty('--ui-zoom', String(appliedScale / 100))
  }, [appliedScale])

  useEffect(() => {
    try {
      localStorage.setItem(LS_SCALE_KEY, String(chosenScale))
    } catch {}
  }, [chosenScale])

  const chooseLayout = useCallback((layout: 'list' | 'bubbles') => {
    setReaderLayout(layout)
    localStorage.setItem(LS_LAYOUT_KEY, layout)
  }, [])

  // Resolve 'system' against the device theme and keep it live if the OS theme flips.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => setResolvedTheme(themePref === 'system' ? (media.matches ? 'dark' : 'light') : themePref)
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [themePref])

  const cycleTheme = useCallback(() => {
    setThemePref(prev => {
      const order: ThemePref[] = ['system', 'light', 'dim', 'dark']
      const next = order[(order.indexOf(prev) + 1) % order.length]
      localStorage.setItem(LS_THEME_KEY, next)
      return next
    })
  }, [])

  const chooseTheme = useCallback((pref: ThemePref) => {
    setThemePref(pref)
    localStorage.setItem(LS_THEME_KEY, pref)
  }, [])

  const chooseAccent = useCallback((hex: string) => {
    setAccent(hex)
    localStorage.setItem(LS_ACCENT_KEY, hex)
  }, [])

  const setThemeField = useCallback((key: string, value: string | null) => {
    setThemeCustom(current => {
      const next = { ...current }
      if (value) next[key] = value
      else delete next[key]
      localStorage.setItem(LS_THEME_CUSTOM_KEY, JSON.stringify(next))
      return next
    })
  }, [])

  const applyPreset = useCallback((key: string) => {
    const preset = THEME_PRESETS.find(entry => entry.key === key)
    if (!preset) return
    // Drop any hover preview so the applied preset's own surfaces show immediately.
    setThemePreview(null)
    setThemePref(preset.base)
    localStorage.setItem(LS_THEME_KEY, preset.base)
    setAccent(preset.accent)
    localStorage.setItem(LS_ACCENT_KEY, preset.accent)
    setThemeCustom(preset.vars)
    localStorage.setItem(LS_THEME_CUSTOM_KEY, JSON.stringify(preset.vars))
  }, [])

  const resetTheme = useCallback(() => {
    setThemeCustom({})
    localStorage.removeItem(LS_THEME_CUSTOM_KEY)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const attemptLogin = useCallback(
    async (candidateEmail: string, candidatePassword: string, silent: boolean) => {
      if (!silent) {
        setLoginBusy(true)
        setLoginDetail('')
      }
      try {
        const response = await fetch('/api/mail/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: candidateEmail, password: candidatePassword, turnstile: humanToken }),
        })
        setHumanRound(round => round + 1)
        setHumanToken('')
        const raw = await response.text()
        let data: { ok?: boolean; error?: string; twoFactor?: boolean; challenge?: string; methods?: SecondStep['methods']; emailHint?: string | null } = {}
        try {
          data = JSON.parse(raw)
        } catch {}
        if (data.ok) {
          enterMailbox(candidateEmail)
        } else if (data.twoFactor && data.challenge && data.methods?.length) {
          if (!silent) {
            setSecondCode('')
            setSecondStep({
              challenge: data.challenge,
              email: candidateEmail,
              methods: data.methods,
              method: data.methods[0],
              emailHint: data.emailHint ?? null,
              emailSent: false,
              resendAt: null,
              throttled: false,
            })
          }
        } else if (response.status === 429 && !silent) {
          setLoginError('')
          pauseSignin(readPause(429, response.headers.get('retry-after'), data)!)
        } else if (!silent) {
          // Say what actually happened — a 500 is not a wrong password.
          if (response.status === 401 || response.status === 403) {
            setLoginError('That email and password don’t match an account.')
          } else if (response.status >= 500) {
            setLoginError('The mail server hit an error. This is usually temporary — try again.')
          } else if (response.status === 429) {
            setLoginError('Too many attempts. Wait a moment and try again.')
          } else {
            setLoginError('Sign-in failed.')
          }
          setLoginDetail(`HTTP ${response.status} ${response.statusText || ''}`.trim() + (data.error ? ` · ${data.error}` : raw ? ` · ${raw.slice(0, 200)}` : ''))
        }
      } catch (err) {
        if (!silent) {
          setLoginError('Couldn’t reach the server. Check your connection and try again.')
          setLoginDetail(err instanceof Error ? err.message : String(err))
        }
      } finally {
        setChecking(false)
        setLoginBusy(false)
      }
    },
    [humanToken, pauseSignin, enterMailbox],
  )

  useEffect(() => {
    void fetch('/api/mail/login')
      .then(response => (response.ok ? response.json() : null))
      .then(data => setHumanKey(typeof data?.turnstile === 'string' ? data.turnstile : null))
      .catch(() => {})
  }, [])

  useEffect(() => {
    writePending(LS_PENDING_SIGNIN_KEY, secondStep ? { challenge: secondStep.challenge, email: secondStep.email, methods: secondStep.methods, emailHint: secondStep.emailHint } : null)
  }, [secondStep])

  const secondStepFailed = useCallback((data: { error?: string; expired?: boolean } | null, fallback: string) => {
    setLoginError(data?.error ?? fallback)
    if (data?.expired) {
      setSecondStep(null)
      setPassword('')
    }
  }, [])

  const sendLoginEmailCode = useCallback(async () => {
    if (!secondStep) return
    setLoginBusy(true)
    setLoginError('')
    try {
      const response = await fetch('/api/mail/login/email-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge: secondStep.challenge }),
      })
      const data = await response.json().catch(() => null)
      const paused = readPause(response.status, response.headers.get('retry-after'), data)
      if (paused) pauseCode(paused)
      else if (data?.ok) {
        setSecondStep(current => (current
          ? { ...current, method: 'email', emailSent: true, emailHint: data.sentTo ?? current.emailHint, resendAt: readThrottle(data), throttled: data.throttled === true }
          : current))
      } else secondStepFailed(data, 'The code could not be sent. Try again.')
    } catch {
      setLoginError('Couldn’t reach the server. Check your connection and try again.')
    } finally {
      setLoginBusy(false)
    }
  }, [secondStep, secondStepFailed, pauseCode])

  const autoSentChallengeRef = useRef('')
  useEffect(() => {
    if (!secondStep || secondStep.method !== 'email' || secondStep.emailSent) return
    if (autoSentChallengeRef.current === secondStep.challenge) return
    autoSentChallengeRef.current = secondStep.challenge
    void sendLoginEmailCode()
  }, [secondStep, sendLoginEmailCode])

  const finishSecondStep = useCallback(async () => {
    if (!secondStep) return
    setLoginBusy(true)
    setLoginError('')
    try {
      const response = await fetch('/api/mail/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge: secondStep.challenge, method: secondStep.method, code: secondCode }),
      })
      const data = await response.json().catch(() => null)
      const paused = readPause(response.status, response.headers.get('retry-after'), data)
      if (paused) {
        pauseCode(paused)
      } else if (data?.ok) {
        setSecondStep(null)
        setSecondCode('')
        setPassword('')
        enterMailbox(secondStep.email)
      } else {
        secondStepFailed(data, 'That code is not right. Check it and try again.')
      }
    } catch {
      setLoginError('Couldn’t reach the server. Check your connection and try again.')
    } finally {
      setLoginBusy(false)
    }
  }, [secondStep, secondCode, secondStepFailed, pauseCode, enterMailbox])

  // Staying signed in is the session cookie's job now, so the check is "does the cookie
  // still work", not "replay the password we saved".
  useEffect(() => {
    let live = true
    fetch('/api/mail/me')
      .then(response => (response.ok ? response.json() : null))
      .then(data => {
        if (!live) return
        if (data?.ok) {
          if (data.email) enterMailbox(data.email)
          else setIsLoggedIn(true)
        } else {
          // The optimistic paint above assumed the session was alive; it was not.
          forgetSavedInboxes()
          setIsLoggedIn(false)
        }
      })
      .catch(() => {
        if (live) setIsLoggedIn(false)
      })
      .finally(() => {
        if (live) setChecking(false)
      })
    return () => {
      live = false
    }
  }, [enterMailbox])

  // Mail always goes out as the signed-in account, so browsing another mailbox never
  // changes who a reply comes from.
  const actingAs: string | null = null

  const decorateSent = (data: {
    emails: Array<Omit<SentEmail, 'starred' | 'archived' | 'trashed' | 'opened' | 'openCount' | 'openedAt'>>
    flags?: Record<string, { starred: boolean; archived: boolean; trashed: boolean; unread?: boolean; labels?: string[]; snoozedUntil?: string | null }>
    opens?: Record<string, { opened: boolean; openCount: number; openedAt: string | null; lastOpenedAt?: string | null; tracked?: boolean }>
    origins?: Record<string, { device: string | null; location: string | null; ip: string | null }>
  }): SentEmail[] => {
    const flags = data.flags ?? {}
    const opens = data.opens ?? {}
    const origins = data.origins ?? {}
    return data.emails.map(entry => ({
      ...entry,
      starred: flags[entry.id]?.starred ?? false,
      archived: flags[entry.id]?.archived ?? false,
      trashed: flags[entry.id]?.trashed ?? false,
      unread: flags[entry.id]?.unread ?? false,
      labels: flags[entry.id]?.labels ?? [],
      snoozedUntil: flags[entry.id]?.snoozedUntil ?? null,
      opened: opens[entry.id]?.opened ?? false,
      openCount: opens[entry.id]?.openCount ?? 0,
      openedAt: opens[entry.id]?.openedAt ?? null,
      lastOpenedAt: opens[entry.id]?.lastOpenedAt ?? null,
      tracked: Boolean(opens[entry.id]?.tracked),
      origin: origins[entry.id] ?? null,
    }))
  }

  const sentPageUrl = useCallback((before: string | null) => {
    const params = new URLSearchParams(mailboxQuery.replace(/^\?/, ''))
    params.set('limit', String(SENT_PAGE))
    if (before) params.set('before', before)
    return `/api/mail/emails?${params.toString()}`
  }, [mailboxQuery])

  const loadSent = useCallback(async () => {
    try {
      const response = await fetch(sentPageUrl(null), { headers: apiHeaders() })
      const data = await response.json()
      if (!data.ok) return
      const fresh = decorateSent(data)
      const freshIds = new Set(fresh.map(entry => entry.id))
      const oldestFresh = fresh[fresh.length - 1]?.createdAt ?? ''
      setSentEmails(list => [...fresh, ...(data.nextCursor ? list.filter(entry => !freshIds.has(entry.id) && entry.createdAt < oldestFresh) : [])])
      setSentCursor(cursor => (cursor && cursor < (data.nextCursor ?? '') ? cursor : data.nextCursor ?? null))
    } catch {}
  }, [apiHeaders, sentPageUrl])

  const sentPageInFlight = useRef(false)
  const loadMoreSent = useCallback(async () => {
    if (!sentCursor || sentPageInFlight.current) return
    sentPageInFlight.current = true
    setLoadingMore(true)
    try {
      const response = await fetch(sentPageUrl(sentCursor), { headers: apiHeaders() })
      const data = await response.json().catch(() => null)
      if (!data?.ok) return
      const older = decorateSent(data)
      setSentEmails(list => {
        const seen = new Set(list.map(entry => entry.id))
        return [...list, ...older.filter(entry => !seen.has(entry.id))]
      })
      setSentCursor(data.nextCursor ?? null)
    } catch {
    } finally {
      sentPageInFlight.current = false
      setLoadingMore(false)
    }
  }, [sentCursor, sentPageUrl, apiHeaders])

  const loadQueued = useCallback(async () => {
    try {
      const response = await fetch(`/api/mail/scheduled${mailboxQuery}`, { headers: apiHeaders() })
      const data = await response.json()
      if (!data.ok) return
      type Waiting = { id: string; subject: string; to: string[]; sendAfter: string; createdAt: string; owner: string; delayed: boolean | null; inReplyTo: string | null; preview?: string }
      setQueuedSends(
        (data.scheduled as Waiting[]).map(entry => ({
          delayed: entry.delayed ?? Date.parse(entry.sendAfter) - Date.parse(entry.createdAt) <= LONGEST_DELAY_MS,
          id: entry.id,
          from: entry.owner,
          to: entry.to,
          subject: entry.subject,
          createdAt: entry.createdAt,
          scheduledAt: entry.sendAfter,
          lastEvent: 'scheduled',
          starred: false,
          archived: false,
          trashed: false,
          opened: false,
          openCount: 0,
          openedAt: null,
          owner: entry.owner,
          inReplyTo: entry.inReplyTo,
          preview: entry.preview,
        })),
      )
    } catch {}
  }, [apiHeaders, mailboxQuery])

  /**
   * Searching Sent asks the server. The list holds the newest few hundred sends and a
   * search that only looked through those found nothing older, with no sign that it had
   * not looked. Null means "no search", so the folder shows the ordinary list.
   */
  const [sentSearchResults, setSentSearchResults] = useState<SentEmail[] | null>(null)
  const [crossFolder, setCrossFolder] = useState<{ folder: 'sent' | 'inbox'; query: string; count: number; more: boolean } | null>(null)
  const crossFolderSeq = useRef(0)
  const crossFolderLabel = crossFolder
    ? `Also ${crossFolder.count.toLocaleString()}${crossFolder.more ? '+' : ''} in ${crossFolder.folder === 'sent' ? 'Sent' : 'Inbox'} →`
    : ''
  const followCrossFolder = () => {
    if (!crossFolder) return
    setFolder(crossFolder.folder)
    setSearch(crossFolder.query)
  }
  useEffect(() => {
    const text = search.trim()
    const seq = ++crossFolderSeq.current
    if (!text || parseQuery(text).isEmpty || folder === 'drafts' || folder === 'scheduled') {
      setCrossFolder(null)
      return
    }
    const mirrored = text.replace(/(^|\s)(from|to):/gi, (_, lead: string, field: string) => `${lead}${field.toLowerCase() === 'from' ? 'to' : 'from'}:`)
    const timer = window.setTimeout(async () => {
      try {
        if (folder === 'sent') {
          const params = new URLSearchParams({ limit: '1', folder: 'inbox', ...serverSearchParams(mirrored) })
          const response = await fetch(`/api/mail/inbox?${params.toString()}`, { headers: apiHeaders() })
          const data = await response.json()
          if (seq !== crossFolderSeq.current) return
          setCrossFolder(data.ok && typeof data.total === 'number' && data.total > 0 ? { folder: 'inbox', query: mirrored, count: data.total, more: false } : null)
        } else {
          const response = await fetch(`/api/mail/emails?q=${encodeURIComponent(mirrored)}`, { headers: apiHeaders() })
          const data = await response.json()
          if (seq !== crossFolderSeq.current) return
          const count = Array.isArray(data.emails) ? data.emails.length : 0
          setCrossFolder(data.ok && count > 0 ? { folder: 'sent', query: mirrored, count, more: Boolean(data.truncated) } : null)
        }
      } catch {
        if (seq === crossFolderSeq.current) setCrossFolder(null)
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [search, folder, apiHeaders])
  const [sentSearching, setSentSearching] = useState(false)
  const [sentSearchTruncated, setSentSearchTruncated] = useState(false)
  const sentSearchSeq = useRef(0)
  const loadSentSearch = useCallback(
    async (text: string) => {
      const seq = ++sentSearchSeq.current
      try {
        const response = await fetch(`/api/mail/emails?q=${encodeURIComponent(text)}`, { headers: apiHeaders() })
        const data = await response.json()
        if (seq !== sentSearchSeq.current) return
        setSentSearchResults(data.ok ? decorateSent(data) : [])
        setSentSearchTruncated(Boolean(data.ok && data.truncated))
      } catch {
        if (seq === sentSearchSeq.current) setSentSearchResults([])
      } finally {
        if (seq === sentSearchSeq.current) setSentSearching(false)
      }
    },
    [apiHeaders],
  )

  useEffect(() => {
    if (folder !== 'sent' || !search.trim() || parseQuery(search).isEmpty) {
      sentSearchSeq.current += 1
      setSentSearchResults(null)
      setSentSearching(false)
      setSentSearchTruncated(false)
      return
    }
    setSentSearching(true)
    const timer = window.setTimeout(() => { void loadSentSearch(search.trim()) }, 250)
    return () => window.clearTimeout(timer)
  }, [search, folder, loadSentSearch])

  // One request of 150 rows costs about two seconds; three of fifty cost five, because
  // the wait is the distance, not the data. Fetch the screenful in one trip.
  const INBOX_PAGE = 150

  const loadInbox = useCallback(
    async (cursor: string | null = null) => {
      // Only the first page is ever asked for twice on mount. Paging must never be
      // suppressed: a page that is skipped is a page that never arrives, and the cursor
      // stops advancing with it.
      const key = cursor ? null : `${mailboxQuery}|${threadFolder}|${search.trim()}`
      if (key && inboxFetch.current === key) return
      if (key) inboxFetch.current = key
      try {
        const params = new URLSearchParams(mailboxQuery.replace(/^\?/, ''))
        params.set('limit', String(INBOX_PAGE))
        params.set('folder', threadFolder)
        // A cursor asks for the page after a known row; without one this is the first page.
        if (cursor) params.set('cursor', cursor)
        for (const [name, value] of Object.entries(serverSearchParams(search))) params.set(name, value)
        const response = await fetch(`/api/mail/inbox?${params.toString()}`, { headers: apiHeaders() })
        if (!response.ok) throw new Error(describeHttp(response.status))
        const data = await response.json().catch(() => null)
        if (!data?.ok) throw new Error(data?.error || 'The mail server sent a response we could not read.')
        const fresh = (data.emails as InboundEmail[]).map(entry =>
          pendingRead.current.has(entry.id) && !entry.read ? { ...entry, read: true } : entry,
        )
        setInboxEmails(current => {
          if (!cursor) return fresh
          // Appending: a message can arrive while paging and shift the boundary.
          const seen = new Set(current.map(entry => entry.id))
          return [...current, ...fresh.filter(entry => !seen.has(entry.id))]
        })
        // Only the first page carries a count; later pages keep the figure we hold.
        if (typeof data.total === 'number') setInboxTotal(data.total)
        setInboxCursor(data.nextCursor ?? null)
        setLoadError(null)
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not reach the mail server')
      } finally {
        if (key && inboxFetch.current === key) inboxFetch.current = null
        if (!cursor) setSearching(false)
      }
    },
    [apiHeaders, mailboxQuery, search, threadFolder],
  )

  /**
   * The periodic refresh must not throw away pages the reader has already scrolled
   * through. It re-reads the newest page and merges: rows it returns replace their
   * counterparts, genuinely new mail lands on top, and everything loaded below is kept —
   * so the list grows and updates without ever collapsing back to one page.
   */
  const refreshInbox = useCallback(async () => {
    // A search re-runs when it is typed; re-running it on every poll tick charged the
    // full-text scan again for a result set that was not changing.
    if (search.trim()) return
    const key = `${mailboxQuery}|${threadFolder}|${search.trim()}`
    if (inboxFetch.current === key) return
    inboxFetch.current = key
    try {
      const params = new URLSearchParams(mailboxQuery.replace(/^\?/, ''))
      params.set('limit', String(INBOX_PAGE))
      params.set('folder', threadFolder)
      for (const [name, value] of Object.entries(serverSearchParams(search))) params.set(name, value)
      const response = await fetch(`/api/mail/inbox?${params.toString()}`, { headers: apiHeaders() })
      if (!response.ok) throw new Error(describeHttp(response.status))
      const data = await response.json().catch(() => null)
      if (!data?.ok) throw new Error(data?.error || 'The mail server sent a response we could not read.')
      const fresh = (data.emails as InboundEmail[]).map(entry =>
        pendingRead.current.has(entry.id) && !entry.read ? { ...entry, read: true } : entry,
      )
      setInboxEmails(current => {
        if (current.length === 0) return fresh
        const freshIds = new Set(fresh.map(entry => entry.id))
        // A body fetched for an open message lives only on the loaded row; carry it over.
        const loaded = new Map(current.map(entry => [entry.id, entry]))
        const merged = fresh.map(entry => {
          const previous = loaded.get(entry.id)
          return previous?.html ? { ...entry, html: previous.html, text: previous.text ?? entry.text } : entry
        })
        return [...merged, ...current.filter(entry => !freshIds.has(entry.id))]
      })
      if (typeof data.total === 'number') setInboxTotal(data.total)
      // Deeper pages keep the cursor they already have — this refresh only ever sees the
      // first page. But when nothing has set one yet, this response is the first page, and
      // without adopting its cursor here scrolling for more would never arm.
      setInboxCursor(current => current ?? (data.nextCursor ?? null))
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not reach the mail server')
    } finally {
      if (inboxFetch.current === key) inboxFetch.current = null
    }
  }, [apiHeaders, mailboxQuery, search, threadFolder])

  /**
   * Folder totals come from the database rather than from the rows on hand: counting what
   * is loaded describes the page, not the mailbox, and grows as you scroll.
   */
  const lastCountAt = useRef(0)
  // Keyed on the mailbox as well as the clock: the throttle is there to absorb a burst of
  // actions on one mailbox, and must never swallow the recount that a switch requires.
  const lastCountKey = useRef<string | null>(null)
  const loadCounts = useCallback(async (force = false) => {
    // Counting reads the whole mailbox — about seventy thousand rows here — so it runs when
    // the figures can actually have changed, not on the periodic refresh. A minute's
    // throttle keeps a burst of actions from re-counting once each.
    const sameMailbox = lastCountKey.current === mailboxQuery
    if (!force && sameMailbox && Date.now() - lastCountAt.current < 300000) return
    if (!force && sameMailbox && document.visibilityState !== 'visible') return
    lastCountAt.current = Date.now()
    lastCountKey.current = mailboxQuery
    setCountsLoading(true)
    try {
      const params = new URLSearchParams(mailboxQuery.replace(/^\?/, ''))
      // A forced count follows an action that just changed the figures, so it has to skip
      // the server's own cache as well as this one — otherwise a folder someone just moved
      // mail into reads zero for another twenty seconds.
      if (force) params.set('fresh', '1')
      const response = await fetch(`/api/mail/inbox/counts?${params.toString()}`, { headers: apiHeaders() })
      if (!response.ok) return
      const data = await response.json().catch(() => null)
      if (data?.ok && data.counts) setServerCounts(data.counts)
    } catch {
      // A failed count leaves the previous figures in place rather than blanking them.
    } finally {
      setCountsLoading(false)
    }
  }, [apiHeaders, mailboxQuery])

  useEffect(() => { void loadCounts() }, [loadCounts])

  const newestSeen = useRef('')
  useEffect(() => {
    if (inboxEmails.length === 0) return
    const newest = inboxEmails.reduce((latest, entry) => (entry.receivedAt > latest ? entry.receivedAt : latest), '')
    if (!newestSeen.current) {
      newestSeen.current = newest
      return
    }
    if (newest > newestSeen.current) {
      newestSeen.current = newest
      void loadCounts(true)
    }
  }, [inboxEmails, loadCounts])

  // Settings opens on the profile tab, which is long enough that the password fields sit
  // below the fold; bring them into view and mark them so it is obvious what was asked for.
  useEffect(() => {
    if (!pwFocusRequest || !settingsOpen || settingsTab !== 'security') return
    const node = pwSectionRef.current
    if (!node) return
    node.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setPwHighlight(true)
    const timer = window.setTimeout(() => setPwHighlight(false), 2400)
    return () => window.clearTimeout(timer)
  }, [pwFocusRequest, settingsOpen, settingsTab])

  // Typing re-queries the server rather than filtering an in-memory array.
  // Debounced so one word does not fire six requests.
  // The mailbox a person opens is almost always the one they closed. Painting the last
  // page from storage means the first frame has their mail in it, and the request that
  // follows corrects it — rather than a skeleton held for a round trip to another continent.
  useEffect(() => {
    if (!isLoggedIn) return
    try {
      const cached = localStorage.getItem(`${LS_INBOX_CACHE_KEY}:${email}${mailboxQuery}`)
      if (!cached) return
      const saved = JSON.parse(cached) as { at?: number; rows?: InboundEmail[]; lists?: Record<string, ConversationRow[]>; folder?: string; counts?: typeof serverCounts }
      if (saved?.counts) setServerCounts(current => current ?? saved.counts!)
      const savedLists = Object.entries(saved?.lists ?? {}).filter(([key, rows]) => key.startsWith(`${mailboxQuery}|`) && Array.isArray(rows) && rows.length)
      if (savedLists.length) {
        setThreadLists(lists => {
          const next = { ...lists }
          for (const [key, rows] of savedLists) next[key] = next[key] ?? { rows, cursor: null }
          return next
        })
      }
      const rows = Array.isArray(saved?.rows) ? saved.rows : null
      if (!rows?.length || saved.folder !== threadFolder) return
      setInboxEmails(current => (current.length ? current : rows))
      setMailboxLoading(false)
      setMailboxStale(true)
    } catch {
      // A cache that will not parse is not worth a broken mailbox.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn, email, mailboxQuery])

  useEffect(() => {
    if (!isLoggedIn || mailboxStale || inboxEmails.length === 0) return
    try {
      localStorage.setItem(
        `${LS_INBOX_CACHE_KEY}:${email}${mailboxQuery}`,
        JSON.stringify({
          at: Date.now(),
          folder: threadFolder,
          rows: inboxEmails.slice(0, INBOX_PAGE).map(entry => ({ ...entry, html: null })),
          lists: Object.fromEntries(
            Object.entries(threadLists)
              .filter(([key]) => key.startsWith(`${mailboxQuery}|`) && threadsConfirmed.current.has(key))
              .map(([key, list]) => [key, list.rows.slice(0, 200)]),
          ),
          counts: serverCounts,
        }),
      )
    } catch {
      // Storage full or blocked: the cache is an optimisation, never a requirement.
    }
  }, [inboxEmails, threadLists, threadFolder, isLoggedIn, mailboxStale, email, mailboxQuery, serverCounts])

  const typedOnce = useRef(false)
  useEffect(() => {
    const delay = typedOnce.current ? 250 : 0
    typedOnce.current = true
    if (search.trim()) setSearching(true)
    const timer = window.setTimeout(() => { setInboxCursor(null); void loadInbox(null) }, delay)
    return () => window.clearTimeout(timer)
    // loadInbox changes identity on every keystroke; depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, mailboxQuery, threadFolder])

  // A ref, not state: one page must be in flight at a time, and the check has to see the
  // current value synchronously — two observer callbacks can fire in the same tick.
  const pageInFlight = useRef(false)
  const loadMoreInbox = useCallback(async () => {
    if (!inboxCursor || pageInFlight.current) return
    pageInFlight.current = true
    setLoadingMore(true)
    try {
      await loadInbox(inboxCursor)
    } finally {
      pageInFlight.current = false
      setLoadingMore(false)
    }
  }, [loadInbox, inboxCursor])

  // The observer must not be rebuilt on every render: it would disconnect and re-observe
  // continuously, and each re-observe fires again while the sentinel is on screen — which
  // is an endless request loop. The effect therefore depends only on the cursor, and
  // reaches the current loader through a ref.
  const usingThreads = threads.length > 0 && !search.trim()
  const pagedFolder = folder !== 'sent' && folder !== 'scheduled' && folder !== 'drafts'
  const sentPaged = folder === 'sent' && !search.trim()
  const moreCursor = sentPaged ? sentCursor : pagedFolder ? (usingThreads ? threadsCursor : inboxCursor) : null
  const loadMoreRef = useRef(loadMoreInbox)
  useEffect(() => {
    loadMoreRef.current = sentPaged ? loadMoreSent : usingThreads ? loadMoreThreads : loadMoreInbox
  }, [sentPaged, usingThreads, loadMoreSent, loadMoreThreads, loadMoreInbox])

  // The list is its own scroll container, so this watches that element rather than the
  // viewport: it fires a screen early, and unlike an intersection observer it does not
  // depend on the document being visible. Also checked on mount, for a list that starts
  // shorter than its container and would otherwise never scroll.
  useEffect(() => {
    const node = listRef.current
    if (!node || !moreCursor) return
    const check = () => {
      if (node.scrollHeight - node.scrollTop - node.clientHeight < 600) void loadMoreRef.current()
    }
    check()
    node.addEventListener('scroll', check, { passive: true })
    return () => node.removeEventListener('scroll', check)
  }, [moreCursor])

  /**
   * Swiping a row. Desktop reveals a row's actions on hover, which a phone cannot do, so
   * the same two actions live on a horizontal drag instead. The action is named and
   * coloured behind the row before it commits, and nothing fires below the threshold.
   */
  /**
   * Snooze. The times are the ones people actually mean when they say "not now": the rest
   * of today, first thing tomorrow, and the start of next week. Everything is computed in
   * the reader's own timezone, because "tomorrow morning" is a local idea.
   */
  const snoozeChoices = useMemo(() => {
    const at = (days: number, hour: number) => {
      const when = new Date()
      when.setDate(when.getDate() + days)
      when.setHours(hour, 0, 0, 0)
      return when
    }
    const laterToday = new Date(Date.now() + 3 * 60 * 60 * 1000)
    const tomorrow = at(1, 8)
    const monday = (() => {
      const when = at(1, 8)
      while (when.getDay() !== 1) when.setDate(when.getDate() + 1)
      return when
    })()
    const weekend = (() => {
      const when = at(1, 9)
      while (when.getDay() !== 6) when.setDate(when.getDate() + 1)
      return when
    })()
    return [
      // Past the end of the working day this stops meaning "later today".
      ...(laterToday.getHours() >= 7 && laterToday.getHours() <= 20
        ? [{ key: 'later', label: 'Later today', at: laterToday }]
        : []),
      { key: 'tomorrow', label: 'Tomorrow morning', at: tomorrow },
      { key: 'weekend', label: 'This weekend', at: weekend },
      { key: 'monday', label: 'Next week', at: monday },
    ]
  }, [])

  const [snoozeMenuOpen, setSnoozeMenuOpen] = useState(false)
  const snoozeWrapRef = useRef<HTMLSpanElement>(null)
  const labelWrapRef = useRef<HTMLSpanElement>(null)
  useOutsideClose(snoozeMenuOpen, () => setSnoozeMenuOpen(false), [snoozeWrapRef])
  useOutsideClose(labelMenuOpen, () => setLabelMenuOpen(false), [labelWrapRef])
  useOutsideClose(searchOpen, () => setSearchOpen(false), [searchBoxRef])
  const applySnoozeRef = useRef<(threadId: string | null, until: Date | null) => void>(() => {})
  const applySnooze = useCallback(
    (threadId: string | null, until: Date | null) => {
      if (!threadId) return
      const previous = threads.find(thread => thread.threadId === threadId)?.snoozedUntil ?? null
      rememberUndo(until ? 'Snoozed' : 'Woken up', () => applySnoozeRef.current(threadId, previous ? new Date(previous) : null))
      setSnoozeMenuOpen(false)
      moveThread(threadId, thread => ({ ...thread, snoozedUntil: until ? until.toISOString() : null }))
      setSelectedId(null)
      setReaderOpenMobile(false)
      fetch('/api/mail/inbox', {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ threadId, mailbox: threadScope, snoozedUntil: until ? until.toISOString() : null }),
      })
        .then(() => loadCounts(true))
        .catch(() => {})
    },
    [apiHeaders, loadCounts, moveThread, threads, rememberUndo, threadScope],
  )
  useEffect(() => { applySnoozeRef.current = applySnooze }, [applySnooze])

  const SWIPE_COMMIT = 96
  const [swipe, setSwipe] = useState<{ id: string; dx: number; top: number; height: number } | null>(null)
  const swipeRef = useRef<{ id: string; threadId: string | null; x: number; y: number; dx: number; axis: '' | 'x' | 'y'; moved: boolean; top: number; height: number } | null>(null)
  const swipeCommitRef = useRef<(id: string, threadId: string | null, flags: Partial<Pick<InboundEmail, 'archived' | 'trashed'>>) => void>(() => {})

  const swipeActions = useMemo(() => {
    type SwipeAction = { label: string; flags: Partial<Pick<InboundEmail, 'archived' | 'trashed'>> } | null
    const set = (right: SwipeAction, left: SwipeAction) => ({ right, left })
    if (folder === 'trash') return set({ label: 'Restore', flags: { trashed: false } }, null)
    if (folder === 'archived') return set({ label: 'To inbox', flags: { archived: false } }, { label: 'Delete', flags: { trashed: true } })
    return set({ label: 'Archive', flags: { archived: true } }, { label: 'Delete', flags: { trashed: true } })
  }, [folder])

  const onRowTouchStart = useCallback((id: string, threadId: string | null, event: React.TouchEvent<HTMLButtonElement>) => {
    if (event.touches.length !== 1) return
    const row = event.currentTarget
    swipeRef.current = {
      id,
      threadId,
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      dx: 0,
      axis: '',
      moved: false,
      top: row.offsetTop,
      height: row.offsetHeight,
    }
  }, [])

  const onRowTouchMove = useCallback((event: React.TouchEvent) => {
    const gesture = swipeRef.current
    if (!gesture) return
    const dx = event.touches[0].clientX - gesture.x
    const dy = event.touches[0].clientY - gesture.y
    if (!gesture.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      // Whichever way it went first owns the gesture; otherwise a scroll drags rows sideways.
      gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    }
    if (gesture.axis !== 'x') return
    event.stopPropagation()
    gesture.moved = true
    const allowed = dx > 0 ? swipeActions.right : swipeActions.left
    gesture.dx = allowed ? Math.max(-160, Math.min(160, dx)) : 0
    setSwipe({ id: gesture.id, dx: gesture.dx, top: gesture.top, height: gesture.height })
  }, [swipeActions])

  const onRowTouchEnd = useCallback(() => {
    const gesture = swipeRef.current
    // Cleared first, so the touchcancel that can follow a touchend is a no-op.
    swipeRef.current = null
    setSwipe(null)
    if (!gesture || gesture.axis !== 'x') return
    const action = gesture.dx > 0 ? swipeActions.right : swipeActions.left
    // Deliberately not inside the state updater: React calls those twice in development
    // to check they are pure, and the archive went out twice because of it.
    if (action && Math.abs(gesture.dx) >= SWIPE_COMMIT) {
      swipeCommitRef.current(gesture.id, gesture.threadId, action.flags)
    }
  }, [swipeActions])

  /**
   * Pull to refresh. A phone has no hover and the header has room for one small button, so
   * the gesture people already expect is the one worth supporting. The listener is not
   * passive because the pull has to win over the scroll once it starts, and it only ever
   * starts when the list is already at the top.
   */
  const PULL_TRIGGER = 72
  const [pullDistance, setPullDistance] = useState(0)
  useEffect(() => {
    const node = listRef.current
    if (!node) return
    let startY = 0
    let pulling = false

    const start = (event: TouchEvent) => {
      if (node.scrollTop > 0 || event.touches.length !== 1) return
      startY = event.touches[0].clientY
      pulling = true
    }
    const move = (event: TouchEvent) => {
      if (!pulling) return
      const delta = event.touches[0].clientY - startY
      if (delta <= 0) {
        pulling = false
        setPullDistance(0)
        return
      }
      event.preventDefault()
      // Resistance, so the sheet follows the finger without tracking it one to one.
      setPullDistance(Math.min(PULL_TRIGGER * 1.5, delta * 0.45))
    }
    const end = () => {
      if (!pulling) return
      pulling = false
      setPullDistance(current => {
        if (current >= PULL_TRIGGER * 0.75) void refreshAllRef.current()
        return 0
      })
    }

    node.addEventListener('touchstart', start, { passive: true })
    node.addEventListener('touchmove', move, { passive: false })
    node.addEventListener('touchend', end)
    node.addEventListener('touchcancel', end)
    return () => {
      node.removeEventListener('touchstart', start)
      node.removeEventListener('touchmove', move)
      node.removeEventListener('touchend', end)
      node.removeEventListener('touchcancel', end)
    }
  }, [isLoggedIn])

  // Far enough down that the button is wanted, not so far that it appears on a nudge.
  const TO_TOP_AFTER = 400
  const [listScrolled, setListScrolled] = useState(false)
  // Keyed on the sign-in, not on mount: the list does not exist until then, so an effect
  // that ran once on mount attached its listener to nothing and the button never appeared.
  useEffect(() => {
    const node = listRef.current
    if (!node) return
    const check = () => setListScrolled(node.scrollTop > TO_TOP_AFTER)
    check()
    node.addEventListener('scroll', check, { passive: true })
    return () => node.removeEventListener('scroll', check)
  }, [isLoggedIn])

  const scrollListToTop = useCallback(() => {
    listRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  // Every folder starts at the top, so the button must not linger from the last one.
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 })
    setListScrolled(false)
  }, [folder])

  const loadEvents = useCallback(async () => {
    try {
      const response = await fetch('/api/mail/events', { headers: apiHeaders() })
      if (!response.ok) throw new Error(describeHttp(response.status))
      const data = await response.json().catch(() => null)
      if (!data?.ok) throw new Error(data?.error || 'The mail server sent a response we could not read.')
      setEvents(data.events)
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not reach the mail server')
    }
  }, [apiHeaders])

  const refreshAllRef = useRef<() => Promise<void>>(async () => {})

  const refreshAll = useCallback(async () => {
    setRefreshing(true)
    try {
      await Promise.all([loadSent(), loadQueued(), refreshInbox(), loadThreads(), loadEvents()])
      lastRefreshAt.current = Date.now()
    } finally {
      setRefreshing(false)
      // Clearing here (not at the call site) guarantees the skeleton always resolves,
      // whichever path kicked off the fetch.
      setMailboxLoading(false)
      setMailboxStale(false)
    }
  }, [loadSent, refreshInbox, loadEvents, loadThreads])
  useEffect(() => { refreshAllRef.current = refreshAll }, [refreshAll])

  const loadAccessors = useCallback(async () => {
    try {
      const response = await fetch('/api/mail/accessors', { headers: apiHeaders() })
      const data = await response.json()
      if (data.ok) {
        setAccessors(data.accessors)
        if (data.domain) setAddressDomain(data.domain)
        if (Array.isArray(data.domains) && data.domains.length) {
          setAddressDomains(data.domains)
          setInviteDomain(current => (current && data.domains.includes(current) ? current : data.domains[0]))
        }
      }
    } catch {}
  }, [apiHeaders])

  const peopleTabOpen = settingsOpen && settingsTab === 'people'
  useEffect(() => {
    if (!peopleTabOpen) return
    setAccessorsMsg('')
    setRenameTarget(null)
    loadAccessors()
  }, [peopleTabOpen, loadAccessors])

  // Populate the admin mailbox picker with every accessor's address.
  useEffect(() => {
    if (isAdmin) loadAccessors()
  }, [isAdmin, loadAccessors])

  const loadRecovery = useCallback(async () => {
    try {
      const response = await fetch('/api/mail/recovery', { headers: apiHeaders() })
      const data = await response.json()
      if (!data.ok) return
      setRecoverySaved({ address: data.recoveryEmail ?? null, verified: Boolean(data.verified) })
      setRecoveryEmail(data.recoveryEmail ?? '')
    } catch {}
  }, [apiHeaders])

  useEffect(() => {
    if (isLoggedIn) loadRecovery()
  }, [isLoggedIn, loadRecovery])

  const saveRecovery = useCallback(async (proof?: IdentityProof) => {
    setRecoveryBusy(true)
    setRecoveryMsg('')
    setRecoveryBad(false)
    try {
      const response = await fetch('/api/mail/recovery', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ recovery: recoveryEmail.trim(), ...proof }),
      })
      const data = await response.json()
      if ('recoveryEmail' in data) {
        setRecoveryConfirm(null)
        setRecoverySaved({ address: data.recoveryEmail ?? null, verified: Boolean(data.verified) })
      }
      if (data.ok) {
        setRecoveryMsg(
          data.recoveryEmail
            ? `Confirm it from ${data.recoveryEmail} — the link is on its way and expires in 24 hours.`
            : 'Recovery address removed.',
        )
      } else if (data.code === 'confirm_identity' && !proof) {
        setRecoveryConfirm(data.confirmWith)
      } else {
        setRecoveryBad(true)
        setRecoveryMsg(data.error || 'Could not save that address')
      }
    } catch {
      setRecoveryBad(true)
      setRecoveryMsg('Could not reach the server')
    } finally {
      setRecoveryBusy(false)
    }
  }, [apiHeaders, recoveryEmail])

  const [adminPassword, setAdminPassword] = useState<{ email: string; value: string } | null>(null)

  const adminSecurity = useCallback(
    async (target: string, body: Record<string, string>): Promise<boolean> => {
      setAccessorsBad(false)
      setAccessorsMsg('')
      try {
        const response = await fetch('/api/mail/accessors/security', {
          method: 'POST',
          headers: apiHeaders(),
          body: JSON.stringify({ email: target, ...body }),
        })
        const data = await response.json().catch(() => null)
        if (!data?.ok) {
          setAccessorsBad(true)
          setAccessorsMsg(data?.error || 'That did not work. Try again.')
          return false
        }
        return true
      } catch {
        setAccessorsBad(true)
        setAccessorsMsg('Could not reach the server')
        return false
      }
    },
    [apiHeaders],
  )

  const turnOffTwoStepFor = useCallback(
    async (target: string) => {
      const agreed = await confirm({
        title: 'Turn off two-step sign-in?',
        body: <><strong>{target}</strong> will sign in with their password alone until they turn it back on. Do this when they have lost their phone or cannot get their codes.</>,
        confirmLabel: 'Turn off',
        danger: true,
      })
      if (!agreed) return
      if (await adminSecurity(target, { action: 'two-step-off' })) {
        setAccessorsMsg(`Two-step sign-in is off for ${target}. Ask them to set it up again.`)
        void loadAccessors()
      }
    },
    [confirm, adminSecurity, loadAccessors],
  )

  const saveAdminPassword = useCallback(async () => {
    if (!adminPassword) return
    const { email: target, value } = adminPassword
    if (await adminSecurity(target, { action: 'set-password', password: value })) {
      await navigator.clipboard?.writeText(value).catch(() => {})
      setAdminPassword(null)
      setAccessorsMsg(`New password for ${target} copied. Their other devices are signed out. Give it to them privately and ask them to change it.`)
    }
  }, [adminPassword, adminSecurity])

  const mintResetLink = useCallback(async (target: string) => {
    setAccessorsBad(false)
    setAccessorsMsg('')
    try {
      const response = await fetch('/api/mail/accessors/reset-link', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ email: target }),
      })
      const data = await response.json()
      if (!data.ok) {
        setAccessorsBad(true)
        setAccessorsMsg(data.error || 'Could not make a reset link')
        return
      }
      await navigator.clipboard?.writeText(data.url).catch(() => {})
      setAccessorsMsg(`Reset link for ${data.email} copied — it works once and expires in ${data.expiresInMinutes} minutes.`)
    } catch {
      setAccessorsBad(true)
      setAccessorsMsg('Could not reach the server')
    }
  }, [apiHeaders])

  const failInvite = useCallback((message: string) => {
    setAccessorsMsg(message)
    setAccessorsBad(true)
  }, [])

  useEffect(() => {
    if (!accessorsBad) return
    const timer = setTimeout(() => {
      setAccessorsBad(false)
      setAccessorsMsg('')
    }, 6000)
    return () => clearTimeout(timer)
  }, [accessorsBad, accessorsMsg])

  const inviteAccessor = useCallback(async () => {
    const target = inviteEmail.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(target)) {
      failInvite('That is not an email address we can send to.')
      return
    }
    setInviteBusy(true)
    setAccessorsMsg('')
    setAccessorsBad(false)
    try {
      const response = await fetch('/api/mail/accessors', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          email: target,
          name: inviteName.trim() || undefined,
          role: inviteRole,
          handle: inviteHandle.trim() || undefined,
          domain: inviteDomain || undefined,
        }),
      })
      const data = await response.json()
      if (data.ok) {
        setAccessorsBad(false)
        setAccessorsMsg(`Invite sent to ${data.sentTo ?? data.email} — mailbox ${data.address}${data.sentTo && data.sentTo !== data.email ? `, which signs in as ${data.email}` : ''}.`)
        setInviteEmail('')
        setInviteName('')
        setInviteHandle('')
        setInviteRole('member')
        loadAccessors()
      } else {
        failInvite(data.error || 'Could not send the invite')
      }
    } catch {
      failInvite('Could not reach the server')
    } finally {
      setInviteBusy(false)
    }
  }, [apiHeaders, inviteEmail, inviteName, inviteRole, inviteHandle, inviteDomain, loadAccessors, failInvite])

  const saveMailboxName = useCallback(
    async (targetEmail: string) => {
      const handle = renameHandle.trim()
      if (!handle) {
        setRenameTarget(null)
        return
      }
      setAccessorsMsg('')
      try {
        const response = await fetch('/api/mail/accessors', {
          method: 'PATCH',
          headers: apiHeaders(),
          body: JSON.stringify({ email: targetEmail, handle, domain: renameDomain || undefined }),
        })
        const data = await response.json()
        if (data.ok) {
          setRenameTarget(null)
          setRenameHandle('')
          loadAccessors()
        } else {
          setAccessorsMsg(data.error || 'Could not update the mailbox')
        }
      } catch {
        setAccessorsMsg('Could not reach the server')
      }
    },
    [apiHeaders, renameHandle, renameDomain, loadAccessors],
  )

  const removeAccessor = useCallback(
    async (targetEmail: string) => {
      const agreed = await confirm({
        title: 'Remove access?',
        body: <>They will no longer be able to sign in as <strong>{targetEmail}</strong>. Their mail is not deleted.</>,
        confirmLabel: 'Remove access',
        danger: true,
      })
      if (!agreed) return
      try {
        const response = await fetch('/api/mail/accessors', {
          method: 'DELETE',
          headers: apiHeaders(),
          body: JSON.stringify({ email: targetEmail }),
        })
        const data = await response.json()
        if (data.ok) loadAccessors()
        else setAccessorsMsg(data.error || 'Could not remove')
      } catch {
        setAccessorsMsg('Could not reach the server')
      }
    },
    [apiHeaders, loadAccessors],
  )

  const changeAccessorRole = useCallback(
    async (targetEmail: string, role: 'admin' | 'member') => {
      try {
        const response = await fetch('/api/mail/accessors', {
          method: 'PATCH',
          headers: apiHeaders(),
          body: JSON.stringify({ email: targetEmail, role }),
        })
        const data = await response.json()
        if (data.ok) loadAccessors()
        else setAccessorsMsg(data.error || 'Could not update')
      } catch {
        setAccessorsMsg('Could not reach the server')
      }
    },
    [apiHeaders, loadAccessors],
  )

  // Admin-only: reassign a message to a mailbox (fixes historical/mis-sorted attribution).
  const assignOptions = useMemo(
    () => accessors.filter(entry => entry.address).map(entry => ({ value: entry.address!, label: entry.name || entry.email })),
    [accessors],
  )

  useEffect(() => {
    // Don't clear the loading flag here — auth resolves async, so the first pass runs
    // with isLoggedIn false and would kill the skeleton before any fetch starts.
    if (!isLoggedIn) return
    refreshAll()
    // Every tick reads a couple of thousand rows against a monthly quota, and a tab left
    // open on a second screen was spending most of it. Ninety seconds keeps mail feeling
    // live; a hidden tab has no one to keep it live for.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshAll()
    }, 90000)
    const onWake = () => {
      if (document.visibilityState !== 'visible') return
      void loadCounts()
      if (Date.now() - lastRefreshAt.current < 20000) return
      setMailboxStale(true)
      void refreshAll()
    }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)
    const onBackOnline = () => {
      lastRefreshAt.current = 0
      onWake()
    }
    window.addEventListener('mailbox:back-online', onBackOnline)
    const onWorkerMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === 'mail:new') {
        lastRefreshAt.current = 0
        onWake()
      }
    }
    navigator.serviceWorker?.addEventListener('message', onWorkerMessage)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('mailbox:back-online', onBackOnline)
      navigator.serviceWorker?.removeEventListener('message', onWorkerMessage)
    }
  }, [isLoggedIn, refreshAll, loadCounts])

  // Switching mailbox: wipe the view and show skeletons while the new mailbox loads.
  useEffect(() => {
    if (mailboxFirstRun.current) {
      mailboxFirstRun.current = false
      return
    }
    setMailboxLoading(true)
    setMailboxStale(false)
    cancelThreadOpen()
    setSelectedId(null)
    setReaderOpenMobile(false)
    setSelectedBulk(new Set())
    setInboxEmails([])
    setSentEmails([])
    setSentCursor(null)
    setThreadsResolvedKey(null)
    refreshAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailbox])

  useEffect(() => {
    if (!isLoggedIn) return
    const headers = apiHeaders()
    fetch('/api/mail/settings', { headers })
      .then(response => response.json())
      .then(data => {
        if (data.ok && data.settings) {
          const stored = data.settings as MailSettings & { density?: string; ticker?: unknown; threadMessages?: string }
          // Only the roomy setting is named; anything else — unset, or the retired
          // "comfortable" — is the default. Treating every unrecognised value as roomy put
          // six of the seven mailboxes into a reduced reader none of them had asked for.
          const density: MailSettings['density'] = stored.density === 'relaxed' ? 'relaxed' : 'compact'
          setMailSettings(current => ({ ...current, ...data.settings, density, ticker: tickerSettingsFrom(stored.ticker), threadMessages: stored.threadMessages === 'open' ? 'open' : 'collapsible', writing: writingSettingsFrom(stored.writing) }))
          const prefs = (data.settings as MailSettings).prefs
          if (prefs?.theme) { setThemePref(prefs.theme); localStorage.setItem(LS_THEME_KEY, prefs.theme) }
          if (prefs?.accent && hexToHsl(prefs.accent)) { setAccent(prefs.accent); localStorage.setItem(LS_ACCENT_KEY, prefs.accent) }
          if (prefs?.themeCustom) { setThemeCustom(prefs.themeCustom); localStorage.setItem(LS_THEME_CUSTOM_KEY, JSON.stringify(prefs.themeCustom)) }
          if (prefs?.layout) { setReaderLayout(prefs.layout); localStorage.setItem(LS_LAYOUT_KEY, prefs.layout) }
        }
        setPrefsLoaded(true)
      })
      .catch(() => {})
    fetchStash('template', headers).then(items =>
      setTemplates(items.map(item => ({ ...(item.data as MailTemplate), id: item.id })).filter(template => typeof template.html === 'string')),
    )
    fetch('/api/mail/workspace-dictionary', { headers })
      .then(response => response.json())
      .then(data => {
        if (data.ok && Array.isArray(data.words)) setCompanyWords(data.words)
      })
      .catch(() => {})
    fetch('/api/mail/workspace-signature', { headers })
      .then(response => response.json())
      .then(data => {
        if (data.ok && typeof data.signature === 'string') setCompanySignature(data.signature)
        if (data.ok && typeof data.logo === 'string') setCompanyLogo(data.logo)
      })
      .catch(() => {})
    fetch('/api/mail/me', { headers })
      .then(response => response.json())
      .then(data => {
        if (data.ok) setAccount({ email: data.email, address: data.address ?? null, name: data.name ?? null, role: data.role, defaultPassword: Boolean(data.defaultPassword), twoStepRequired: data.twoStepRequired === true, passkeys: typeof data.passkeys === 'number' ? data.passkeys : null, trackOpens: data.trackOpens === true })
      })
      .catch(() => {})
  }, [isLoggedIn, apiHeaders])

  const accountEmail = account?.email ?? null
  useEffect(() => {
    if (accountEmail) void startProductAnalytics()
  }, [accountEmail])
  const trackOpensDefault = account?.trackOpens === true
  const composeTracked = compose.track ?? trackOpensDefault
  useEffect(() => {
    if (!accountEmail) return
    const check = () => {
      if (document.visibilityState !== 'visible') return
      fetch('/api/mail/me')
        .then(response => (response.ok ? response.json() : null))
        .then(data => {
          if (data?.ok && data.email && String(data.email).toLowerCase() !== accountEmail.toLowerCase()) {
            setSwitchedTo(data.address || data.email)
          }
        })
        .catch(() => {})
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [accountEmail])

  const scheduledEmails = useMemo(() => {
    // The app's own queue, plus anything a provider is still holding from before this was
    // ours to keep. Matched on id so one message cannot appear twice.
    const waiting = queuedSends.filter(entry => !entry.delayed)
    const seen = new Set(queuedSends.map(entry => entry.id))
    for (const entry of sentEmails) {
      if (seen.has(entry.id)) continue
      if (entry.lastEvent === 'scheduled' || (entry.scheduledAt && new Date(entry.scheduledAt).getTime() > now)) {
        waiting.push(entry)
      }
    }
    return waiting.sort(
      (a, b) => new Date(a.scheduledAt ?? a.createdAt).getTime() - new Date(b.scheduledAt ?? b.createdAt).getTime(),
    )
  }, [queuedSends, sentEmails, now])
  const deliveredEmails = useMemo(
    () => [
      ...queuedSends
        .filter(entry => entry.delayed)
        .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()),
      ...sentEmails.filter(entry => !scheduledEmails.some(scheduled => scheduled.id === entry.id)),
    ],
    [queuedSends, sentEmails, scheduledEmails],
  )
  const delayedOverdue = queuedSends.some(entry => entry.delayed && entry.scheduledAt && Date.parse(entry.scheduledAt) < now - 5000)
  useEffect(() => {
    if (!delayedOverdue) return
    const refresh = () => {
      loadQueued()
      loadSent()
    }
    const timer = window.setInterval(refresh, 15_000)
    refresh()
    return () => window.clearInterval(timer)
  }, [delayedOverdue, loadQueued, loadSent])

  // Must match the list's own visibility rules, or hidden mail (forwards, which the inbox
  // filters out) leaves an unread badge the user has no way to clear.
  const threadKeys = useMemo(() => computeThreadKeys(inboxEmails), [inboxEmails])

  // Rows are conversations, so a page of messages is not a page of rows: one thread of
  // forty replies is a single line. Fifty messages can leave seven rows and a screen that
  // looks broken and never reaches the bottom, so nothing else pulls the next page in.
  // Enough rows to reach the fold is the goal — each extra page is another round trip to
  // another continent, and filling the list generously costs more than it is worth.
  const autoPages = useRef(0)
  useEffect(() => {
    if (!inboxCursor) return
    const rows = new Set(threadKeys.values()).size
    if (threads.length > 0 || rows >= 12 || autoPages.current >= 1) return
    autoPages.current += 1
    void loadMoreRef.current()
  }, [inboxCursor, threadKeys, threads.length])

  useEffect(() => {
    autoPages.current = 0
  }, [search, mailboxQuery])

  // Server figure when there is one: counting loaded rows undercounts a mailbox this size,
  // and counted unread messages against grouped conversations, which is how an unread
  // badge came to read higher than the folder total beside it.
  // The sidebar counts mail, the list header counts conversations. They answer different
  // questions — how much is in the folder, and how many rows that comes to — so they are
  // deliberately different numbers rather than one of them being wrong.
  const unreadCount = serverCounts?.unread ?? 0

  // Without a search the list total is the folder's own count, which the sidebar has
  // already fetched; asking the list query to count the same rows again is wasted work.
  useEffect(() => {
    if (search.trim() || !serverCounts) return
    const total = threadFolder === 'archive'
      ? serverCounts.archived
      : threadFolder === 'trash'
        ? serverCounts.trashed
        : threadFolder === 'starred'
          ? serverCounts.starred
          : threadFolder === 'snoozed'
            ? serverCounts.snoozed
            : serverCounts.inbox
    setInboxTotal(total)
  }, [serverCounts, search, threadFolder])

  const folderCounts = useMemo(
    () => ({
      inbox: serverCounts?.inbox ?? 0,
      starred: serverCounts?.starred ?? 0,
      archived: serverCounts?.archived ?? 0,
      trashed: serverCounts?.trashed ?? 0,
      spam: serverCounts?.spam ?? 0,
      snoozed: serverCounts?.snoozed ?? 0,
    }),
    [serverCounts],
  )

  /**
   * What the folder holds, not what has been fetched. The header counted loaded rows, so a
   * mailbox of 14,974 conversations opened on "500 conversations" — the thread page size
   * showing through — and climbed as you scrolled. A search has no such total: the rows
   * are the result.
   */
  const folderConversationTotal = useMemo(() => {
    const tally = serverCounts?.conversations
    if (!tally || search.trim()) return null
    if (folder !== 'inbox' && listShow !== 'all') return null
    if (folder === 'archived') return tally.archived
    if (folder === 'trash') return tally.trashed
    if (folder === 'starred') return tally.starred
    if (folder === 'snoozed') return tally.snoozed
    if (folder === 'spam') return tally.spam
    if (folder === 'inbox' && listShow === 'unread' && !showFiltered) return tally.unread
    // Has attachments, and Unread inside Filtered, have no server figure; the list counts itself.
    if (folder === 'inbox' && listShow !== 'all') return null
    if (folder === 'inbox') return showFiltered ? serverCounts?.filtered?.total ?? null : tally.inbox
    return null
  }, [serverCounts, search, folder, showFiltered, listShow])

  const eventsByEmail = useMemo(() => {
    const map: Record<string, MailEvent[]> = {}
    for (const event of events) {
      if (!event.emailId) continue
      map[event.emailId] = map[event.emailId] ?? []
      map[event.emailId].push(event)
    }
    return map
  }, [events])


  const searchQuery = useMemo(() => parseQuery(search), [search])
  const residualQuery = useMemo(() => splitForServer(searchQuery).residual, [searchQuery])

  const matchesInbound = useCallback(
    (entry: InboundEmail) => {
      if (residualQuery.isEmpty) return true
      return matchesQuery(residualQuery, {
        from: entry.from,
        to: entry.to.join(' '),
        cc: (entry.cc ?? []).join(' '),
        bcc: (entry.bcc ?? []).join(' '),
        subject: entry.subject,
        body: entry.text ?? '',
        filenames: entry.attachments.map(file => file.filename).join(' '),
        date: new Date(entry.receivedAt).getTime(),
        size: null,
        read: entry.read,
        starred: entry.starred,
        hasAttachment: entry.attachments.length > 0,
        addressed: entry.addressed,
        labels: entry.labels,
        folder: entry.trashed ? 'trash' : entry.archived ? 'archive' : 'inbox',
      })
    },
    [residualQuery],
  )

  const matchesSent = useCallback(
    (entry: SentEmail) => {
      if (searchQuery.isEmpty) return true
      return matchesQuery(searchQuery, {
        from: entry.from,
        to: entry.to.join(' '),
        cc: (entry.cc ?? []).join(' '),
        bcc: (entry.bcc ?? []).join(' '),
        subject: entry.subject,
        body: entry.searchText ?? '',
        filenames: '',
        date: new Date(entry.createdAt).getTime(),
        size: null,
        read: true,
        starred: entry.starred,
        hasAttachment: (entry.attachmentCount ?? 0) > 0,
        labels: [],
        folder: entry.trashed ? 'trash' : entry.archived ? 'archive' : 'sent',
      })
    },
    [searchQuery],
  )

  const matches = useCallback(
    (haystack: string) =>
      searchQuery.isEmpty ||
      matchesQuery(searchQuery, {
        from: haystack, to: haystack, cc: '', bcc: '', subject: haystack, body: haystack,
        filenames: '', date: Date.now(), size: null, read: true, starred: false,
        hasAttachment: false, labels: [], folder: '',
      }),
    [searchQuery],
  )

  // Autocomplete drawn from every message on the platform — inbox, sent and drafts.
  const searchSuggestions = useMemo(() => {
    const people = new Map<string, string>()
    const subjects = new Set<string>()
    const addPerson = (raw: string) => {
      const address = parseAddress(raw)
      if (address && address.includes('@')) people.set(address.toLowerCase(), raw.trim())
    }
    for (const entry of inboxEmails) {
      addPerson(entry.from)
      entry.to.forEach(addPerson)
      entry.cc.forEach(addPerson)
      if (entry.subject) subjects.add(normalizeSubject(entry.subject) ? entry.subject.trim() : entry.subject)
    }
    for (const entry of sentEmails) {
      entry.to.forEach(addPerson)
      if (entry.subject) subjects.add(entry.subject.trim())
    }
    for (const entry of drafts) {
      entry.data.to.forEach(addPerson)
      if (entry.data.subject) subjects.add(entry.data.subject.trim())
    }

    const raw = search
    const activeToken = raw.slice(raw.lastIndexOf(' ') + 1)
    const before = raw.slice(0, raw.lastIndexOf(' ') + 1)
    const lower = activeToken.toLowerCase()
    type Suggestion = { label: string; hint: string; apply: string }
    const out: Suggestion[] = []
    const push = (item: Suggestion) => {
      if (out.length < 8 && !out.some(existing => existing.apply === item.apply)) out.push(item)
    }

    const fieldMatch = lower.match(/^(from|to|label):(.*)$/)
    if (fieldMatch) {
      const [, field, partial] = fieldMatch
      if (field === 'label') {
        for (const label of LABELS) {
          if (label.id.includes(partial)) push({ label: `label:${label.id}`, hint: label.name, apply: `${before}label:${label.id} ` })
        }
      } else {
        for (const [address, display] of people) {
          if (!partial || address.includes(partial)) push({ label: `${field}:${address}`, hint: display === address ? 'contact' : display, apply: `${before}${field}:${address} ` })
        }
      }
      return out
    }

    const OPERATORS: Suggestion[] = [
      { label: 'is:unread', hint: 'only unread', apply: `${before}is:unread ` },
      { label: 'is:starred', hint: 'only starred', apply: `${before}is:starred ` },
      { label: 'is:copied', hint: 'only mail you were copied in', apply: `${before}is:copied ` },
      { label: '-is:copied', hint: 'hide mail you were copied in', apply: `${before}-is:copied ` },
      { label: 'is:direct', hint: 'only mail addressed to you', apply: `${before}is:direct ` },
      { label: 'has:attachment', hint: 'with files', apply: `${before}has:attachment ` },
      { label: 'from:', hint: 'sender', apply: `${before}from:` },
      { label: 'to:', hint: 'recipient', apply: `${before}to:` },
    ]
    for (const operator of OPERATORS) {
      if (!lower || operator.label.startsWith(lower)) push(operator)
    }
    if (lower.length >= 2) {
      for (const [address, display] of people) {
        if (address.includes(lower)) push({ label: address, hint: display === address ? 'contact' : display, apply: `${before}from:${address} ` })
      }
      for (const subject of subjects) {
        if (subject.toLowerCase().includes(lower)) push({ label: subject.slice(0, 60), hint: 'subject', apply: `${before}${subject} ` })
      }
    }
    return out
  }, [search, inboxEmails, sentEmails, drafts])

  const inboxFolderPredicate = useCallback(
    (entry: InboundEmail) => {
      const asleep = Boolean(entry.snoozedUntil && Date.parse(entry.snoozedUntil) > Date.now())
      if (folder === 'snoozed') return asleep && !entry.trashed
      if (folder === 'starred') return entry.starred && !entry.trashed
      if (folder === 'archived') return entry.archived && !entry.trashed
      if (folder === 'trash') return entry.trashed
      if (folder === 'spam') return Boolean(entry.spam)
      return !entry.archived && !entry.trashed && !asleep && !entry.spam
    },
    [folder],
  )

  const threadCopies = useCallback(
    (id: string): InboundEmail[] => {
      const key = threadKeys.get(id)
      if (!key) return inboxEmails.filter(entry => entry.id === id)
      return inboxEmails
        .filter(entry => threadKeys.get(entry.id) === key)
        .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime())
    },
    [inboxEmails, threadKeys],
  )

  const threadMembers = useCallback(
    (id: string): InboundEmail[] => {
      const copies = threadCopies(id)
      const anchorOwner = (inboxEmails.find(entry => entry.id === id)?.owner ?? '').toLowerCase()
      const shown = new Map<string, InboundEmail>()
      for (const copy of copies) {
        const message = providerEmailId(copy.id)
        if (!shown.has(message) || (copy.owner ?? '').toLowerCase() === anchorOwner) shown.set(message, copy)
      }
      return [...shown.values()]
    },
    [threadCopies, inboxEmails],
  )

  const messageCopies = useCallback(
    (message: InboundEmail): InboundEmail[] =>
      threadCopies(message.id).filter(copy => providerEmailId(copy.id) === providerEmailId(message.id)),
    [threadCopies],
  )

  // An action on a thread applies to every message in it, and to every mailbox's copy of each.
  const threadIds = useCallback((id: string): string[] => threadCopies(id).map(member => member.id), [threadCopies])
  useEffect(() => { threadIdsRef.current = threadIds }, [threadIds])

  const sentGroupRoot = useMemo(() => {
    const parent = new Map<string, string>()
    const find = (node: string): string => {
      let root = node
      while (parent.has(root) && parent.get(root) !== root) root = parent.get(root)!
      parent.set(node, root)
      return root
    }
    const union = (left: string, right: string) => {
      const [rootLeft, rootRight] = [find(left), find(right)]
      if (rootLeft !== rootRight) parent.set(rootRight, rootLeft)
    }
    const live = sentEmails.filter(sent => !sent.trashed)
    const clean = (value?: string | null) => (value ?? '').replace(/[<>]/g, '').trim()
    const byRef = new Map<string, string>()
    for (const sent of live) {
      find(sent.id)
      byRef.set(sent.id, sent.id)
      if (sent.providerId) byRef.set(sent.providerId, sent.id)
    }
    for (const sent of live) {
      const answered = byRef.get(clean(sent.inReplyTo)) ?? byRef.get(sesLocalPart(clean(sent.inReplyTo)))
      if (answered) union(answered, sent.id)
      const joined = sent.joinedTo ? byRef.get(sent.joinedTo) : undefined
      if (joined) union(joined, sent.id)
    }
    const joins = freshJoins(live.map(sent => ({ id: sent.id, sender: sent.from, subject: sent.subject, at: sent.createdAt, fresh: !clean(sent.inReplyTo) })))
    for (const [joining, joined] of joins) union(joined, joining)
    return new Map(live.map(sent => [sent.id, find(sent.id)]))
  }, [sentEmails])

  const threadSentMembers = useCallback(
    (inboundId: string): SentEmail[] => {
      const members = threadMembers(inboundId)
      if (!members.length) return []
      const answered = new Set<string>()
      const referenced = new Set<string>()
      for (const member of members) {
        answered.add(member.id)
        for (const token of messageTokens(member)) {
          answered.add(token)
          referenced.add(sesLocalPart(token))
        }
      }
      const live = sentEmails.filter(sent => !sent.trashed)
      const replyOf = (sent: SentEmail) => (sent.inReplyTo ?? '').replace(/[<>]/g, '').trim()
      const joined = new Set(
        live.filter(sent => answered.has(replyOf(sent)) || Boolean(sent.providerId && referenced.has(sent.providerId))),
      )
      for (let grew = true; grew; ) {
        grew = false
        const ours = new Set([...joined].flatMap(sent => [sent.id, sent.providerId ?? '']).filter(Boolean))
        const groups = new Set([...joined].map(sent => sentGroupRoot.get(sent.id)))
        for (const sent of live) {
          if (joined.has(sent) || !(ours.has(replyOf(sent)) || groups.has(sentGroupRoot.get(sent.id)))) continue
          joined.add(sent)
          grew = true
        }
      }
      return live.filter(sent => joined.has(sent))
    },
    [threadMembers, sentEmails, sentGroupRoot],
  )

  // Merge inbound + our sent replies into one date-sorted conversation.
  const unifiedThread = useCallback(
    (inboundId: string): ThreadItem[] => {
      const items: ThreadItem[] = [
        ...threadMembers(inboundId).map(entry => ({ kind: 'inbound' as const, id: entry.id, date: entry.receivedAt, inbound: entry })),
        ...threadSentMembers(inboundId).map(entry => ({ kind: 'sent' as const, id: entry.id, date: entry.createdAt, sent: entry })),
      ]
      return items.sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
    },
    [threadMembers, threadSentMembers],
  )

  // The conversation a sent message belongs to: the inbound mail it or one of its group
  // answers or that answered them, and failing those, our own messages grouped together.
  const sentConversation = useCallback(
    (sent: SentEmail): ThreadItem[] => {
      const clean = (value?: string | null) => (value ?? '').replace(/[<>]/g, '').trim()
      const root = sentGroupRoot.get(sent.id) ?? sent.id
      const group = sentEmails.filter(entry => entry.id === sent.id || (!entry.trashed && sentGroupRoot.get(entry.id) === root))
      for (const member of group) {
        const replyTo = clean(member.inReplyTo)
        const anchor =
          (replyTo && inboxEmails.find(entry => entry.id === replyTo || messageTokens(entry).includes(replyTo))) ||
          (member.providerId && inboxEmails.find(entry => messageTokens(entry).some(token => sesLocalPart(token) === member.providerId)))
        if (!anchor) continue
        const items = unifiedThread(anchor.id)
        if (items.some(item => item.id === sent.id)) return items
      }
      return group
        .map(entry => ({ kind: 'sent' as const, id: entry.id, date: entry.createdAt, sent: entry }))
        .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
    },
    [inboxEmails, sentEmails, sentGroupRoot, unifiedThread],
  )

  // Pull bodies for our own replies that are the newest message in a visible thread, so the
  // list preview can show the actual text instead of falling back to the subject.
  useEffect(() => {
    if (!inboxEmails.length) return
    const wanted: string[] = []
    for (const entry of inboxEmails) {
      const own = threadSentMembers(entry.id)
      if (!own.length) continue
      const newestOwn = own.reduce((newest, item) => (new Date(item.createdAt) > new Date(newest.createdAt) ? item : newest))
      if (new Date(newestOwn.createdAt).getTime() <= new Date(entry.receivedAt).getTime()) continue
      if (!detailCache[newestOwn.id] && !wanted.includes(newestOwn.id)) wanted.push(newestOwn.id)
    }
    for (const id of wanted.slice(0, 15)) loadSentDetail(id)
  }, [inboxEmails, threadSentMembers, detailCache, loadSentDetail])

  // Scan every link in the open conversation once it's selected.
  useEffect(() => {
    if (!selectedId) return
    const inbound = inboxEmails.find(entry => entry.id === selectedId)
    if (!inbound) return
    const urls = threadMembers(inbound.id).flatMap(member =>
      extractUrls(`${member.text ?? ''} ${htmlToQuoteText(member.html, null)}`),
    )
    if (urls.length) scanLinksRef.current(Array.from(new Set(urls)))
  }, [selectedId, inboxEmails, threadMembers])

  const pendingConversation = useCallback(
    (entry: SentEmail, pool: SentEmail[]): string | undefined => {
      const bareRef = (value: string | null | undefined) => (value ?? '').replace(/[<>]/g, '').trim().toLowerCase()
      const ref = bareRef(entry.inReplyTo)
      if (!ref) return undefined
      const refs = new Set([ref, sesLocalPart(ref).toLowerCase()])
      const known = pool.filter(other => other.conversation)
      const answered = known.find(other => refs.has(other.id.toLowerCase()) || refs.has((other.providerId ?? '').toLowerCase()))
      if (answered) return answered.conversation
      const sibling = known.find(other => bareRef(other.inReplyTo) === ref)
      if (sibling) return sibling.conversation
      const inbound = inboxEmails.find(message => message.id.toLowerCase() === ref || bareRef(headerValue(message, 'message-id')) === ref)
      if (!inbound) return undefined
      const threadRefs = new Set(threadMembers(inbound.id).flatMap(member => [member.id.toLowerCase(), bareRef(headerValue(member, 'message-id'))]))
      return known.find(other => threadRefs.has(bareRef(other.inReplyTo)))?.conversation
    },
    [inboxEmails, threadMembers],
  )

  /** The folders backed by the paged inbound list, as opposed to ones loaded whole. */
  const isInboundFolder =
    folder === 'inbox' || folder === 'starred' || folder === 'snoozed' || folder === 'archived' ||
    folder === 'spam' || folder === 'trash'

  const [contactNames, setContactNames] = useState<ReadonlyMap<string, string>>(() => new Map())
  const showNames = namesShownIn(settings.showNames, folder)
  const knownNames = useMemo(() => {
    if (!showNames) return contactNames
    const names = new Map(contactNames)
    for (const mail of inboxEmails) {
      const name = senderName(mail.from)
      const address = parseAddress(mail.from).toLowerCase()
      if (name && !names.has(address)) names.set(address, name)
    }
    return names
  }, [showNames, contactNames, inboxEmails])

  const folderItems = useMemo(() => {
    const sentToItem = (entry: SentEmail) => ({
      id: entry.id,
      kind: 'sent' as const,
      primary: <>To: <PeopleNames people={entry.to} names={knownNames} preferNames={showNames} /></>,
      subject: entry.subject,
      snippet: '',
      addressed: 'direct' as const,
      risk: 'clean' as const,
      time:
        (folder === 'scheduled' || entry.delayed) && entry.scheduledAt
          ? new Date(entry.scheduledAt).getTime() > now
            ? `in ${formatCountdown(new Date(entry.scheduledAt).getTime() - now)}`
            : 'sending…'
          : formatRelative(entry.createdAt, now),
      unread: Boolean(entry.unread),
      starred: entry.starred,
      hasAttachment: (entry.attachmentCount ?? 0) > 0,
      opened: entry.opened,
      chip: (folder === 'scheduled' ? 'scheduled' : entry.delayed ? 'sending' : entry.isAuto ? 'automated' : null) as string | null,
      sendsAt: entry.delayed && entry.scheduledAt ? Date.parse(entry.scheduledAt) : null,
      threadCount: 1,
      latestAt: new Date(entry.createdAt).getTime(),
      labels: entry.labels ?? [],
    })
    if (isInboundFolder) {
      const visible = inboxEmails
        .filter(inboxFolderPredicate)
        .filter(matchesInbound)
        .filter(entry => !(folder === 'inbox' && hideForwarded && isAppNotification(entry.subject)))
        .filter(entry =>
          folder !== 'inbox' || Boolean(search.trim()) ||
          matchesInboxFilters(inboxFilters, { senders: [entry.from], subject: entry.subject, text: entry.text }) === showFiltered,
        )
        .filter(entry =>
          folder !== 'inbox' || listShow === 'all' || (listShow === 'unread' ? !entry.read : entry.attachments.length > 0),
        )
      const groups = new Map<string, InboundEmail[]>()
      for (const entry of visible) {
        const key = threadKeys.get(entry.id) ?? entry.id
        const list = groups.get(key)
        if (list) list.push(entry)
        else groups.set(key, [entry])
      }
      const inThreadFolder = (thread: ConversationRow) => {
        const asleep = Boolean(thread.snoozedUntil && Date.parse(thread.snoozedUntil) > Date.now())
        if (folder === 'spam') return thread.spamCount > 0
        if (folder === 'snoozed') return asleep
        if (folder === 'archived') return thread.archivedCount > 0
        if (folder === 'trash') return thread.trashedCount > 0
        if (folder === 'starred') return thread.starredCount > 0
        return thread.inboxCount > 0 && !asleep
      }
      const threadItems = threads.length > 0 && !search.trim()
        ? threads
            .filter(inThreadFolder)
            .filter(thread => !(folder === 'inbox' && hideForwarded && isAppNotification(thread.subject)))
            .map(thread => {
              const senders = Array.from(new Set(thread.senders.map(sender => personShort(sender, knownNames, showNames))))
              return {
                id: thread.latestId ?? thread.threadId,
                threadId: thread.threadId as string | null,
                kind: 'inbound' as const,
                primary: senders.length > 1 ? `${senders.slice(0, 2).join(', ')}${senders.length > 2 ? ` +${senders.length - 2}` : ''}` : <PeopleNames people={thread.senders.slice(0, 1)} names={knownNames} preferNames={showNames} />,
                peopleTitle: senders.length > 1 ? peopleTitle(thread.senders, knownNames, showNames) : undefined,
                subject: thread.subject,
                snippet: cleanSnippet(thread.snippet).slice(0, 120),
                time: formatRelative(thread.latestAt, now),
                unread: thread.unreadCount > 0,
                starred: thread.starredCount > 0,
                hasAttachment: thread.attachCount > 0,
                chip: null as string | null,
                addressed: thread.addressed ?? 'direct',
                risk: thread.risk ?? 'clean',
                threadCount: thread.count,
                latestAt: new Date(thread.latestAt).getTime(),
                labels: thread.labels,
                priority:
                  folder === 'inbox' && !showFiltered && priorityIds.has(thread.threadId) &&
                  (thread.unreadCount > 0 || selectedId === (thread.latestId ?? thread.threadId)),
              }
            })
        : null
      const inboundItems = threadItems ?? [...groups.values()].map(members => {
        const sorted = [...members].sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
        const latest = sorted[0]
        const senders = Array.from(new Set(members.map(member => personShort(member.from, knownNames, showNames))))
        // The preview reflects the newest message in the conversation — including our own
        // replies, which are stored separately from the inbound thread.
        const ownReplies = threadSentMembers(latest.id)
        const newestOwn = ownReplies.length
          ? ownReplies.reduce((newest, entry) => (new Date(entry.createdAt) > new Date(newest.createdAt) ? entry : newest))
          : null
        const ownIsNewest = Boolean(newestOwn && new Date(newestOwn.createdAt).getTime() > new Date(latest.receivedAt).getTime())
        const ownDetail = newestOwn ? detailCache[newestOwn.id] : null
        const ownSnippet = ownDetail ? htmlToSnippetText(ownDetail.html, ownDetail.text) : newestOwn?.subject ?? ''
        return {
          id: latest.id,
          threadId: null as string | null,
          kind: 'inbound' as const,
          primary: senders.length > 1 ? `${senders.slice(0, 2).join(', ')}${senders.length > 2 ? ` +${senders.length - 2}` : ''}` : <PeopleNames people={[latest.from]} names={knownNames} preferNames={showNames} />,
          peopleTitle: senders.length > 1 ? peopleTitle([...new Set(members.map(member => member.from))], knownNames, showNames) : undefined,
          subject: latest.subject,
          snippet: ownIsNewest
            ? `You: ${ownSnippet}`.slice(0, 120)
            : htmlToSnippetText(latest.html, latest.text).slice(0, 120),
          time: ownIsNewest && newestOwn ? formatRelative(newestOwn.createdAt, now) : formatRelative(latest.receivedAt, now),
          unread: members.some(member => !member.read),
          starred: members.some(member => member.starred),
          hasAttachment: members.some(member => member.attachments.length > 0),
          chip: null as string | null,
          // The row speaks for its newest message; the banner in the reader is per message.
          addressed: latest.addressed ?? 'direct',
          risk: members.some(member => member.risk === 'virus')
            ? 'virus'
            : members.some(member => member.risk === 'spam')
              ? 'spam'
              : members.some(member => member.risk === 'suspicious')
                ? 'suspicious'
                : 'clean',
          threadCount: new Set(members.map(member => providerEmailId(member.id))).size,
          latestAt: new Date(latest.receivedAt).getTime(),
          labels: Array.from(new Set(members.flatMap(member => member.labels))),
        }
      })
      const sentInFolder =
        folder === 'snoozed'
          ? deliveredEmails.filter(entry => sentAsleep(entry) && !entry.trashed)
          : folder === 'starred'
          ? deliveredEmails.filter(entry => entry.starred && !entry.trashed)
          : folder === 'archived'
            ? deliveredEmails.filter(entry => entry.archived && !entry.trashed)
            : folder === 'trash'
              ? deliveredEmails.filter(entry => entry.trashed)
              : []
      const sentItems = sentInFolder
        .filter(matchesSent)
        .map(entry => sentToItem(entry))
      const sorted = [...inboundItems, ...sentItems].sort((a, b) => b.latestAt - a.latestAt)
      const pinned = sorted.filter(item => 'priority' in item && item.priority)
      return pinned.length ? [...pinned, ...sorted.filter(item => !('priority' in item && item.priority))] : sorted
    }
    if (folder === 'drafts') {
      const showMailbox = mailboxAll && mailbox === 'all' && mailboxes.length > 1
      return drafts
        .filter(entry => matches(`${entry.data.subject} ${entry.data.to.join(' ')} ${wordsOf(entry)}`))
        .map(entry => ({
          id: entry.id,
          kind: 'draft' as const,
          primary: entry.data.to.length ? <PeopleNames people={entry.data.to} names={knownNames} preferNames={showNames} /> : '(no recipients)',
          subject: entry.data.subject || '(no subject)',
          snippet: [showMailbox && entry.mailbox ? mailboxes.find(option => option.address.toLowerCase() === entry.mailbox)?.name ?? entry.mailbox : '', wordsOf(entry).slice(0, 120)].filter(Boolean).join(' · '),
          time: formatRelative(entry.savedAt, now),
          unread: false,
          starred: false,
          hasAttachment: (entry.data.attachments?.length ?? 0) > 0,
          chip: 'draft' as string | null,
          threadCount: 1,
          latestAt: 0,
          labels: [] as string[],
        }))
    }
    const searched = folder === 'sent' && sentSearchResults
    const source = folder === 'scheduled' ? scheduledEmails : searched ? sentSearchResults : deliveredEmails
    const shown = source
      .filter(entry => searched || matches(`${entry.to.join(' ')} ${entry.subject}`))
      .filter(entry => !(folder === 'sent' && (entry.archived || entry.trashed || sentAsleep(entry))))
    if (folder !== 'sent') return shown.map(entry => sentToItem(entry))
    const conversations = new Map<string, SentEmail[]>()
    for (const entry of shown) {
      const key = entry.conversation ?? (entry.delayed ? pendingConversation(entry, shown) : undefined) ?? entry.id
      conversations.set(key, [...(conversations.get(key) ?? []), entry])
    }
    return [...conversations.values()].map(members => {
      const newest = members.reduce((latest, entry) => (Date.parse(entry.createdAt) > Date.parse(latest.createdAt) ? entry : latest))
      return {
        ...sentToItem(newest),
        unread: members.some(entry => entry.unread),
        starred: members.some(entry => entry.starred),
        hasAttachment: members.some(entry => (entry.attachmentCount ?? 0) > 0),
        opened: members.some(entry => entry.opened),
        threadCount: Math.max(members.length, ...members.map(entry => entry.conversationCount ?? 1)) + (members.some(entry => entry.conversation) ? members.filter(entry => !entry.conversation).length : 0),
        labels: [...new Set(members.flatMap(entry => entry.labels ?? []))],
      }
    })
  }, [knownNames, showNames, folder, isInboundFolder, inboxEmails, drafts, mailboxAll, mailbox, mailboxes, scheduledEmails, deliveredEmails, sentSearchResults, matches, matchesInbound, matchesSent, inboxFolderPredicate, threadKeys, now, hideForwarded, threadSentMembers, detailCache, threads, search, inboxFilters, showFiltered, listShow, priorityIds, selectedId, pendingConversation])
  const listItems = useMemo(
    () => (folder === 'inbox' || listShow === 'all' ? folderItems : folderItems.filter(item => (listShow === 'unread' ? item.unread : item.hasAttachment))),
    [folderItems, folder, listShow],
  )

  const listSettling = searching || sentSearching || ((mailboxLoading || !threadsResolved) && listItems.length === 0)
  const listRefreshing = !listSettling && (mailboxStale || mailboxLoading || !threadsResolved)

  const inboxFolder = isInboundFolder

  // Sent, drafts and scheduled really are lists of messages, so only the threaded folders
  // count in conversations. Where the folder total is known and the list has not reached
  // it, say both figures rather than let one grow silently towards the other.
  const loadedRows = listItems.length
  const listCountPaging = folderConversationTotal != null && loadedRows < folderConversationTotal
  const listCountFigure = listCountPaging
    ? `${loadedRows.toLocaleString()} of ${folderConversationTotal!.toLocaleString()}`
    : (folderConversationTotal ?? loadedRows).toLocaleString()
  const listRowNoun = (count: number) =>
    isInboundFolder || folder === 'sent' ? (count === 1 ? 'conversation' : 'conversations') : count === 1 ? 'message' : 'messages'
  const listCountUnit = !isInboundFolder
    ? listRowNoun(loadedRows)
    : listCountPaging
      ? 'conversations loaded'
      : (folderConversationTotal ?? loadedRows) === 1 ? 'conversation' : 'conversations'
  const listCountLoading = isInboundFolder ? !search.trim() && !threadsResolved : mailboxLoading && loadedRows === 0
  const listCountTitle = listCountLoading
    ? `Loading ${listRowNoun(2)}`
    : `${listCountFigure} ${listCountUnit}`

  const selectedInbound = selectedId ? inboxEmails.find(entry => entry.id === selectedId) ?? null : null
  const selectedSent =
    selectedId && !selectedInbound
      ? sentEmails.find(entry => entry.id === selectedId)
        ?? queuedSends.find(entry => entry.id === selectedId)
        ?? sentSearchResults?.find(entry => entry.id === selectedId)
        ?? null
      : null

  const selectedSentId = selectedSent?.id ?? null
  useEffect(() => {
    if (!selectedSentId || sentHistory[selectedSentId]) return
    fetch(`/api/mail/events?id=${encodeURIComponent(selectedSentId)}`, { headers: apiHeaders() })
      .then(response => response.json())
      .then(data => {
        if (data?.ok && Array.isArray(data.events)) setSentHistory(current => ({ ...current, [selectedSentId]: data.events }))
      })
      .catch(() => {})
  }, [selectedSentId, sentHistory, apiHeaders])
  const selectedDetail = selectedSent ? detailCache[selectedSent.id] ?? null : null
  const selectedSentConversation = useMemo(
    () => (selectedSent ? sentConversation(selectedSent) : []),
    [selectedSent, sentConversation],
  )

  const [earlierDismissed, setEarlierDismissed] = useState<string[]>([])
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_EARLIER_DISMISSED_KEY) ?? '[]')
      if (Array.isArray(saved)) setEarlierDismissed(saved.map(String))
    } catch {}
  }, [])
  const dismissEarlier = (key: string) => {
    const next = [...earlierDismissed.filter(entry => entry !== key), key].slice(-200)
    setEarlierDismissed(next)
    try {
      localStorage.setItem(LS_EARLIER_DISMISSED_KEY, JSON.stringify(next))
    } catch {}
  }

  const [inboxEarlier, setInboxEarlier] = useState<{ threadId: string; into: string; subject: string; latestAt: string; count: number } | null>(null)
  const selectedThreadId = selectedInbound?.threadId ?? null
  useEffect(() => {
    setInboxEarlier(null)
    if (!selectedThreadId) return
    const controller = new AbortController()
    fetch(`/api/mail/threads/earlier?threadId=${encodeURIComponent(selectedThreadId)}`, { headers: apiHeaders(), signal: controller.signal })
      .then(response => response.json())
      .then(data => {
        if (data?.ok && data.earlier) setInboxEarlier({ threadId: selectedThreadId, into: data.earlier.threadId, subject: data.earlier.subject, latestAt: data.earlier.latestAt, count: data.earlier.count })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [selectedThreadId, apiHeaders])

  const sentEarlier = useMemo(() => {
    const first = selectedSentConversation[0]
    if (!selectedSent || first?.kind !== 'sent' || first.sent.inReplyTo || first.sent.joinedTo) return null
    const own = sentGroupRoot.get(first.sent.id)
    const candidates = sentEmails
      .filter(entry => !entry.trashed && sentGroupRoot.get(entry.id) !== own)
      .map(entry => ({ id: entry.id, sender: entry.from, subject: entry.subject, at: entry.createdAt, fresh: !entry.inReplyTo }))
    const match = earlierConversation({ id: first.sent.id, sender: first.sent.from, subject: first.sent.subject, at: first.sent.createdAt, fresh: true }, candidates)
    return match ? { from: first.sent.id, into: match.id, subject: match.subject, latestAt: match.at } : null
  }, [selectedSent, selectedSentConversation, sentEmails, sentGroupRoot])

  const joinEarlierInbox = async (offer: { threadId: string; into: string }) => {
    const response = await fetch('/api/mail/threads/earlier', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ threadId: offer.threadId, into: offer.into }) }).catch(() => null)
    const data = await response?.json().catch(() => null)
    if (!data?.ok) {
      setSentFlash('Could not add it to that conversation. Try again.')
      window.setTimeout(() => setSentFlash(''), 2500)
      return
    }
    setInboxEarlier(null)
    setInboxEmails(list => list.map(item => (item.threadId === offer.threadId ? { ...item, threadId: offer.into } : item)))
    const joined = await fetch(`/api/mail/inbox?thread=${encodeURIComponent(offer.into)}&limit=200`, { headers: apiHeaders() })
      .then(result => result.json())
      .catch(() => null)
    if (joined?.ok && Array.isArray(joined.emails)) {
      const fresh = joined.emails as InboundEmail[]
      setInboxEmails(current => {
        const seen = new Set(current.map(entry => entry.id))
        return [...current, ...fresh.filter(entry => !seen.has(entry.id))]
      })
    }
    threadsConfirmed.current.clear()
    threadsFetch.current = null
    void loadThreads()
    setSentFlash('Added to the earlier conversation')
    window.setTimeout(() => setSentFlash(''), 2500)
  }

  const joinEarlierSent = async (offer: { from: string; into: string }) => {
    const response = await fetch('/api/mail/emails', { method: 'PATCH', headers: apiHeaders(), body: JSON.stringify({ ids: [offer.from], joinedTo: offer.into }) }).catch(() => null)
    const data = await response?.json().catch(() => null)
    if (!data?.ok) {
      setSentFlash('Could not add it to that conversation. Try again.')
      window.setTimeout(() => setSentFlash(''), 2500)
      return
    }
    setSentEmails(list => list.map(item => (item.id === offer.from ? { ...item, joinedTo: offer.into } : item)))
    void loadSent()
    setSentFlash('Added to the earlier conversation')
    window.setTimeout(() => setSentFlash(''), 2500)
  }

  const renderEarlierOffer = (offer: { key: string; subject: string; latestAt: string; join: () => void } | null) => {
    if (!offer || earlierDismissed.includes(offer.key)) return null
    const when = new Date(offer.latestAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    return (
      <div className={styles.earlierBanner} role="status">
        <span>
          An earlier conversation, <strong>{offer.subject}</strong>, from the same sender was last active on {when}. Add this to it?
        </span>
        <button type="button" className={styles.remoteShow} onClick={offer.join}>
          Add to conversation
        </button>
        <button type="button" className={styles.earlierDismiss} onClick={() => dismissEarlier(offer.key)}>
          Keep separate
        </button>
      </div>
    )
  }

  const answeredLoads = useRef(new Set<string>())
  const answeredRef = selectedSent?.inReplyTo ?? null
  const answeredLoaded = selectedSentConversation.some(item => item.kind === 'inbound')
  useEffect(() => {
    if (!answeredRef || answeredLoaded || answeredLoads.current.has(answeredRef)) return
    answeredLoads.current.add(answeredRef)
    fetch(`/api/mail/inbox?answers=${encodeURIComponent(answeredRef)}&limit=200`, { headers: apiHeaders() })
      .then(response => response.json())
      .then(data => {
        if (!data?.ok || !Array.isArray(data.emails) || !data.emails.length) return
        const fresh = data.emails as InboundEmail[]
        setInboxEmails(current => {
          const seen = new Set(current.map(entry => entry.id))
          return [...current, ...fresh.filter(entry => !seen.has(entry.id))]
        })
      })
      .catch(() => answeredLoads.current.delete(answeredRef))
  }, [answeredRef, answeredLoaded, apiHeaders])

  useEffect(() => {
    for (const item of selectedSentConversation) {
      if (item.kind === 'sent' && !detailCache[item.sent.id]) loadSentDetail(item.sent.id)
    }
  }, [selectedSentConversation, detailCache, loadSentDetail])

  const selectedIsThread = selectedInbound ? unifiedThread(selectedInbound.id).length > 1 : false

  const selectedRisky = Boolean(selectedInbound?.risk && selectedInbound.risk !== 'clean')
  useEffect(() => {
    setShowRemote(settings.showRemoteImages && !selectedRisky)
    setShowFullHeaders(false)
    setReaderMode('preview')
    setLabelMenuOpen(false)
  }, [selectedId, settings.showRemoteImages, selectedRisky])

  // Auto-open the newest message in the conversation — which may be one of our own replies,
  // so it's the last item of the unified thread rather than the latest inbound.
  const autoOpenId = useMemo(() => {
    if (!selectedId) return null
    const items = unifiedThread(selectedId)
    return items[items.length - 1]?.id ?? selectedId
  }, [selectedId, unifiedThread])

  useEffect(() => {
    setThreadExpanded(autoOpenId ? new Set([autoOpenId]) : new Set())
    setThreadCollapsedAll(false)
  }, [autoOpenId])

  useEffect(() => {
    setAttachBar('open')
  }, [selectedId])

  // Reserve exactly as much room as the floating strip occupies, so the end of the message
  // stays reachable instead of sitting underneath it.
  useEffect(() => {
    const node = attachBarRef.current
    if (!node) {
      setAttachBarHeight(0)
      return
    }
    const measure = () => setAttachBarHeight(node.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [attachBar, selectedId, readerMode, inboundAttachments, attachmentsComplete])

  useEffect(() => {
    setSelectedBulk(new Set())
  }, [folder])

  useEffect(() => {
    const node = actingBarRef.current
    if (!node) {
      setActingBarHeight(0)
      return
    }
    const measure = () => setActingBarHeight(node.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [actingAs])

  useEffect(() => {
    if (!selectedSent || detailCache[selectedSent.id]) return
    loadSentDetail(selectedSent.id, true)
  }, [selectedSent, detailCache, loadSentDetail])

  // Pull bodies for the sent replies inside the selected conversation, so they render inline.
  useEffect(() => {
    if (!selectedInbound) return
    for (const sent of threadSentMembers(selectedInbound.id)) {
      if (!detailCache[sent.id]) loadSentDetail(sent.id)
    }
  }, [selectedInbound, threadSentMembers, detailCache, loadSentDetail])

  // Imported archives keep HTML out of the database (in the bucket, or in the primary row of a
  // shared copy). The plain-text body shows at once; the HTML is fetched when the message opens.
  const bodyRequests = useRef<Set<string>>(new Set())
  const bodyPrefetches = useRef<Map<string, Promise<Record<string, unknown> | null>>>(new Map())
  const prefetchBody = (id: string) => {
    if (bodyPrefetches.current.has(id) || bodyRequests.current.has(id)) return
    const loaded = inboxEmails.find(entry => entry.id === id)
    if (loaded && loaded.html !== null && !(loaded.inlineImages === undefined && /cid:/i.test(loaded.html ?? ''))) return
    const pending = fetch(`/api/mail/inbox/body?id=${encodeURIComponent(id)}`, { headers: apiHeaders() })
      .then(response => response.json() as Promise<Record<string, unknown>>)
      .catch(() => null)
    bodyPrefetches.current.set(id, pending)
    void pending.then(data => {
      if (!data?.ok) bodyPrefetches.current.delete(id)
    })
  }
  const takeBody = useEffectEvent((id: string): Promise<Record<string, unknown> | null> => {
    const pending = bodyPrefetches.current.get(id)
    bodyPrefetches.current.delete(id)
    return (
      pending ??
      fetch(`/api/mail/inbox/body?id=${encodeURIComponent(id)}`, { headers: apiHeaders() }).then(
        response => response.json() as Promise<Record<string, unknown>>,
      )
    )
  })
  const [bodyMissing, setBodyMissing] = useState<Set<string>>(() => new Set())
  const [bodyFetched, setBodyFetched] = useState<Set<string>>(() => new Set())
  const [bodyRetry, setBodyRetry] = useState(0)
  useEffect(() => {
    const onBackOnline = () => setBodyRetry(count => count + 1)
    window.addEventListener('mailbox:back-online', onBackOnline)
    return () => window.removeEventListener('mailbox:back-online', onBackOnline)
  }, [])
  useEffect(() => {
    if (!selectedInbound) return
    for (const member of threadMembers(selectedInbound.id)) {
      const unresolvedImages = member.inlineImages === undefined && /cid:/i.test(member.html ?? '')
      if ((member.html !== null && !unresolvedImages) || bodyRequests.current.has(member.id)) continue
      bodyRequests.current.add(member.id)
      const missed = () => {
        bodyRequests.current.delete(member.id)
        setBodyFetched(current => (current.has(member.id) ? current : new Set(current).add(member.id)))
        setBodyMissing(current => (current.has(member.id) ? current : new Set(current).add(member.id)))
      }
      takeBody(member.id)
        .then(data => {
          if (!data?.ok) return missed()
          setBodyFetched(current => (current.has(member.id) ? current : new Set(current).add(member.id)))
          setBodyMissing(current => {
            if (!current.has(member.id)) return current
            const next = new Set(current)
            next.delete(member.id)
            return next
          })
          setInboxEmails(list =>
            list.map(entry =>
              entry.id === member.id
                ? {
                    ...entry,
                    html: (data.html as string | null) ?? entry.html,
                    text: (data.text as string | null) ?? entry.text,
                    inlineImages: (data.inlineImages as Record<string, string> | undefined) ?? entry.inlineImages,
                  }
                : entry,
            ),
          )
        })
        .catch(missed)
    }
  }, [selectedInbound, threadMembers, apiHeaders, bodyRetry])

  useEffect(() => {
    if (!selectedInbound) return
    const members = threadMembers(selectedInbound.id)
    for (const member of members) {
      if (!member.attachments.length || inboundAttachments[member.id]) continue
      fetch(`/api/mail/inbox/attachments?id=${encodeURIComponent(member.id)}`, { headers: apiHeaders() })
        .then(response => response.json())
        .then(data => {
          if (!data.ok) return
          setInboundAttachments(cache => ({ ...cache, [member.id]: data.attachments }))
          if (data.complete) setAttachmentsComplete(done => new Set(done).add(member.id))
        })
        .catch(() => {})
    }
  }, [selectedInbound, threadMembers, inboundAttachments, apiHeaders])

  /**
   * Every selection bumps this. A conversation fetch that finishes after a later selection
   * finds the number moved on and does nothing — otherwise clicking B while A was still
   * loading showed A's skeleton over B and then replaced B with A when A arrived.
   */
  const openSeq = useRef(0)
  const openController = useRef<AbortController | null>(null)
  // A conversation that failed to open keeps its place: the pane stays on it with the reason
  // and a retry, rather than falling back to whatever was open before the click.
  const [openFailed, setOpenFailed] = useState<{ threadId: string; latestId: string; reason: string } | null>(null)
  const cancelThreadOpen = () => {
    openSeq.current += 1
    openController.current?.abort()
    openController.current = null
    setThreadOpening(null)
    setOpenFailed(null)
  }

  const closeReader = () => {
    cancelThreadOpen()
    setReaderOpenMobile(false)
    if (!listHidden) setSelectedId(null)
  }

  const openThread = async (threadId: string, latestId: string, unread = false) => {
    setOpenFailed(null)
    prefetchBody(latestId)
    const unreadHidden = unread && !threadCopies(latestId).some(entry => !entry.read)
    if (unreadHidden || !inboxEmails.some(entry => entry.id === latestId)) {
      const seq = ++openSeq.current
      setThreadOpening(threadId)
      setReaderOpenMobile(true)
      const controller = new AbortController()
      openController.current = controller
      let timedOut = false
      const giveUp = window.setTimeout(() => {
        timedOut = true
        controller.abort()
      }, 15000)
      const failed = (reason: string) => {
        setThreadOpening(null)
        setSelectedId(null)
        setOpenFailed({ threadId, latestId, reason })
      }
      try {
        const response = await fetch(`/api/mail/inbox?thread=${encodeURIComponent(threadId)}&limit=200`, {
          headers: apiHeaders(),
          signal: controller.signal,
        })
        const data = await response.json().catch(() => null)
        if (seq !== openSeq.current) return
        if (data?.ok && Array.isArray(data.emails)) {
          const fresh = data.emails as InboundEmail[]
          setInboxEmails(current => {
            const seen = new Set(current.map(entry => entry.id))
            return [...current, ...fresh.filter(entry => !seen.has(entry.id))]
          })
          const knownUnread = new Set(threadCopies(latestId).filter(entry => !entry.read).map(entry => entry.id))
          const unreadFresh = fresh.filter(entry => !entry.read && !knownUnread.has(entry.id)).map(entry => entry.id)
          if (unreadFresh.length) setInboundFlag(unreadFresh, { read: true })
        } else {
          return failed(data?.error || describeHttp(response.status))
        }
      } catch (err) {
        if (seq !== openSeq.current) return
        console.warn('[mail] thread load failed', err)
        return failed(
          timedOut
            ? 'It took too long to arrive. The connection may be slow.'
            : 'The connection dropped before it arrived.',
        )
      } finally {
        window.clearTimeout(giveUp)
        if (openController.current === controller) openController.current = null
      }
      setThreadOpening(null)
    }
    openInbound(latestId)
  }

  const retryFailedOpen = useEffectEvent(() => {
    if (openFailed) void openThread(openFailed.threadId, openFailed.latestId)
  })
  useEffect(() => {
    const onBackOnline = () => retryFailedOpen()
    window.addEventListener('mailbox:back-online', onBackOnline)
    return () => window.removeEventListener('mailbox:back-online', onBackOnline)
  }, [])

  const openInbound = (id: string) => {
    cancelThreadOpen()
    if (composeOpen && composeExpanded && !isPhone) setComposeExpanded(false)
    else if (composeOpen && !composeHasRoom()) setComposeMinimised(true)
    setSelectedId(id)
    setReaderOpenMobile(true)
    const unreadIds = threadCopies(id).filter(member => !member.read).map(member => member.id)
    if (unreadIds.length) {
      setInboundFlag(unreadIds, { read: true })
    }
  }

  type InboundFlagPatch = Partial<Pick<InboundEmail, 'read' | 'starred' | 'archived' | 'trashed'>>
  const setInboundFlagRef = useRef<(ids: string[], flags: InboundFlagPatch) => void>(() => {})
  const threadIdsRef = useRef<(id: string) => string[]>(id => [id])

  /**
   * Moves mail into or out of quarantine. Both directions teach: marking spam counts
   * against the sender, rescuing counts for them, and the next message from that domain
   * is judged with the answer already in hand.
   */
  const [trustingId, setTrustingId] = useState<string | null>(null)
  const trustSender = useCallback(
    async (entry: InboundEmail) => {
      setTrustingId(entry.id)
      const response = await fetch('/api/mail/inbox', {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ ids: [entry.id], trust: true }),
      }).catch(() => null)
      const data = await response?.json().catch(() => null)
      setTrustingId(null)
      if (!data?.ok) {
        setSentFlash('Could not trust this sender. Try again.')
        window.setTimeout(() => setSentFlash(''), 2500)
        return
      }
      const cleared = new Set<string>([entry.id, ...((data.ids as string[] | undefined) ?? [])])
      setInboxEmails(list => list.map(item => (cleared.has(item.id) ? { ...item, risk: 'clean', riskReasons: [] } : item)))
      const domain = parseAddress(entry.from).split('@')[1] ?? 'this sender'
      setSentFlash(`Mail from ${domain} is trusted now`)
      window.setTimeout(() => setSentFlash(''), 2500)
      threadsConfirmed.current.clear()
      threadsFetch.current = null
      loadThreads()
    },
    [apiHeaders, loadThreads],
  )

  const inboxEmailsRef = useRef(inboxEmails)
  const sentEmailsRef = useRef(sentEmails)
  useEffect(() => {
    inboxEmailsRef.current = inboxEmails
    sentEmailsRef.current = sentEmails
  }, [inboxEmails, sentEmails])
  const markSpamRef = useRef<(ids: string[], spam: boolean) => Promise<void>>(async () => {})

  const markSpam = useCallback(
    async (ids: string[], spam: boolean) => {
      if (!ids.length) return
      rememberUndo(spam ? 'Marked as spam' : 'Moved back to the inbox', () => void markSpamRef.current(ids, !spam), false)
      setInboxEmails(list => list.map(entry => (ids.includes(entry.id) ? { ...entry, spam } : entry)))
      setSelectedId(null)
      setSelectedBulk(new Set())
      try {
        await fetch('/api/mail/inbox', {
          method: 'PATCH',
          headers: apiHeaders(),
          body: JSON.stringify({ ids, spam }),
        })
      } catch {}
      setSentFlash(spam ? 'Moved to Spam' : 'Moved back to the inbox')
      window.setTimeout(() => setSentFlash(''), 2500)
      // The refresh dedupes on folder+query, which is unchanged here — clearing the key is
      // what lets the list re-read the folder the message just left.
      inboxFetch.current = null
      refreshInbox()
      loadThreads()
      loadCounts(true)
    },
    [apiHeaders, rememberUndo],
  )
  useEffect(() => { markSpamRef.current = markSpam }, [markSpam])

  const setInboundFlag = useCallback(
    (ids: string[], flags: Partial<Pick<InboundEmail, 'read' | 'starred' | 'archived' | 'trashed'>>) => {
      if (flags.archived !== undefined || flags.trashed !== undefined || flags.starred !== undefined || flags.read === false) {
        const before = inboxEmailsRef.current.filter(entry => ids.includes(entry.id))
        const keys = Object.keys(flags) as Array<keyof typeof flags>
        rememberUndo(flagUndoLabel(flags), () => {
          const groups = new Map<string, { ids: string[]; flags: typeof flags }>()
          for (const entry of before) {
            const restore = Object.fromEntries(keys.map(key => [key, entry[key]])) as typeof flags
            const groupKey = JSON.stringify(restore)
            const group = groups.get(groupKey)
            if (group) group.ids.push(entry.id)
            else groups.set(groupKey, { ids: [entry.id], flags: restore })
          }
          groups.forEach(group => setInboundFlagRef.current(group.ids, group.flags))
        }, flags.starred === undefined)
      }
      if (flags.read === true) ids.forEach(id => pendingRead.current.add(id))
      // Adjust the badge here rather than re-counting: a full count reads the whole
      // mailbox, and the figure has to move the moment a message is opened.
      setInboxEmails(list => {
        if (flags.read !== undefined) {
          const changed = list.filter(
            entry => ids.includes(entry.id) && entry.read !== flags.read && !entry.archived && !entry.trashed,
          ).length
          if (changed) {
            setServerCounts(current =>
              current
                ? { ...current, unread: Math.max(0, current.unread + (flags.read ? -changed : changed)) }
                : current,
            )
          }
        }
        setThreads(rows => applyThreadFlagDeltas(rows, list, ids, flags))
        return list.map(entry => (ids.includes(entry.id) ? { ...entry, ...flags } : entry))
      })
      fetch('/api/mail/inbox', {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ ids, ...flags }),
      })
        .catch(() => {})
        .finally(() => {
          if (flags.read === true) ids.forEach(id => pendingRead.current.delete(id))
          // The starred tally counts conversations, not messages, so it cannot be derived
          // from the ids alone — the server says what it is now.
          if (flags.starred !== undefined || (flags.read !== undefined && showFilteredRef.current)) loadCounts(true)
        })
    },
    [apiHeaders, setThreads, rememberUndo],
  )

  /**
   * A row stands for a conversation, and the messages under it may not be loaded, so the
   * id the row carries is often not enough to act on. Naming the thread lets the server
   * find its messages; a row with no thread falls back to the ids we do hold.
   */
  const commitRowFlags = useCallback(
    (id: string, threadId: string | null, flags: Partial<Pick<InboundEmail, 'archived' | 'trashed'>>) => {
      if (!threadId) {
        setInboundFlag(threadIds(id), flags)
        return
      }
      const inverse = Object.fromEntries(Object.entries(flags).map(([key, value]) => [key, !value]))
      rememberUndo(flagUndoLabel(flags), () => swipeCommitRef.current(id, threadId, inverse))
      setInboxEmails(list =>
        list.map(entry => (threadKeys.get(entry.id) === threadKeys.get(id) ? { ...entry, ...flags } : entry)),
      )
      moveThread(threadId, thread => applyThreadMove(thread, flags))
      fetch('/api/mail/inbox', {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ threadId, mailbox: threadScope, ...flags }),
      })
        .then(() => loadCounts(true))
        .catch(() => {})
    },
    [apiHeaders, setInboundFlag, threadIds, threadKeys, loadCounts, moveThread, rememberUndo, threadScope],
  )
  /**
   * The row carries the newest message's id, but the star belongs to the conversation —
   * starring the newest message leaves an older starred one lit and the row never clears.
   */
  const toggleRowStar = useCallback(
    (id: string, threadId: string | null, starred: boolean) => {
      if (!threadId) {
        setInboundFlag(threadIds(id), { starred })
        return
      }
      setInboxEmails(list =>
        list.map(entry => (threadKeys.get(entry.id) === threadKeys.get(id) ? { ...entry, starred } : entry)),
      )
      setThreads(list =>
        list.map(thread =>
          thread.threadId === threadId
            ? { ...thread, starredCount: starred ? Math.max(1, thread.count) : 0 }
            : thread,
        ),
      )
      setServerCounts(current =>
        current ? { ...current, starred: Math.max(0, current.starred + (starred ? 1 : -1)) } : current,
      )
      fetch('/api/mail/inbox', {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ threadId, mailbox: threadScope, starred }),
      })
        .then(() => loadCounts(true))
        .catch(() => {})
    },
    [apiHeaders, setInboundFlag, threadIds, threadKeys, loadCounts, setThreads, threadScope],
  )

  useEffect(() => { swipeCommitRef.current = commitRowFlags }, [commitRowFlags])
  useEffect(() => { setInboundFlagRef.current = setInboundFlag }, [setInboundFlag])

  const setSentFlagRef = useRef<(ids: string[], flags: Partial<Pick<SentEmail, 'starred' | 'archived' | 'trashed' | 'unread' | 'snoozedUntil'>>) => void>(() => {})

  const isSentId = useCallback(
    (id: string) => sentEmails.some(entry => entry.id === id) || Boolean(sentSearchResults?.some(entry => entry.id === id)),
    [sentEmails, sentSearchResults],
  )

  const sentGroupIds = useCallback(
    (id: string) => {
      const pool = [...sentEmails, ...(sentSearchResults ?? [])]
      const key = pool.find(entry => entry.id === id)?.conversation
      if (!key) return [id]
      return [...new Set([id, ...pool.filter(entry => entry.conversation === key).map(entry => entry.id)])]
    },
    [sentEmails, sentSearchResults],
  )

  const setSentFlag = useCallback(
    (ids: string[], flags: Partial<Pick<SentEmail, 'starred' | 'archived' | 'trashed' | 'unread' | 'labels' | 'snoozedUntil'>>) => {
      const undoable =
        flags.archived !== undefined || flags.trashed !== undefined || flags.starred !== undefined || flags.snoozedUntil !== undefined || flags.unread === true
      if (undoable && flags.labels === undefined) {
        const before = sentEmailsRef.current.filter(entry => ids.includes(entry.id))
        const keys = Object.keys(flags) as Array<'starred' | 'archived' | 'trashed' | 'unread' | 'snoozedUntil'>
        const label = flags.snoozedUntil !== undefined ? (flags.snoozedUntil ? 'Snoozed' : 'Woken up') : flagUndoLabel({ ...flags, read: flags.unread ? false : undefined })
        rememberUndo(label, () =>
          before.forEach(entry =>
            setSentFlagRef.current([entry.id], Object.fromEntries(keys.map(key => [key, entry[key] ?? (key === 'snoozedUntil' ? null : false)]))),
          ), flags.starred === undefined)
      }
      setSentEmails(list => list.map(entry => (ids.includes(entry.id) ? { ...entry, ...flags } : entry)))
      setSentSearchResults(results => (results ? results.map(entry => (ids.includes(entry.id) ? { ...entry, ...flags } : entry)) : results))
      fetch('/api/mail/emails', {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ ids, ...flags }),
      }).catch(() => {})
    },
    [apiHeaders, rememberUndo],
  )
  useEffect(() => { setSentFlagRef.current = setSentFlag }, [setSentFlag])

  useEffect(() => {
    if (!selectedSent?.unread) return
    setSentFlag([selectedSent.id], { unread: false })
  }, [selectedSent?.id, selectedSent?.unread, setSentFlag])

  const toggleLabel = useCallback(
    (id: string, labelId: string) => {
      setInboxEmails(list =>
        list.map(entry => {
          if (entry.id !== id) return entry
          const labels = entry.labels.includes(labelId)
            ? entry.labels.filter(label => label !== labelId)
            : [...entry.labels, labelId]
          fetch('/api/mail/inbox', {
            method: 'PATCH',
            headers: apiHeaders(),
            body: JSON.stringify({ id, labels }),
          }).catch(() => {})
          return { ...entry, labels }
        }),
      )
    },
    [apiHeaders],
  )

  const toggleBulk = useCallback((id: string) => {
    setSelectedBulk(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // One selection can hold inbound and sent items (e.g. Archive/Trash/Starred),
  // so route each selected id to the right store and expand threads.
  const bulkFlag = useCallback(
    (flags: { read?: boolean; starred?: boolean; archived?: boolean; trashed?: boolean }) => {
      const ids = Array.from(selectedBulk)
      const inboundIds: string[] = []
      const sentIds: string[] = []
      for (const id of ids) {
        if (inboxEmails.some(entry => entry.id === id)) inboundIds.push(...threadIds(id))
        else if (isSentId(id)) sentIds.push(...sentGroupIds(id))
      }
      if (inboundIds.length) setInboundFlag(Array.from(new Set(inboundIds)), flags)
      if (sentIds.length) {
        const sentFlags: { starred?: boolean; archived?: boolean; trashed?: boolean } = {}
        if (flags.starred !== undefined) sentFlags.starred = flags.starred
        if (flags.archived !== undefined) sentFlags.archived = flags.archived
        if (flags.trashed !== undefined) sentFlags.trashed = flags.trashed
        if (Object.keys(sentFlags).length) setSentFlag(sentIds, sentFlags)
      }
      setSelectedBulk(new Set())
    },
    [selectedBulk, inboxEmails, isSentId, sentGroupIds, threadIds, setInboundFlag, setSentFlag],
  )

  const bulkDeleteDrafts = useCallback(() => {
    const ids = new Set(selectedBulk)
    ids.forEach(id => deleteStashItem('draft', id, apiHeaders()))
    setDrafts(current => current.filter(entry => !ids.has(entry.id)))
    if (selectedId && ids.has(selectedId)) setSelectedId(null)
    setSelectedBulk(new Set())
  }, [selectedBulk, apiHeaders, selectedId])

  const bulkCancelScheduled = useCallback(async () => {
    const ids = Array.from(selectedBulk)
    if (!ids.length) return
    // Two kinds of waiting message, two places to cancel it: one this app is holding, and
    // one a provider still has from before the queue was ours.
    const queuedIds = new Set(queuedSends.map(entry => entry.id))
    await Promise.all(
      ids.map(id =>
        queuedIds.has(id)
          ? fetch(`/api/mail/scheduled?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: apiHeaders() }).catch(() => {})
          : fetch(`/api/mail/emails/${id}`, { method: 'DELETE', headers: apiHeaders() }).catch(() => {}),
      ),
    )
    setSelectedBulk(new Set())
    setSentFlash('Canceled')
    window.setTimeout(() => setSentFlash(''), 2500)
    loadSent()
    loadQueued()
  }, [selectedBulk, apiHeaders, loadSent, loadQueued, queuedSends])

  // Admin: bulk-reassign the selection to a mailbox (routes inbound + sent ids separately).
  const bulkAssign = useCallback(
    async (ownerAddress: string) => {
      const ids = Array.from(selectedBulk)
      if (!ids.length || !ownerAddress) return
      const inboundIds = ids.filter(id => inboxEmails.some(entry => entry.id === id))
      const sentIds = ids.filter(isSentId)
      await Promise.all([
        inboundIds.length
          ? fetch('/api/mail/inbox', { method: 'PATCH', headers: apiHeaders(), body: JSON.stringify({ ids: inboundIds, owner: ownerAddress }) })
          : Promise.resolve(),
        sentIds.length
          ? fetch('/api/mail/emails', { method: 'PATCH', headers: apiHeaders(), body: JSON.stringify({ ids: sentIds, owner: ownerAddress }) })
          : Promise.resolve(),
      ])
      setSelectedBulk(new Set())
      refreshAll()
    },
    [selectedBulk, inboxEmails, isSentId, apiHeaders, refreshAll],
  )

  const contactBook = useRef<{ contacts: BookContact[]; complete: boolean; loadedAt: number } | null>(null)
  const contactBookLoad = useRef<Promise<void> | null>(null)
  const loadContactBook = useCallback(() => {
    contactBookLoad.current ??= fetch('/api/mail/contacts?all=1', { headers: apiHeaders() })
      .then(response => response.json())
      .then(data => {
        if (!data.ok) return
        contactBook.current = { contacts: data.contacts, complete: Boolean(data.complete), loadedAt: Date.now() }
        const named = (data.contacts as BookContact[]).filter(contact => contact.name)
        setContactNames(new Map(named.map(contact => [contact.email.toLowerCase(), contact.name as string])))
      })
      .catch(() => {})
      .finally(() => {
        contactBookLoad.current = null
      })
    return contactBookLoad.current
  }, [apiHeaders])

  const suggestContacts = useCallback(
    async (query: string): Promise<BookContact[]> => {
      const searchServer = async () => {
        try {
          const response = await fetch(`/api/mail/contacts?q=${encodeURIComponent(query)}`, { headers: apiHeaders() })
          const data = await response.json()
          return (data.ok ? data.contacts : []) as BookContact[]
        } catch {
          return []
        }
      }
      const book = contactBook.current
      if (!book) {
        void loadContactBook()
        return searchServer()
      }
      if (Date.now() - book.loadedAt > CONTACT_BOOK_STALE_MS) void loadContactBook()
      const local = matchContacts(book.contacts, query, CONTACT_SUGGESTION_COUNT)
      if (book.complete || local.length >= CONTACT_SUGGESTION_COUNT) return local
      return mergeContacts(local, await searchServer(), CONTACT_SUGGESTION_COUNT)
    },
    [apiHeaders, loadContactBook],
  )

  useEffect(() => {
    if (isLoggedIn && (composeOpen || replyBar)) void loadContactBook()
  }, [isLoggedIn, composeOpen, replyBar, loadContactBook])

  useEffect(() => {
    const fresh = contactBook.current && Date.now() - contactBook.current.loadedAt < CONTACT_BOOK_STALE_MS
    if (isLoggedIn && showNames && !fresh) void loadContactBook()
  }, [isLoggedIn, showNames, loadContactBook])

  const saveSettings = useCallback(
    (next: MailSettings) => {
      setMailSettings(next)
      fetch('/api/mail/settings', {
        method: 'PUT',
        headers: apiHeaders(),
        body: JSON.stringify(next),
      }).catch(() => {})
    },
    [apiHeaders],
  )

  const changeInboxFilters = useCallback(
    async (next: InboxFilter[]) => {
      const nextSettings = { ...settings, inboxFilters: next }
      setMailSettings(nextSettings)
      if (!next.length) setShowFiltered(false)
      await fetch('/api/mail/settings', { method: 'PUT', headers: apiHeaders(), body: JSON.stringify(nextSettings) }).catch(() => {})
      threadsConfirmed.current.clear()
      threadsFetch.current = null
      await Promise.all([loadThreads(), loadCounts(true)])
    },
    [settings, apiHeaders, loadThreads, loadCounts],
  )

  const defaultFontNote = (patch: Partial<BaseFont>) =>
    patch.family
      ? `${patch.family} is now your default font`
      : patch.size
        ? `${patch.size.replace('px', '')} is now your default text size`
        : `${patch.lineSpacing} is now your default line height`
  const setDefaultFont = (patch: Partial<BaseFont>) => {
    saveSettings({ ...settings, defaultFont: { ...(settings.defaultFont ?? EMPTY_FONT), ...patch } })
    setSentFlash(defaultFontNote(patch))
    window.setTimeout(() => setSentFlash(''), 2500)
  }
  const stageDefaultFont = (patch: Partial<BaseFont>) =>
    setMailSettings(current => ({ ...current, defaultFont: { ...(current.defaultFont ?? EMPTY_FONT), ...patch } }))

  const writingSettings = useMemo(() => writingSettingsFrom(settings.writing), [settings.writing])
  const saveWriting = useCallback((next: WritingSettings) => saveSettings({ ...settings, writing: next }), [saveSettings, settings])
  const saveTemplate = useCallback(
    (template: MailTemplate) => {
      setTemplates(list => [...list.filter(entry => entry.id !== template.id), template])
      void putStash('template', template.id, template, apiHeaders())
    },
    [apiHeaders],
  )
  const deleteTemplate = useCallback(
    (id: string) => {
      setTemplates(list => list.filter(entry => entry.id !== id))
      deleteStashItem('template', id, apiHeaders())
    },
    [apiHeaders],
  )
  const saveCompanyWords = useCallback(
    (words: string[]) => {
      setCompanyWords(words)
      fetch('/api/mail/workspace-dictionary', { method: 'PUT', headers: apiHeaders(), body: JSON.stringify({ words }) }).catch(() => {})
    },
    [apiHeaders],
  )
  const confirmIssues = useCallback(
    async (issues: SendIssue[]) =>
      issues.length === 0 ||
      confirm({
        title: 'Before you send',
        body: (
          <ul className={styles.sendIssues}>
            {issues.map(issue => (
              <li key={issue.kind}>{issue.message}</li>
            ))}
          </ul>
        ),
        confirmLabel: 'Send anyway',
      }),
    [confirm],
  )

  const resetSignature = useCallback(async () => {
    const agreed = await confirm({
      title: 'Use the workspace signature?',
      body: <>Your own wording is replaced by the workspace signature, which then follows any change to its details.</>,
      confirmLabel: 'Use the workspace one',
      danger: true,
    })
    if (!agreed) return
    setMailSettings(current => ({ ...current, signature: '' }))
  }, [confirm])

  const closeSettings = useCallback(() => {
    saveSettings(settings)
    if (companySignatureEdited) {
      void fetch('/api/mail/workspace-signature', {
        method: 'PUT',
        headers: apiHeaders(),
        body: JSON.stringify({ signature: companySignature, logo: companyLogo }),
      }).catch(() => {})
      setCompanySignatureEdited(false)
    }
    setSettingsOpen(false)
  }, [saveSettings, settings, companySignature, companyLogo, companySignatureEdited, apiHeaders])

  // Absolute, because the recipient's mail client has no idea what our origin is.
  const absoluteLogo = (path: string) =>
    path.startsWith('http') ? path : `${typeof window === 'undefined' ? '' : window.location.origin}${path}`
  // Nobody should send mail signed as "the team". A mailbox with nothing written of its
  // own gets the house signature under its own name, in the form the firm already uses.
  const identityFor = {
    name: settings.senderName.trim() || account?.name || '',
    email: account?.address || email || '',
    mobile: settings.mobile.trim(),
  }
  const houseSignature = companySignature.trim()
    ? fillSignature(companySignature, identityFor)
    : defaultSignature(identityFor.name, identityFor.email, identityFor.mobile || undefined, CLIENT_BRAND)
  const ownSignature = settings.signature.trim()
  const signatureBody = ownSignature || houseSignature
  // A hand-written signature replaces the house one wholesale, mark included, so the firm's
  // mark goes back on top unless that signature already carries an image of its own.
  const signatureMarkSrc = /<img\b/i.test(signatureBody) ? '' : settings.signatureLogo || companyLogo || CLIENT_BRAND.markUrl
  const signatureLogoHtml = signatureMarkSrc
    ? `<div style="margin-bottom:12px;"><img src="${absoluteLogo(signatureMarkSrc)}" alt="${escapeHtml(CLIENT_BRAND.name)}" width="200" style="${clientSignatureMarkStyle(200)}" /></div>`
    : ''
  const signatureHtml = `<div style="margin-top:26px;padding-top:18px;border-top:1px solid #E8E2F4;line-height:1;">${signatureLogoHtml}${tightenSignature(asRichHtml(dropUnreachableImages(signatureBody)))}</div>`
  const signatureText = `\n\n${htmlToPlainText(asRichHtml(signatureBody))}`
  // Airy is not only more room: it is the setting for someone who never wants to see the
  // source of a message or how it was authenticated.
  const plainSpoken = settings.density === 'relaxed'
  useEffect(() => {
    if (!plainSpoken) return
    setReaderMode(current => (current === 'html' || current === 'raw' ? 'preview' : current))
    setReplyMode(current => (current === 'html' || current === 'raw' ? 'write' : current))
  }, [plainSpoken])
  const fontCss = fontFaceCss(settings.fonts ?? [], CLIENT_BRAND.publicUrl)
  const defaultFont = settings.defaultFont ?? EMPTY_FONT
  const readerSpacing = lineSpacingOf(defaultFont)

  const [logoBusy, setLogoBusy] = useState(false)
  const [logoMsg, setLogoMsg] = useState('')

  // Returns a stable, unauthenticated URL: an image pasted into a body has to keep
  // loading for the recipient long after any signed link would have expired.
  const uploadInlineImage = useCallback(
    async (file: File) => {
      const headers = new Headers(apiHeaders())
      headers.set('Content-Type', file.type || 'application/octet-stream')
      const response = await fetch('/api/mail/signature-logo', { method: 'POST', headers, body: file })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.ok) throw new Error(data?.error || 'That image could not be stored.')
      return data.url as string
    },
    [apiHeaders],
  )

  const [fontName, setFontName] = useState('')
  const [fontBusy, setFontBusy] = useState(false)
  const [fontMsg, setFontMsg] = useState('')
  const addFont = (font: CustomFont) =>
    setMailSettings(current => ({ ...current, fonts: [...(current.fonts ?? []).filter(entry => entry.name !== font.name), font] }))
  const uploadFont = async (file: File) => {
    setFontBusy(true)
    setFontMsg('')
    try {
      const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
      const response = await fetch(`/api/mail/fonts?ext=${encodeURIComponent(extension)}`, { method: 'POST', headers: apiHeaders(), body: file })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.ok) throw new Error(data?.error || 'That font could not be stored.')
      addFont({ name: fontName.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), url: data.url as string })
      setFontName('')
    } catch (err) {
      setFontMsg(err instanceof Error ? err.message : 'That font could not be stored.')
    } finally {
      setFontBusy(false)
    }
  }

  const uploadSignatureLogo = useCallback(
    async (file: File) => {
      setLogoBusy(true)
      setLogoMsg('')
      try {
        const url = await uploadInlineImage(file)
        setMailSettings(current => ({ ...current, signatureLogo: url }))
      } catch (err) {
        setLogoMsg(err instanceof Error ? err.message : 'That image could not be stored.')
      } finally {
        setLogoBusy(false)
      }
    },
    [uploadInlineImage],
  )

  const uploadCompanyLogo = useCallback(
    async (file: File) => {
      setLogoBusy(true)
      setLogoMsg('')
      try {
        setCompanyLogo(await uploadInlineImage(file))
        setCompanySignatureEdited(true)
      } catch (err) {
        setLogoMsg(err instanceof Error ? err.message : 'That image could not be stored.')
      } finally {
        setLogoBusy(false)
      }
    },
    [uploadInlineImage],
  )

  const draftSaveRun = useRef(0)
  const draftEdited = useRef(false)
  const [draftStatus, setDraftStatus] = useState<'saving' | 'saved' | 'failed' | null>(null)

  const saveDraftNow = useCallback(
    (data: ComposeData, id: string | null, files: Attachment[] = [], draftBox?: string): string => {
      const draftKey = id ?? uid()
      const saved: SavedAttachment[] = files
        .filter(entry => !entry.uploading && !entry.error && (entry.key || entry.url))
        .map(({ filename, url, key, size }) => ({ filename, url, key, size }))
      const hasContent = data.subject.trim() || data.markdown.trim() || draftText(data) || data.to.length || data.htmlSource.trim() || saved.length
      const savedAt = new Date().toISOString()
      const headers = apiHeaders()
      if (hasContent) {
        const stored = { ...data, attachments: saved }
        const run = ++draftSaveRun.current
        void putStash('draft', draftKey, stored, headers, draftBox).then(saved => {
          if (run === draftSaveRun.current) setDraftStatus(saved ? 'saved' : 'failed')
        })
        setDrafts(current => [{ id: draftKey, savedAt, data: stored, mailbox: draftBox ?? current.find(entry => entry.id === draftKey)?.mailbox }, ...current.filter(entry => entry.id !== draftKey)])
      } else {
        draftSaveRun.current += 1
        setDraftStatus(null)
        deleteStashItem('draft', draftKey, headers)
        setDrafts(current => current.filter(entry => entry.id !== draftKey))
      }
      return draftKey
    },
    [apiHeaders],
  )

  const showDraftSaving = useEffectEvent(() => {
    if (draftStatus !== 'saving') setDraftStatus('saving')
  })

  useEffect(() => {
    if (!composeOpen) {
      draftEdited.current = false
      setDraftStatus(null)
      return
    }
    const edited = draftEdited.current
    draftEdited.current = true
    if (edited) {
      draftSaveRun.current += 1
      showDraftSaving()
    }
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    draftTimerRef.current = setTimeout(() => {
      setDraftId(current => saveDraftNow(compose, current, attachments, draftMailbox))
    }, 800)
    return () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    }
  }, [compose, composeOpen, saveDraftNow, attachments, draftMailbox])

  const composeHasWork = () => Boolean(compose.bodyHtml.trim() || compose.subject.trim() || compose.to.length || attachments.length)

  const parkedFrom = useRef<{ key: string; rect: DOMRect } | null>(null)
  const parkActiveCompose = (): false | 'parked' | 'empty' => {
    if (!composeOpen) return 'empty'
    if (attachments.some(entry => entry.uploading)) {
      setComposeError('Wait for the files to finish uploading')
      setComposeMinimised(false)
      return false
    }
    setActiveSlot(null)
    if (!composeHasWork()) return 'empty'
    const key = saveDraftNow(compose, draftId, attachments, draftMailbox)
    const entry: ParkedCompose = { key, data: compose, attachments, mailbox: draftMailbox }
    const rect = composeRef.current?.getBoundingClientRect()
    parkedFrom.current = rect ? { key, rect } : null
    setParkedComposes(current => {
      const rest = current.filter(parked => parked.key !== key)
      rest.splice(activeSlot === null ? rest.length : Math.min(activeSlot, rest.length), 0, entry)
      return rest
    })
    return 'parked'
  }

  useLayoutEffect(() => {
    const from = parkedFrom.current
    parkedFrom.current = null
    if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const card = document.querySelector<HTMLElement>(`[data-parked-key="${CSS.escape(from.key)}"]`)
    const to = card?.getBoundingClientRect()
    if (!card || !to?.width || !to.height) return
    for (const running of card.getAnimations()) if (running instanceof CSSAnimation) running.cancel()
    card.animate(
      [
        { transformOrigin: 'top left', transform: `translate(${from.rect.left - to.left}px, ${from.rect.top - to.top}px) scale(${from.rect.width / to.width}, ${from.rect.height / to.height})` },
        { transformOrigin: 'top left', transform: 'none' },
      ],
      { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' },
    )
  }, [parkedComposes])

  const closeParkedCompose = (key: string) => {
    const index = parkedComposes.findIndex(parked => parked.key === key)
    setParkedComposes(current => current.filter(parked => parked.key !== key))
    if (activeSlot !== null && index >= 0 && index < activeSlot) setActiveSlot(activeSlot - 1)
  }

  const showCompose = (expanded: boolean) => {
    setComposeExpanded(expanded)
    setComposeMinimised(false)
    setComposeFull(false)
    setComposeError('')
    setComposeOpen(true)
  }

  const composeFromRect = useRef<DOMRect | null>(null)
  const [composeRestoreSeq, setComposeRestoreSeq] = useState(0)
  const restoreParkedCompose = (key: string, from?: Element | null) => {
    const index = parkedComposes.findIndex(parked => parked.key === key)
    const entry = parkedComposes[index]
    if (!entry) return
    const slot = activeSlot === null ? parkedComposes.length : Math.min(activeSlot, parkedComposes.length)
    const parked = parkActiveCompose()
    if (!parked) return
    composeFromRect.current = from?.closest(`.${styles.parkedCompose}`)?.getBoundingClientRect() ?? null
    setComposeRestoreSeq(seq => seq + 1)
    setParkedComposes(current => current.filter(card => card.key !== key))
    setActiveSlot(parked === 'parked' && index >= slot ? index + 1 : index)
    setCompose(entry.data)
    setAttachments(entry.attachments)
    setDraftId(entry.key)
    setDraftMailbox(entry.mailbox)
    setShowCcBcc(Boolean(entry.data.cc.length || entry.data.bcc.length))
    setCcAuto(Boolean(entry.data.cc.length || entry.data.bcc.length))
    showCompose(false)
  }

  const pressCompose = () => {
    if (composeOpen && composeMinimised) {
      setComposeMinimised(false)
      return
    }
    const latest = parkedComposes.at(-1)
    if (!composeOpen && latest) {
      restoreParkedCompose(latest.key)
      return
    }
    openCompose()
  }

  const openCompose = (data?: Partial<ComposeData>, existingDraftId?: string, options?: { keepAttachments?: boolean }) => {
    if (existingDraftId && composeOpen && existingDraftId === draftId) {
      setComposeMinimised(false)
      return
    }
    if (!parkActiveCompose()) return
    if (existingDraftId) setParkedComposes(current => current.filter(parked => parked.key !== existingDraftId))
    setComposeMinimised(false)
    // Full width unless a message is open — replying wants the original in view.
    setComposeExpanded(!selectedId)
    // The sender name is whoever is signed in — their profile name, else the account
    // name, else the local part of their address — not a fixed company name.
    setComposeFull(false)
    setCompose({ ...EMPTY_COMPOSE, fromName: identityName, ...data })
    // A reply handed over from the dock brings its files with it; everything else starts clean.
    if (!options?.keepAttachments) setAttachments([])
    setComposeError('')
    setShowCcBcc(Boolean(data?.cc?.length || data?.bcc?.length))
    setCcAuto(Boolean(data?.cc?.length || data?.bcc?.length))
    setDraftId(existingDraftId ?? null)
    const existing = existingDraftId ? drafts.find(entry => entry.id === existingDraftId) : undefined
    const fallback = selectedInbound?.owner || (mailbox !== 'all' ? mailbox : account?.address) || undefined
    setDraftMailbox(mailboxAll ? (existing?.mailbox ?? fallback)?.toLowerCase() : undefined)
    setComposeOpen(true)
    const field = data?.to?.length ? '.ProseMirror' : 'input[data-recipient-field]'
    window.setTimeout(() => composeRef.current?.querySelector<HTMLElement>(field)?.focus(), 80)
  }

  const closeCompose = () => {
    setDraftId(current => saveDraftNow(compose, current, attachments, draftMailbox))
    setComposeOpen(false)
  }

  useEffect(() => {
    if (!composeOpen || composeMinimised) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target?.isConnected || composeRef.current?.contains(target)) return
      if (target.closest('[data-compose-keep], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return
      if (composeExpanded && !isPhone) setComposeExpanded(false)
      else if (!composeHasRoom()) setComposeMinimised(true)
    }
    document.addEventListener('pointerdown', onPointer, true)
    return () => document.removeEventListener('pointerdown', onPointer, true)
  }, [composeOpen, composeMinimised, composeExpanded, isPhone])

  const composeRect = useRef<DOMRect | null>(null)
  useLayoutEffect(() => {
    const panel = composeRef.current
    if (!panel) {
      composeRect.current = null
      return
    }
    const before = composeFromRect.current ?? composeRect.current
    composeFromRect.current = null
    if (panel.classList.contains(styles.composeInRow)) panel.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const after = panel.getBoundingClientRect()
    composeRect.current = after
    if (!before || !after.width || !after.height || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (Math.abs(before.width - after.width) < 2 && Math.abs(before.height - after.height) < 2) return
    for (const running of panel.getAnimations()) if (running instanceof CSSAnimation) running.cancel()
    panel.animate(
      [
        { transformOrigin: 'top left', transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width}, ${before.height / after.height})` },
        { transformOrigin: 'top left', transform: 'none' },
      ],
      { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' },
    )
  }, [composeOpen, composeExpanded, composeMinimised, composeRestoreSeq])

  const discardCompose = async () => {
    if (composeHasWork()) {
      const agreed = await confirm({
        title: 'Discard this message?',
        body: 'What you have written and attached will be thrown away.',
        confirmLabel: 'Discard',
        danger: true,
      })
      if (!agreed) return
    }
    const keys = [...attachments.map(file => file.key), ...(compose.inlineParts ?? []).map(part => part.key)]
    const removed = draftId ? deleteStashItem('draft', draftId, apiHeaders()) : Promise.resolve()
    if (draftId) setDrafts(current => current.filter(entry => entry.id !== draftId))
    setComposeOpen(false)
    void removed.then(() => releaseOutgoingFiles(keys, apiHeaders()))
  }

  const showDraft = (draft: Draft) => {
    const { attachments: savedFiles, ...data } = draft.data
    openCompose(data, draft.id)
    if (savedFiles?.length) setAttachments(savedFiles.map(entry => ({ ...entry, uid: uid() })))
  }

  const [fetchedDraft, setFetchedDraft] = useState<Draft | null>(null)
  const showFetchedDraft = useEffectEvent((draft: Draft) => {
    setFetchedDraft(null)
    setDrafts(current => current.map(entry => (entry.id === draft.id && entry.preview !== undefined ? draft : entry)))
    showDraft(draft)
  })
  useEffect(() => {
    if (fetchedDraft) showFetchedDraft(fetchedDraft)
  }, [fetchedDraft])

  const openDraft = async (id: string) => {
    cancelThreadOpen()
    const listed = drafts.find(entry => entry.id === id)
    if (!listed) return
    if (listed.preview === undefined) {
      showDraft(listed)
      return
    }
    const seq = openSeq.current
    const draft = await fetchDraft(id, apiHeaders())
    if (seq !== openSeq.current) return
    if (draft) {
      setFetchedDraft(draft)
      return
    }
    setSentFlash('That draft could not be opened. Try again.')
    window.setTimeout(() => setSentFlash(''), 2500)
  }

  const deleteDraft = (id: string) => {
    deleteStashItem('draft', id, apiHeaders())
    setDrafts(current => current.filter(entry => entry.id !== id))
    if (selectedId === id) setSelectedId(null)
  }






  const buildCampaign = async () => {
    setComposeError('')
    const campaign = compose.campaign
    try {
      const response = await fetch('/api/mail/render-template', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          template: campaign.kind,
          firstName: campaign.firstName,
          courses: campaign.courses.join(', '),
          cohortDate: campaign.cohortDate,
          projectType: campaign.projectType,
          includeAcademy: campaign.includeAcademy,
        }),
      })
      const data = await response.json()
      if (!data.ok) {
        setComposeError(data.error ?? 'Could not build the email')
        return
      }
      setCompose(current => ({ ...current, subject: data.subject, htmlSource: data.html, htmlDirty: true }))
    } catch {
      setComposeError('Network error — try again')
    }
  }

  // Arm the drop hint as soon as files enter the window, so the target is visible before
  // the cursor gets there. Depth-counted: dragleave also fires moving between children.
  useEffect(() => {
    if (!composeOpen && !selectedId) {
      dragDepth.current = 0
      setDragState('idle')
      return
    }
    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')
    const onEnter = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      dragDepth.current += 1
      setDragState(current => (current === 'over' ? current : 'armed'))
    }
    const onLeave = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragState('idle')
    }
    const onOver = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault() // otherwise the browser opens the file
    }
    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      dragDepth.current = 0
      setDragState('idle')
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [composeOpen, selectedId])

  /**
   * A PUT that cannot hang. XHR has no timeout that suits an upload — its own applies to
   * the whole request, so a legitimate two-gigabyte transfer would trip it — but a stalled
   * connection stops firing progress without ever failing, leaving a chip frozen at some
   * percentage for good. This fails the upload when the bytes stop moving instead.
   */
  const putWithProgress = useCallback(
    (url: string, file: File, contentType: string | null, onProgress: (percent: number) => void) =>
      new Promise<void>((resolve, reject) => {
        const request = new XMLHttpRequest()
        let lastMovement = Date.now()
        const watchdog = setInterval(() => {
          if (Date.now() - lastMovement > STALL_AFTER_MS) {
            clearInterval(watchdog)
            request.abort()
            reject(new Error('Upload stalled. Check your connection and retry.'))
          }
        }, 2000)
        const settle = () => clearInterval(watchdog)

        request.open('PUT', url)
        if (contentType) request.setRequestHeader('content-type', contentType)
        request.upload.onprogress = event => {
          lastMovement = Date.now()
          if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
        }
        request.onload = () => {
          settle()
          if (request.status >= 200 && request.status < 300) resolve()
          else reject(new Error(`Upload failed (${request.status})`))
        }
        // A browser reports a refused cross-origin PUT exactly as it reports being
        // offline: status 0, no headers, no detail. Sending everyone to check their
        // connection is what made a bucket missing its CORS rules look like flaky wifi.
        request.onerror = () => {
          settle()
          reject(new Error(
            navigator.onLine
              ? 'The storage bucket refused the upload. If it keeps happening the bucket is not accepting uploads from this site, which is its CORS rules rather than your connection.'
              : 'You are offline. Retry once the connection is back.',
          ))
        }
        request.onabort = () => settle()
        request.send(file)
      }),
    [],
  )

  /**
   * Anything past the mail-attachment ceiling goes to object storage and travels
   * as a link, because providers bounce oversized messages and Resend caps a send
   * well below what people routinely drag in.
   */
  const uploadAsShare = useCallback(
    async (file: File, uid: string, link: LinkSettingsValue = defaultLinkSettings(file.name)): Promise<Attachment> => {
      const register = await fetch('/api/mail/share', {
        method: 'POST',
        headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          size: file.size,
          ...linkSettingsPayload(link),
          password: link.password.trim() || undefined,
        }),
      })
      const registered = await register.json().catch(() => null)
      if (!register.ok || !registered?.ok) throw new Error(registered?.error ?? 'Could not prepare the upload')

      await putWithProgress(registered.uploadUrl, file, null, progress =>
        setAttachments(current => current.map(entry => (entry.uid === uid ? { ...entry, progress } : entry))),
      )

      return {
        filename: file.name,
        url: '',
        size: file.size,
        shareId: registered.id as string,
        shareUrl: `${window.location.origin}/share/${registered.id}`,
        link,
      }
    },
    [apiHeaders, putWithProgress],
  )

  /**
   * Straight to the bucket with a short-lived signed URL: XHR rather than fetch because it
   * reports progress, and an upload with no feedback reads as a hang.
   */
  const uploadToBucket = useCallback(
    async (file: File, uid: string): Promise<Attachment> => {
      const prepared = await fetch('/api/mail/outgoing-upload', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ filename: file.name, size: file.size, contentType: file.type }),
      })
      const info = await prepared.json().catch(() => null)
      if (!prepared.ok || !info?.ok) throw new Error(info?.error || 'Could not prepare the upload.')

      await putWithProgress(info.uploadUrl, file, file.type || null, progress =>
        setAttachments(current => current.map(entry => (entry.uid === uid ? { ...entry, progress } : entry))),
      )

      return { filename: file.name, url: '', key: info.key, size: file.size }
    },
    [apiHeaders, putWithProgress],
  )

  /**
   * One attempt at one file. A retry is the same call again, so a resumed upload behaves
   * exactly as the first one did rather than following a second, less-tested path.
   */
  const runUpload = useCallback(
    async (file: File, uid: string, asLink = file.size > ATTACH_LIMIT_BYTES) => {
      try {
        const finished = asLink ? await uploadAsShare(file, uid) : await uploadToBucket(file, uid)
        // The file is kept: a message can sit in the composer for a while, and a
        // send that fails later should still be retryable without re-picking it.
        setAttachments(current =>
          current.map(entry => (entry.uid === uid ? { ...entry, ...finished, uid, uploading: false, uploaded: true, file } : entry)),
        )
        // The confirmation is temporary; the size is what stays useful afterwards.
        window.setTimeout(
          () =>
            setAttachments(current =>
              current.map(entry => (entry.uid === uid ? { ...entry, uploaded: false } : entry)),
            ),
          2500,
        )
      } catch (err) {
        setAttachments(current =>
          current.map(entry =>
            entry.uid === uid
              ? {
                  ...entry,
                  uploading: false,
                  progress: 0,
                  file,
                  error: err instanceof Error ? err.message : 'Upload failed',
                }
              : entry,
          ),
        )
      }
    },
    [uploadAsShare, uploadToBucket],
  )

  const retryUpload = useCallback(
    (target: Attachment) => {
      const uid = target.uid
      if (!target.file || !uid) return
      setAttachments(current =>
        current.map(entry =>
          entry.uid === uid
            ? { uid, filename: target.filename, url: '', size: target.size, uploading: true, progress: 0, file: target.file, preview: target.preview }
            : entry,
        ),
      )
      void runUpload(target.file, uid)
    },
    [runUpload],
  )

  const onPickFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setComposeError('')
    // What the message already carries, so a file that would take it past the total ceiling
    // goes straight up as a link instead of uploading twice. The ones already attached are
    // turned into links by the effect below.
    let carried = carriedBytes(attachments, [...(compose.inlineParts ?? []), ...replyInline])
    for (const file of Array.from(files)) {
      if (file.size > 2 * 1024 * 1024 * 1024) {
        setComposeError(`${file.name} is larger than 2GB`)
        continue
      }
      const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      let preview: string | undefined
      if (file.type.startsWith('image/')) {
        preview = URL.createObjectURL(file)
        previewUrls.current.push(preview)
      }
      setAttachments(current => [
        ...current,
        { uid, filename: file.name, url: '', size: file.size, uploading: true, progress: 0, file, preview },
      ])
      const asLink = file.size > ATTACH_LIMIT_BYTES || carried + file.size > ATTACH_TOTAL_LIMIT_BYTES
      if (!asLink) carried += file.size
      await runUpload(file, uid, asLink)
    }
  }

  /**
   * Once the files on a message come to more than the total ceiling, every one of them goes
   * out as a download link, not just the one that tipped it over. Files already in the bucket
   * are copied into share storage on the server, so nothing is uploaded from the browser again,
   * and forwarded files (which never had a local copy) are covered too.
   */
  const linkingAll = useRef(false)
  const linkEveryAttachment = useCallback(
    async (targets: Attachment[]) => {
      const uids = new Set(targets.map(entry => entry.uid))
      setAttachments(current => current.map(entry => (uids.has(entry.uid) ? { ...entry, uploading: true, progress: 0 } : entry)))
      for (const target of targets) {
        const link = defaultLinkSettings(target.filename)
        try {
          const response = await fetch('/api/mail/share', {
            method: 'POST',
            headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: target.filename, size: target.size, key: target.key, ...linkSettingsPayload(link) }),
          })
          const data = await response.json().catch(() => null)
          if (!response.ok || !data?.ok) throw new Error(data?.error ?? `Could not turn ${target.filename} into a link.`)
          setAttachments(current =>
            current.map(entry =>
              entry.uid === target.uid
                ? { ...entry, uploading: false, progress: 0, shareId: data.id as string, shareUrl: `${window.location.origin}/share/${data.id}`, link }
                : entry,
            ),
          )
        } catch (err) {
          setAttachments(current =>
            current.map(entry =>
              entry.uid === target.uid
                ? { ...entry, uploading: false, progress: 0, error: err instanceof Error ? err.message : 'Could not turn it into a link.' }
                : entry,
            ),
          )
        }
      }
    },
    [apiHeaders],
  )

  useEffect(() => {
    if (linkingAll.current || attachments.some(entry => entry.uploading)) return
    if (!overAttachmentTotal(attachments, [...(compose.inlineParts ?? []), ...replyInline])) return
    const targets = attachments.filter(entry => entry.uid && entry.key && !entry.shareId && !entry.error)
    if (!targets.length) return
    linkingAll.current = true
    void linkEveryAttachment(targets).finally(() => {
      linkingAll.current = false
    })
  }, [attachments, compose.inlineParts, replyInline, linkEveryAttachment])



  const resolveScheduledAt = (): string | null => {
    if (compose.delayKey === '0') return null
    if (compose.delayKey === 'custom') {
      if (!compose.customDate) return null
      return new Date(compose.customDate).toISOString()
    }
    return new Date(Date.now() + Number(compose.delayKey) * 1000).toISOString()
  }

  /**
   * An account that opens every mailbox is asked which one a message goes out from, defaulting
   * to the mailbox the message being answered arrived in. Null means the question was dismissed.
   */
  const sendFromOptions = useMemo(
    () => mailboxes.map(entry => ({ value: entry.address.toLowerCase(), label: entry.name, hint: entry.address })),
    [mailboxes],
  )
  const choosesSender = mailboxAll && mailboxes.length > 1

  const senderFor = (preferred?: string | null): string => {
    const own = (account?.address ?? '').toLowerCase()
    const wanted = preferred?.toLowerCase() || (mailbox !== 'all' ? mailbox.toLowerCase() : own)
    return sendFromOptions.some(option => option.value === wanted) ? wanted : own
  }

  const sendAsFor = (preferred?: string | null): { address: string; name: string } | undefined => {
    if (!choosesSender) return undefined
    const own = (account?.address ?? '').toLowerCase()
    const address = senderFor(preferred)
    return { address, name: address === own ? '' : mailboxes.find(entry => entry.address.toLowerCase() === address)?.name ?? '' }
  }

  const replySenderFor = (message: InboundEmail) => senderFor(replyFrom?.id === message.id ? replyFrom.address : message.owner)

  const replyFromRow = (message: InboundEmail) =>
    choosesSender ? (
      <div className={styles.replyRecipRow}>
        <span className={styles.replyRecipLabel}>From</span>
        <MailSelect
          value={replySenderFor(message)}
          options={sendFromOptions}
          ariaLabel="Send from mailbox"
          buttonClassName={styles.sendFromBtn}
          onChange={value => setReplyFrom({ id: message.id, address: value })}
        />
      </div>
    ) : null

  const sendEmail = async () => {
    setComposeError('')
    const badAddress = [...compose.to, ...compose.cc, ...compose.bcc].find(addr => !EMAIL_RE.test(addr))
    if (badAddress) {
      setComposeError(`"${badAddress}" is not a valid address`)
      return
    }
    if (!compose.to.length) {
      setComposeError('Add at least one recipient')
      return
    }
    if (!compose.subject.trim()) {
      setComposeError('Add a subject')
      return
    }
    if (attachments.some(entry => entry.uploading)) {
      setComposeError('One of the files is still uploading')
      return
    }
    const failedUpload = attachments.find(entry => entry.error)
    if (failedUpload) {
      setComposeError(`${failedUpload.filename} did not upload. Remove it or try again.`)
      return
    }
    const attachable = attachments.filter(entry => !entry.shareId)
    const linked = attachments.filter(entry => entry.shareId)
    let linksHtml = ''
    let linksText = ''
    if (linked.length) {
      const rows = linked.map(shareLinkRowHtml).join('')
      linksHtml = `<div style="margin:18px 0"><p style="font-family:Arial,sans-serif;font-size:14px;color:#5A5170;margin:0 0 8px">${linked.length === 1 ? 'Attached, as a download link:' : 'Attached, as download links:'}</p><table role="presentation">${rows}</table></div>`
      linksText = `\n\n${linked.length === 1 ? 'Attached, as a download link:' : 'Attached, as download links:'}\n${linked.map(shareLinkText).join('\n')}`
    }

    const html = buildEmailHtml(compose, signatureHtml, fontCss, defaultFont, linksHtml)
    const text = buildEmailText(compose, signatureText, linksText)
    if (!html.trim() && !text.trim()) {
      setComposeError('Write something first')
      return
    }

    // Resend can't schedule a send that carries attachments, so those go out
    // immediately — the delay/undo window only applies to attachment-free emails.
    const scheduledAt = attachable.length || compose.inlineParts?.length ? null : resolveScheduledAt()

    const issues = sendIssues(
      {
        body: htmlToPlainText(compose.htmlDirty && compose.htmlSource.trim() ? compose.htmlSource : compose.bodyHtml || compose.markdown),
        recipients: [...compose.to, ...compose.cc, ...compose.bcc].map(address => ({ email: address })),
        attachmentCount: attachments.length,
        ownDomains: LOGIN_DOMAINS,
      },
      writingSettings,
    )
    if (!(await confirmIssues(issues))) return
    const sendAs = sendAsFor(draftMailbox ?? selectedInbound?.owner)

    if (settings.confirmSend && !scheduledAt) {
      const recipientList = [...compose.to, ...compose.cc, ...compose.bcc].join(', ')
      const agreed = await confirm({
        title: 'Send this message?',
        body: <>It will go to <strong>{recipientList}</strong>.</>,
        confirmLabel: 'Send',
      })
      if (!agreed) return
    }

    setSending(true)
    try {
      const response = await fetch('/api/mail/send', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          to: compose.to,
          cc: compose.cc,
          bcc: compose.bcc,
          replyTo: compose.replyTo || undefined,
          fromName: sendAs?.name || compose.fromName,
          subject: compose.subject,
          html,
          text,
          scheduledAt: scheduledAt ?? undefined,
          delayed: scheduledAt && compose.delayKey !== 'custom' ? true : undefined,
          inReplyTo: compose.inReplyTo || undefined,
          track: composeTracked,
          sendAnyway: compose.sendAnyway,
          actAs: sendAs?.address ?? actingAs ?? undefined,
          attachments: [
            ...attachable.map(({ filename, url, key }) => (key ? { filename, key } : { filename, path: url })),
            ...inlinePayload(compose.inlineParts),
          ],
        }),
      })
      const data = await response.json()
      if (!data.ok) {
        mergeBlocked(data.blocked)
        setComposeError(data.error ?? 'Send failed')
        return
      }
      const snapshot = compose
      const sentAttachments = attachments
      if (contactBook.current) contactBook.current.loadedAt = 0
      if (draftId) {
        deleteStashItem('draft', draftId, apiHeaders())
        setDrafts(current => current.filter(entry => entry.id !== draftId))
      }
      setComposeOpen(false)
      setCompose(EMPTY_COMPOSE)
      setAttachments([])
      setDraftId(null)
      if (data.scheduled && data.id) {
        setUndo({ id: data.id, sendAt: new Date(data.scheduledAt ?? scheduledAt).getTime(), snapshot, attachments: sentAttachments })
        loadQueued()
      } else {
        setSentFlash('Sent')
        window.setTimeout(() => setSentFlash(''), 2500)
      }
      window.setTimeout(loadSent, 1200)
    } catch {
      setComposeError('Network error — try again')
    } finally {
      setSending(false)
    }
  }

  const undoSend = async () => {
    if (!undo) return
    if (!parkActiveCompose()) return
    const { id, snapshot, attachments: restoredAttachments } = undo
    setUndo(null)
    try {
      const response = await fetch(`/api/mail/scheduled?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: apiHeaders() })
      const data = await response.json()
      if (data.ok) {
        setCompose(snapshot)
        setAttachments(restoredAttachments)
        showCompose(!selectedId)
        setSentFlash('Canceled — back to draft')
        window.setTimeout(() => setSentFlash(''), 2500)
        loadSent()
        loadQueued()
      } else {
        setSentFlash(response.status === 404 ? 'Too late — already sent' : `Could not cancel: ${data.error}`)
        window.setTimeout(() => setSentFlash(''), 3000)
      }
    } catch {
      setSentFlash('Could not cancel')
      window.setTimeout(() => setSentFlash(''), 3000)
    }
  }

  useEffect(() => {
    if (!undo || undo.sendAt > now) return
    const id = undo.id
    setUndo(null)
    setSentFlash('Sending…')
    // The window closing is the moment to send, not the next minute's dispatcher run.
    // Saying "Sent" before the message had left is what prompted a second send.
    fetch('/api/mail/scheduled', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ id }) })
      .then(response => response.json().catch(() => null))
      .then(data => setSentFlash(data?.ok ? 'Sent' : 'Queued — it will go within a minute'))
      .catch(() => setSentFlash('Queued — it will go within a minute'))
      .finally(() => {
        window.setTimeout(() => setSentFlash(''), 2500)
        loadSent()
        loadQueued()
      })
  }, [undo, now, loadSent, loadQueued, apiHeaders])

  const sendQueuedNow = async (id: string) => {
    if (undo?.id === id) setUndo(null)
    setSentFlash('Sending…')
    try {
      const response = await fetch('/api/mail/scheduled', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ id, early: true }) })
      const data = await response.json().catch(() => null)
      setSentFlash(data?.ok ? 'Sent' : response.status === 404 ? 'Already sent or cancelled' : 'Could not send now. It goes out when the countdown ends')
    } catch {
      setSentFlash('Could not send now. It goes out when the countdown ends')
    } finally {
      window.setTimeout(() => setSentFlash(''), 2500)
      loadSent()
      loadQueued()
    }
  }

  const renderSendNow = (id: string, label: React.ReactNode, className: string, asSpan = false) => {
    const props = {
      className: `${className} ${styles.sendNowSwap}`,
      title: 'Send now',
      'aria-label': 'Send now',
      onClick: (event: React.MouseEvent) => {
        event.stopPropagation()
        void sendQueuedNow(id)
      },
    }
    const inner = (
      <>
        <span className={styles.sendNowIdle}>{label}</span>
        <span className={styles.sendNowHover}>Send now</span>
      </>
    )
    return asSpan ? (
      <span
        role="button"
        tabIndex={0}
        {...props}
        onKeyDown={event => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          event.stopPropagation()
          void sendQueuedNow(id)
        }}
      >
        {inner}
      </span>
    ) : (
      <button type="button" {...props}>
        {inner}
      </button>
    )
  }

  const undoQueuedSend = async (id: string) => {
    if (undo?.id === id) return undoSend()
    try {
      const response = await fetch(`/api/mail/scheduled?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: apiHeaders() })
      const data = await response.json()
      if (!data.ok) {
        setSentFlash(response.status === 404 ? 'Too late — already sent' : `Could not cancel: ${data.error}`)
        window.setTimeout(() => setSentFlash(''), 3000)
        return
      }
      const draft = data.draft as { to: string[]; cc: string[]; bcc: string[]; replyTo: string[]; subject: string; html: string | null; text: string | null; inReplyTo: string | null; attachments: number } | null
      if (draft) {
        openCompose({
          to: draft.to,
          cc: draft.cc,
          bcc: draft.bcc,
          replyTo: draft.replyTo.join(', '),
          subject: draft.subject,
          bodyHtml: draft.html ? stripOwnPixel(draft.html) : escapeHtml(draft.text ?? '').replace(/\n/g, '<br>'),
          useSignature: false,
          inReplyTo: draft.inReplyTo ?? undefined,
        })
      }
      setSentFlash(draft?.attachments ? 'Canceled — back to draft; attach the files again' : 'Canceled — back to draft')
      window.setTimeout(() => setSentFlash(''), 3500)
      if (selectedId === id) setSelectedId(null)
      loadSent()
      loadQueued()
    } catch {
      setSentFlash('Could not cancel')
      window.setTimeout(() => setSentFlash(''), 3000)
    }
  }

  const cancelScheduled = async (id: string) => {
    try {
      const waiting = queuedSends.some(entry => entry.id === id)
      const response = waiting
        ? await fetch(`/api/mail/scheduled?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: apiHeaders() })
        : await fetch(`/api/mail/emails/${id}`, { method: 'DELETE', headers: apiHeaders() })
      const data = await response.json()
      setSentFlash(data.ok ? 'Canceled' : `Could not cancel: ${data.error}`)
      window.setTimeout(() => setSentFlash(''), 2500)
      if (data.ok) {
        setSelectedId(null)
        loadSent()
        loadQueued()
      }
    } catch {}
  }

  const rescheduleScheduled = async (id: string, iso: string) => {
    try {
      const waiting = queuedSends.some(entry => entry.id === id)
      const response = waiting
        ? await fetch('/api/mail/scheduled', {
            method: 'PATCH',
            headers: apiHeaders(),
            body: JSON.stringify({ id, scheduledAt: iso }),
          })
        : await fetch(`/api/mail/emails/${id}`, {
            method: 'PATCH',
            headers: apiHeaders(),
            body: JSON.stringify({ scheduledAt: iso }),
          })
      const data = await response.json()
      setSentFlash(data.ok ? 'Rescheduled' : `Could not reschedule: ${data.error}`)
      window.setTimeout(() => setSentFlash(''), 2500)
      if (data.ok) { loadSent(); loadQueued() }
    } catch {}
  }

  const quotedBody = (from: string, when: string, html: string | null, text: string | null) => {
    const body = htmlToQuoteText(html, text)
      .split('\n')
      .map(line => `> ${line}`)
      .join('\n')
    return `\n\nOn ${quoteDate(when)}, ${quoteSender(from)} wrote:\n\n${body}`
  }

  const quoteBlock = (from: string, when: string, html: string | null, text: string | null) =>
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#030712;">${inlineEmailStyles(markdownToHtml(quotedBody(from, when, html, text)))}</div>`

  const ownAddresses = (message: InboundEmail): Set<string> =>
    new Set(
      [email, account?.address, actingAs, message.owner]
        .filter(Boolean)
        .map(address => String(address).toLowerCase()),
    )

  const replyTo = (entry: InboundEmail) => {
    openCompose({
      to: replyFor(entry, ownAddresses(entry)),
      intent: { kind: 'reply', to: senderLabel(fullFrom(entry)) },
      subject: replySubject(entry.subject, settings.subjectPrefixes),
      quoteHtml: quoteBlock(fullFrom(entry), entry.receivedAt, entry.html, entry.text),
      useSignature: true,
      inReplyTo: headerValue(entry, 'message-id') || entry.id,
    })
  }

  const replyAllRecipients = (entry: InboundEmail): { to: string[]; cc: string[] } => {
    const target = quickReplyTarget(entry)
    return replyAllFor(target, ownAddresses(target))
  }

  const replyAllTo = (entry: InboundEmail) => {
    const members = threadMembers(entry.id)
    const latest = members[members.length - 1] ?? entry
    const { to, cc } = replyAllRecipients(entry)
    openCompose({
      to,
      cc,
      intent: { kind: 'reply', to: senderLabel(fullFrom(latest)) },
      subject: replySubject(latest.subject, settings.subjectPrefixes),
      quoteHtml: quoteBlock(fullFrom(latest), latest.receivedAt, latest.html, latest.text),
      useSignature: true,
      inReplyTo: headerValue(latest, 'message-id') || latest.id,
    })
  }

  // The chat reply bar answers the newest message in the conversation.
  const quickReplyTarget = (entry: InboundEmail): InboundEmail => {
    const members = threadMembers(entry.id)
    return members[members.length - 1] ?? entry
  }

  const defaultReplyRecipients = (entry: InboundEmail): string[] => {
    const target = quickReplyTarget(entry)
    return replyFor(target, ownAddresses(target)).filter(address => EMAIL_RE.test(address))
  }

  // Reply as a full ComposeData so it reuses the composer's html/text builders + Brand/Sig toggles.
  // Recipients come from the (collapsible) To/Cc/Bcc fields; an untouched To falls back to the sender.
  const richReply = () => (htmlToPlainText(replyRich).trim() ? replyRich : '')

  const fillReplyRecips = (entry: InboundEmail) => {
    if (replyBar === 'forward' || replyRecipsEdited || replyToList.length) return
    const senders = defaultReplyRecipients(entry)
    const { to, cc } = settings.replyAllDefault ? replyAllRecipients(entry) : { to: [], cc: [] }
    setReplyToList(to.length ? to : senders)
    if (cc.length) setReplyCc(cc)
  }

  const openPhoneRecips = (entry: InboundEmail) => {
    fillReplyRecips(entry)
    setPhoneRecipsOpen(true)
  }

  const buildReplyDraft = (entry: InboundEmail): ComposeData => {
    const target = quickReplyTarget(entry)
    if (replyBar === 'forward') {
      return {
        ...EMPTY_COMPOSE,
        to: replyToList,
        cc: replyCc,
        bcc: replyBcc,
        sendAnyway: replySendAnyway,
        subject: forwardSubject(target.subject, settings.subjectPrefixes),
        markdown: quickReply,
        bodyHtml: richReply(),
        htmlSource: replyHtml,
        htmlDirty: replyHtmlDirty,
        useSignature: replySig,
        quoteHtml: forwardWithHistory(inboundSource(target), earlierSources(target)),
        quoteImages: target.inlineImages,
        inlineParts: replyInline,
        inReplyTo: headerValue(target, 'message-id') || target.id,
      }
    }
    const fallback = defaultReplyRecipients(entry)
    // Replying to everyone is the default: a conversation that reached four people is
    // answered to those four, and trimming the list is the deliberate act.
    const everyone = settings.replyAllDefault ? replyAllRecipients(entry) : { to: [], cc: [] }
    return {
      ...EMPTY_COMPOSE,
      to: replyRecipsEdited || replyToList.length
        ? replyToList
        : everyone.to.length
          ? everyone.to
          : fallback,
      cc: replyRecipsEdited || replyCc.length ? replyCc : everyone.cc,
      bcc: replyBcc,
      sendAnyway: replySendAnyway,
      subject: replySubject(target.subject, settings.subjectPrefixes),
      markdown: quickReply,
      bodyHtml: richReply(),
      htmlSource: replyHtml,
      htmlDirty: replyHtmlDirty,
      useSignature: replySig,
      inReplyTo: headerValue(target, 'message-id') || target.id,
    }
  }





  const sendQuickReply = async (entry: InboundEmail) => {
    const replyFiles = composeOpen ? [] : attachments
    const richText = htmlToPlainText(replyRich).trim()
    const body = quickReply.trim() || richText || (replyHtmlDirty ? replyHtml.trim() : '')
    if ((!body && replyBar !== 'forward') || quickSending) return
    const draft = buildReplyDraft(entry)
    if (!draft.to.length) {
      if (isPhone) openPhoneRecips(entry)
      else openReplySettings(entry)
      return
    }
    const issues = sendIssues(
      {
        body: quickReply.trim() ? quickReply : richText || htmlToPlainText(replyHtml),
        recipients: [...draft.to, ...draft.cc, ...draft.bcc].map(address => ({ email: address })),
        attachmentCount: replyFiles.length,
        ownDomains: LOGIN_DOMAINS,
      },
      { ...writingSettings, checkEmptyBody: writingSettings.checkEmptyBody && replyBar !== 'forward' },
    )
    if (!(await confirmIssues(issues))) return
    const sendAs = sendAsFor(replySenderFor(entry))
    setQuickSending(true)
    setReplyError('')
    try {
      // Files ride along the same way the full composer sends them: anything past the
      // attachment ceiling becomes a download link rather than being dropped.
      const attachable = replyFiles.filter(entry => !entry.shareId && !entry.error)
      const linked = replyFiles.filter(entry => entry.shareId && !entry.error)
      const linkRows = linked.map(shareLinkRowHtml).join('')
      const linkBlock = linkRows ? `<table role="presentation" style="margin-top:18px">${linkRows}</table>` : ''

      const response = await fetch('/api/mail/send', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          to: draft.to,
          cc: draft.cc,
          bcc: draft.bcc,
          fromName: sendAs?.name || draft.fromName,
          subject: draft.subject,
          html: buildEmailHtml(draft, signatureHtml, fontCss, defaultFont) + linkBlock,
          text: buildEmailText(draft, signatureText),
          attachments: [
            ...attachable.map(({ filename, url, key }) => (key ? { filename, key } : { filename, path: url })),
            ...inlinePayload(draft.inlineParts),
          ],
          inReplyTo: draft.inReplyTo || undefined,
          sendAnyway: draft.sendAnyway,
          actAs: sendAs?.address ?? actingAs ?? undefined,
        }),
      })
      const data = await response.json().catch(() => null)
      // Saying nothing was the bug: a refusal from the server looked exactly like the
      // button not working, and the commonest refusal — replying to your own address —
      // is one the sender can act on immediately.
      if (!response.ok || !data?.ok) {
        mergeBlocked(data?.blocked)
        setReplyError(data?.error ?? `Not sent. ${describeHttp(response.status)}`)
        return
      }
      if (!composeOpen) setAttachments([])
      setReplyInline([])
      setQuickReply('')
      setReplyRich('')
      setPhoneRecipsOpen(false)
      setReplyHtml('')
      setReplyHtmlDirty(false)
      setReplyMode('write')
      setReplyBar(null)
      setReplyToList([])
      setReplyCc([])
      setReplyBcc([])
    setReplySendAnyway([])
      setSentFlash('Sent')
      window.setTimeout(() => setSentFlash(''), 2500)
      window.setTimeout(loadSent, 1200)
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Could not reach the server.')
    } finally {
      setQuickSending(false)
    }
  }

  // The settings icon on the reply bar hands the typed text off to the full composer (Cc/Bcc/formatting/attachments).
  /**
   * Replying to something you sent writes to the same people again, quoting what went out.
   * The message's own id stands in for a Message-ID, as it already does for inbound mail.
   */
  const replyToSent = (sent: SentEmail, detail: SentDetail | null, everyone: boolean) => {
    const to = sent.to.map(parseAddress)
    const cc = everyone ? (detail?.cc ?? sent.cc ?? []).map(parseAddress).filter(address => !to.includes(address)) : []
    openCompose({
      to,
      cc,
      intent: { kind: 'reply' },
      subject: replySubject(sent.subject, settings.subjectPrefixes),
      quoteHtml: quoteBlock(sent.from, sent.createdAt, detail?.html ?? null, detail?.text ?? null),
      useSignature: true,
      inReplyTo: sent.id,
    })
  }

  /**
   * On a phone the docked reply becomes the composer as its own page. Everything typed or
   * attached in the dock travels with it — the older hand-off quietly dropped the files.
   */
  const openReplyPage = (entry: InboundEmail) => {
    const draft = buildReplyDraft(entry)
    const target = quickReplyTarget(entry)
    const typed = quickReply.trim()
    const bodyHtml = draft.htmlDirty && draft.htmlSource.trim() ? draft.htmlSource : draft.bodyHtml || (typed ? markdownToHtml(typed) : '')
    openCompose(
      {
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        sendAnyway: draft.sendAnyway,
        subject: draft.subject,
        bodyHtml,
        quoteHtml: draft.quoteHtml ?? quoteBlock(fullFrom(target), target.receivedAt, target.html, target.text),
        intent: replyBar === 'forward' ? { kind: 'forward' } : { kind: 'reply', to: senderLabel(fullFrom(target)) },
        quoteImages: draft.quoteImages,
        inlineParts: draft.inlineParts,
        useSignature: draft.useSignature,
        inReplyTo: draft.inReplyTo,
      },
      undefined,
      { keepAttachments: true },
    )
    setComposeExpanded(true)
    setComposeFull(isPhone)
    setQuickReply('')
    setReplyRich('')
    setPhoneRecipsOpen(false)
    setReplyHtml('')
    setReplyHtmlDirty(false)
    setReplyMode('write')
    setReplyToList([])
    setReplyCc([])
    setReplyBcc([])
    setReplySendAnyway([])
    setReplyRecipsEdited(false)
    setReplyInline([])
  }

  const openReplySettings = (entry: InboundEmail) => {
    if (replyBar === 'forward') forwardInbound(quickReplyTarget(entry))
    else replyAllTo(entry)
    const typed = quickReply.trim()
    if (typed) setCompose(data => ({ ...data, bodyHtml: markdownToHtml(typed) + data.bodyHtml, useSignature: replySig }))
    setQuickReply('')
  }

  /**
   * Forwarding carries the files as well as the words. The originals live under a key the
   * send route will not accept — deliberately, so a caller cannot name any object in the
   * bucket — so the server copies them into the outgoing space first.
   */
  const carryForwardAttachments = async (
    sources: Array<{ id: string; kind: 'inbound' | 'sent' }>,
    into: 'compose' | 'reply' = 'compose',
  ) => {
    if (!sources.length) return
    setAttachmentsLoading(true)
    try {
      const batches = await Promise.all(
        sources.map(async source => {
          const response = await fetch(
            source.kind === 'sent'
              ? `/api/mail/emails/${encodeURIComponent(source.id)}/attachments/forward`
              : '/api/mail/inbox/attachments/forward',
            {
              method: 'POST',
              headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: source.id }),
            },
          ).catch(() => null)
          const data = await response?.json().catch(() => null)
          if (!response?.ok || !data?.ok) return []
          return (data.attachments ?? []) as Array<{ filename: string; size: number; key: string; contentType?: string; contentId?: string }>
        }),
      )
      const carried = batches.flat()
      if (!carried.length) return
      const seen = new Set<string>()
      const once = carried.filter(entry => {
        const identity = entry.contentId ? `cid:${entry.contentId.toLowerCase()}` : `${entry.filename}\u0000${entry.size}`
        if (seen.has(identity)) return false
        seen.add(identity)
        return true
      })
      releaseOutgoingFiles(
        carried.filter(entry => !once.includes(entry)).map(entry => entry.key),
        apiHeaders(),
      )
      const inline = once.filter((entry): entry is InlinePart => Boolean(entry.contentId))
      if (into === 'reply') setReplyInline(inline)
      else setCompose(current => ({ ...current, inlineParts: inline }))
      setAttachments(
        once
          .filter(entry => !entry.contentId)
          .map(entry => ({
            filename: entry.filename,
            url: '',
            key: entry.key,
            size: entry.size,
            uid: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          })),
      )
    } finally {
      setAttachmentsLoading(false)
    }
  }

  const forwardBody = (source: ForwardSource, headOnly: boolean, repeats: string[] = []): string => {
    if (source.html && source.html.trim()) {
      return dropForwardedRepeats(headOnly ? splitQuotedTail(source.html).head : source.html, repeats)
    }
    const plain = withoutGoogleRedirects(source.text ?? '')
    const text = dropForwardedRepeatsText(headOnly ? splitQuotedText(plain).head : plain, repeats)
    return `<div style="white-space:pre-wrap;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#030712;">${escapeHtml(text)}</div>`
  }

  // Carries the whole original mail (full HTML), not a stripped snippet.
  const forwardQuote = (source: ForwardSource, history = '', headOnly = false, repeats: string[] = []): string => {
    const cc = source.cc.length ? `<br>Cc: ${escapeHtml(source.cc.join(', '))}` : ''
    const header = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#5A5170;border-left:3px solid ${CLIENT_BRAND.accent};padding:4px 0 4px 12px;margin:0 0 16px;">---------- Forwarded message ----------<br>From: ${escapeHtml(quoteSender(source.from))}<br>Date: ${escapeHtml(quoteDate(source.date))}<br>Subject: ${escapeHtml(source.subject)}<br>To: ${escapeHtml(source.to.join(', '))}${cc}</div>`
    return `${header}${forwardBody(source, headOnly, repeats)}${history}`
  }

  // The messages before the forwarded one, folded the way a reply carries them, so the
  // reader's "Show earlier messages" opens them.
  const historyQuote = (earlier: ForwardSource[]): string => {
    if (!earlier.length) return ''
    const blocks = [...earlier]
      .reverse()
      .map(source => `<div>On ${escapeHtml(quoteDate(source.date))}, ${escapeHtml(quoteSender(source.from))} wrote:</div><blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${forwardBody(source, true)}</blockquote>`)
      .join('')
    return `<div class="gmail_quote_container">${blocks}</div>`
  }


  const forwardWithHistory = (source: ForwardSource, earlier: ForwardSource[]): string => {
    const carriesHistory = source.html?.trim()
      ? splitQuotedTail(source.html).tail !== null
      : splitQuotedText(source.text ?? '').tail !== null
    return forwardQuote(source, carriesHistory ? '' : historyQuote(earlier))
  }

  const forwardEmail = (source: ForwardSource, earlier: ForwardSource[] = [], inReplyTo?: string) => {
    openCompose({
      intent: { kind: 'forward' },
      subject: forwardSubject(source.subject, settings.subjectPrefixes),
      quoteHtml: forwardWithHistory(source, earlier),
      quoteImages: { ...Object.assign({}, ...earlier.map(entry => entry.images ?? {})), ...(source.images ?? {}) },
      inReplyTo,
    })
    // After openCompose, which clears the list the files are about to go into.
    void carryForwardAttachments([{ id: source.id, kind: source.kind }])
  }

  // Every message in the conversation, each as its own forwarded block, oldest first.
  const forwardAll = (sources: ForwardSource[], inReplyTo?: string) => {
    if (!sources.length) return
    const latest = sources[sources.length - 1]
    openCompose({
      intent: { kind: 'forward' },
      subject: forwardSubject(latest.subject, settings.subjectPrefixes),
      quoteHtml: sources
        .map(source => {
          const others = sources.filter(other => other !== source).map(other => quoteDate(other.date))
          return forwardQuote(source, '', true, others)
        })
        .join('<br>'),
      quoteImages: Object.assign({}, ...sources.map(entry => entry.images ?? {})),
      inReplyTo,
    })
    void carryForwardAttachments(sources.map(source => ({ id: source.id, kind: source.kind })))
  }

  const inboundSource = (message: InboundEmail): ForwardSource => ({
    id: message.id,
    kind: 'inbound',
    subject: message.subject,
    from: fullFrom(message),
    date: message.receivedAt,
    to: message.to,
    cc: message.cc ?? [],
    html: message.html,
    text: message.text,
    images: message.inlineImages,
  })

  const sentSource = (sent: SentEmail, detail?: SentDetail | null): ForwardSource => ({
    id: sent.id,
    kind: 'sent',
    subject: sent.subject,
    from: detail?.from ?? sent.from,
    date: sent.createdAt,
    to: sent.to,
    cc: detail?.cc ?? sent.cc ?? [],
    html: detail?.html ?? null,
    text: detail?.text ?? null,
    images: detail?.inlineImages,
  })

  // Our own messages in a conversation load their bodies lazily; a forward needs them all.
  const fetchSentDetail = async (id: string): Promise<SentDetail | null> => {
    const cached = detailCache[id]
    if (cached) return cached
    const data = await fetch(`/api/mail/emails/${encodeURIComponent(id)}`, { headers: apiHeaders() })
      .then(response => response.json())
      .catch(() => null)
    if (!data?.ok) return null
    const email = data.email as SentDetail
    setDetailCache(cache => (cache[email.id] ? cache : { ...cache, [email.id]: email }))
    return email
  }

  const loadedSources = async (items: ThreadItem[]): Promise<ForwardSource[]> =>
    Promise.all(
      items.map(async item => (item.kind === 'inbound' ? inboundSource(item.inbound) : sentSource(item.sent, await fetchSentDetail(item.sent.id)))),
    )

  // A forward answers the conversation it came from, so it stays in that conversation
  // instead of appearing on its own.
  const conversationReplyId = (items: ThreadItem[], target: ThreadItem): string | undefined => {
    if (target.kind === 'inbound') return headerValue(target.inbound, 'message-id') || target.inbound.id
    if (target.sent.inReplyTo) return target.sent.inReplyTo
    const lastInbound = [...items].reverse().find(item => item.kind === 'inbound')
    if (lastInbound?.kind === 'inbound') return headerValue(lastInbound.inbound, 'message-id') || lastInbound.inbound.id
    return target.sent.id
  }

  const forwardThreadMessage = async (items: ThreadItem[], target: ThreadItem) => {
    const index = Math.max(0, items.findIndex(item => item.id === target.id))
    const sources = await loadedSources(items.slice(0, index + 1))
    forwardEmail(sources[sources.length - 1], sources.slice(0, -1), conversationReplyId(items, target))
  }

  const earlierSources = (target: InboundEmail): ForwardSource[] => {
    const items = unifiedThread(target.id)
    const index = items.findIndex(item => item.id === target.id)
    return items
      .slice(0, Math.max(0, index))
      .map(item => (item.kind === 'inbound' ? inboundSource(item.inbound) : sentSource(item.sent, detailCache[item.sent.id])))
  }

  const forwardInbound = (target: InboundEmail) => {
    const items = unifiedThread(target.id)
    const item = items.find(entry => entry.id === target.id) ?? { kind: 'inbound' as const, id: target.id, date: target.receivedAt, inbound: target }
    void forwardThreadMessage(items.length ? items : [item], item)
  }

  const forwardSentMessage = (sent: SentEmail) => {
    const items = sentConversation(sent)
    const item = items.find(entry => entry.id === sent.id) ?? { kind: 'sent' as const, id: sent.id, date: sent.createdAt, sent }
    void forwardThreadMessage(items.length ? items : [item], item)
  }

  const forwardWholeThread = async (items: ThreadItem[]) => {
    if (!items.length) return
    forwardAll(await loadedSources(items), conversationReplyId(items, items[items.length - 1]))
  }

  const checkedRecipients = useRef(new Set<string>())
  const typedRecipients = useMemo(
    () =>
      [...compose.to, ...compose.cc, ...compose.bcc, ...replyToList, ...replyCc, ...replyBcc]
        .map(chip => parseAddress(chip).toLowerCase())
        .filter(address => EMAIL_RE.test(address)),
    [compose.to, compose.cc, compose.bcc, replyToList, replyCc, replyBcc],
  )
  useEffect(() => {
    const fresh = [...new Set(typedRecipients)].filter(address => !checkedRecipients.current.has(address))
    if (!fresh.length) return
    const timer = window.setTimeout(() => {
      fresh.forEach(address => checkedRecipients.current.add(address))
      fetch('/api/mail/blocked/check', {
        method: 'POST',
        headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ addresses: fresh }),
      })
        .then(response => response.json())
        .then(data => {
          if (data?.ok) mergeBlocked(data.blocked)
        })
        .catch(() => fresh.forEach(address => checkedRecipients.current.delete(address)))
    }, 400)
    return () => window.clearTimeout(timer)
  }, [typedRecipients, apiHeaders, mergeBlocked])

  const resendSent = (sent: SentDetail) => {
    const missing = sent.attachments.length > 1 ? 'attachments that were' : 'attachment that was'
    openCompose({
      to: sent.to.map(parseAddress),
      cc: sent.cc.map(parseAddress),
      bcc: sent.bcc.map(parseAddress),
      subject: sent.subject,
      bodyHtml: `<p>Sending this again with the ${missing} missing from my earlier email.</p>`,
      quoteHtml: sent.html ?? forwardQuote(sentSource(sent, sent)),
      quoteImages: sent.inlineImages,
      useSignature: false,
      inReplyTo: sent.id,
    })
    void carryForwardAttachments([{ id: sent.id, kind: 'sent' }])
  }
  const openResend = useEffectEvent((resendId: string) => {
    fetch(`/api/mail/emails/${encodeURIComponent(resendId)}`, { headers: apiHeaders() })
      .then(response => response.json())
      .then(data => {
        if (data.ok) resendSent(data.email)
      })
      .catch(() => {})
  })

  useEffect(() => {
    if (!account) return
    const resendId = new URLSearchParams(window.location.search).get('resend')
    if (resendId) {
      window.history.replaceState(null, '', window.location.pathname)
      openResend(resendId)
    }
    const onResendLink = (event: Event) => {
      const id = (event as CustomEvent<string | null>).detail
      if (id) openResend(id)
    }
    window.addEventListener('mailbox:resend', onResendLink)
    return () => window.removeEventListener('mailbox:resend', onResendLink)
  }, [account])

  const openReplyBar = (entry: InboundEmail, kind: 'reply' | 'all' | 'forward') => {
    setReplyBar(kind)
    if (kind === 'all') {
      const { to, cc } = replyAllRecipients(entry)
      setReplyToList(to)
      setReplyCc(cc)
      setReplyRecipsEdited(true)
      return
    }
    setReplyToList([])
    setReplyCc([])
    setReplyRecipsEdited(kind === 'forward')
    if (kind === 'forward') void carryForwardAttachments([{ id: quickReplyTarget(entry).id, kind: 'inbound' }], 'reply')
  }

  const startReply = (entry: InboundEmail, kind: 'reply' | 'all' | 'forward') => {
    if (isPhone) {
      openReplyBar(entry, kind)
      if (kind === 'forward') setPhoneRecipsOpen(true)
      else phoneEditorRef.current?.commands.focus('end')
      return
    }
    if (kind === 'reply') replyTo(entry)
    else if (kind === 'all') replyAllTo(entry)
    else forwardInbound(quickReplyTarget(entry))
  }

  const printMessage = (subject: string, from: string, when: string, html: string | null, text: string | null, recipients: { to?: string[]; cc?: string[] } = {}) => {
    const frame = document.createElement('iframe')
    frame.style.position = 'fixed'
    frame.style.right = '0'
    frame.style.bottom = '0'
    frame.style.width = '0'
    frame.style.height = '0'
    frame.style.border = '0'
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals')
    document.body.appendChild(frame)
    const doc = frame.contentWindow?.document
    if (!doc) return
    // A printed message leaves the building — on a client's desk, in a file, attached to a
    // claim — so it carries the mark. Right-aligned against the header so it reads as
    // letterhead rather than as part of the message.
    const meta = `<table role="presentation" width="100%" style="font-family:Arial,sans-serif;font-size:13px;color:#333;border-bottom:1px solid #ddd;padding-bottom:12px;margin-bottom:16px;border-collapse:collapse;">
      <tr>
        <td style="vertical-align:top;">
          <div style="font-size:18px;font-weight:600;color:#111;margin-bottom:6px;">${escapeHtml(subject)}</div>
          <div><strong>From:</strong> ${escapeHtml(from)}</div>
          ${recipients.to?.length ? `<div><strong>To:</strong> ${escapeHtml(recipients.to.join(', '))}</div>` : ''}
          ${recipients.cc?.length ? `<div><strong>Cc:</strong> ${escapeHtml(recipients.cc.join(', '))}</div>` : ''}
          <div><strong>Date:</strong> ${escapeHtml(quoteDate(when))}</div>
        </td>
        <td style="vertical-align:top;text-align:right;width:110px;">
          <img src="${PRINT_MARK_URL}" alt="${escapeHtml(CLIENT_BRAND.name)}" width="64" height="46"
               style="display:inline-block;width:64px;height:auto;border:0;vertical-align:top;" />
          <div style="font-size:11px;color:#6B6480;padding-top:4px;">${CLIENT_BRAND.website}</div>
        </td>
      </tr>
    </table>`
    // print-color-adjust keeps the mark from being dropped by "background graphics off".
    const printCss = `<style>
      @page { margin: 14mm; }
      body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 14px; color: #111; line-height: ${readerSpacing}; word-break: break-word; overflow-wrap: anywhere; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      p { margin: 0 0 ${paragraphGap(readerSpacing)}; }
      ol, ul { padding-left: 40px; }
      ol[style*="padding-left:22px"], ul[style*="padding-left:22px"] { padding-left: 40px !important; }
      li { break-inside: avoid; }
      img { max-width: 100%; height: auto; }
      table { max-width: 100%; }
      .nc-earlier { margin-top: 28px; padding-top: 12px; border-top: 1px solid #ccc; }
      .nc-earlier-label { font-size: 12px; color: #666; margin: 0 0 12px; }
    </style>`
    let content = `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap;margin:0;">${escapeHtml(text?.trim() || html || '')}</pre>`
    if (html && hasMarkup(html)) {
      const split = splitQuotedTail(keepBlankLines(stripOwnPixel(pinColorScheme(html, false))))
      content = split.tail
        ? `${split.head}<div class="nc-earlier"><div class="nc-earlier-label">Earlier messages</div>${split.tail}</div>`
        : split.head
    }
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline' *; font-src * data:"><title>${escapeHtml(subject)}</title>${printCss}</head><body>${meta}${content}</body></html>`)
    doc.close()
    frame.contentWindow?.focus()
    window.setTimeout(() => {
      frame.contentWindow?.print()
      window.setTimeout(() => document.body.removeChild(frame), 1000)
    }, 250)
  }

  const downloadEml = (entry: { subject: string; from: string; to: string[]; receivedAt?: string; createdAt?: string; html: string | null; text: string | null }) => {
    const when = entry.receivedAt ?? entry.createdAt ?? new Date().toISOString()
    const lines = [
      `From: ${entry.from}`,
      `To: ${entry.to.join(', ')}`,
      `Subject: ${entry.subject}`,
      `Date: ${new Date(when).toUTCString()}`,
      'MIME-Version: 1.0',
      `Content-Type: ${entry.html ? 'text/html' : 'text/plain'}; charset=utf-8`,
      '',
      entry.html ?? entry.text ?? '',
    ]
    const blob = new Blob([lines.join('\r\n')], { type: 'message/rfc822' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${(entry.subject || 'message').replace(/[^\w.-]+/g, '_').slice(0, 60)}.eml`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const moveSelection = (direction: 1 | -1) => {
    if (!listItems.length) return
    const index = listItems.findIndex(item => item.id === selectedId)
    const nextIndex = index < 0 ? (direction === 1 ? 0 : listItems.length - 1) : Math.min(listItems.length - 1, Math.max(0, index + direction))
    const next = listItems[nextIndex]
    if (!next) return
    if (folder === 'drafts') setSelectedId(next.id)
    else if (inboxFolder) openInbound(next.id)
    else setSelectedId(next.id)
  }

  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const modKey = typeof navigator !== 'undefined' && !/Mac|iPhone|iPad/.test(navigator.platform) ? 'Ctrl' : '⌘'
  const chordRef = useRef<{ chord: Chord; at: number } | null>(null)

  const goToFolder = (key: Folder) => {
    cancelThreadOpen()
    setFolder(key)
    setSelectedId(null)
    setReaderOpenMobile(false)
    setRailOpen(false)
    setSelectedBulk(new Set())
  }

  const runUndo = (): boolean => {
    if (undo) {
      void undoSend()
      return true
    }
    if (!lastUndo) return false
    undoingRef.current = true
    try {
      lastUndo.revert()
    } finally {
      undoingRef.current = false
    }
    setLastUndo(null)
    setSentFlash('Undone')
    window.setTimeout(() => setSentFlash(''), 2500)
    return true
  }

  const stepMessage = (direction: 1 | -1) => {
    const heads = Array.from(document.querySelectorAll<HTMLElement>(`.${styles.threadMsgHead}`))
    if (!heads.length) return
    const current = heads.findIndex(head => head.contains(document.activeElement))
    const index = current < 0 ? (direction === 1 ? 0 : heads.length - 1) : Math.min(heads.length - 1, Math.max(0, current + direction))
    const head = heads[index]
    if (!head.hasAttribute('tabindex')) head.tabIndex = -1
    head.focus({ preventScroll: true })
    head.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  const flagOpenOrSelected = (flags: { read?: boolean; starred?: boolean; archived?: boolean; trashed?: boolean }) => {
    if (selectedBulk.size) {
      bulkFlag(flags)
      return
    }
    if (selectedInbound) {
      setInboundFlag(threadIds(selectedInbound.id), flags)
      return
    }
    if (!selectedSent) return
    const sentFlags: Partial<Pick<SentEmail, 'starred' | 'archived' | 'trashed' | 'unread'>> = {}
    if (flags.starred !== undefined) sentFlags.starred = flags.starred
    if (flags.archived !== undefined) sentFlags.archived = flags.archived
    if (flags.trashed !== undefined) sentFlags.trashed = flags.trashed
    if (flags.read !== undefined) sentFlags.unread = !flags.read
    setSentFlag(sentGroupIds(selectedSent.id), sentFlags)
  }

  const leaveConversation = () => {
    setSelectedId(null)
    setReaderOpenMobile(false)
  }

  const selectWhere = (keep: (item: (typeof listItems)[number]) => boolean) =>
    setSelectedBulk(new Set(listItems.filter(keep).map(item => item.id)))

  const focusCopyField = (index: number) => {
    setCcAuto(false)
    setShowCcBcc(true)
    window.setTimeout(() => ccRowsRef.current?.querySelectorAll<HTMLInputElement>('input[data-recipient-field]')[index]?.focus(), 60)
  }

  const runShortcut = (action: ShortcutAction, event: KeyboardEvent): boolean => {
    const current = selectedInbound ?? selectedSent
    switch (action) {
      case 'compose':
        pressCompose()
        return true
      case 'search':
        document.querySelector<HTMLInputElement>(`.${styles.search} input`)?.focus()
        return true
      case 'next':
        moveSelection(1)
        return true
      case 'previous':
        moveSelection(-1)
        return true
      case 'open':
        if (event.key === 'Enter' && event.target !== document.body) return false
        if (!selectedId) moveSelection(1)
        else if (inboxFolder && !selectedInbound) openInbound(selectedId)
        return true
      case 'backToList':
        closeReader()
        return true
      case 'nextMessage':
        stepMessage(1)
        return true
      case 'previousMessage':
        stepMessage(-1)
        return true
      case 'reply':
      case 'replyAll':
      case 'forward': {
        const kind = action === 'reply' ? 'reply' : action === 'replyAll' ? 'all' : 'forward'
        if (selectedInbound) startReply(selectedInbound, kind)
        else if (selectedSent && kind === 'forward') forwardSentMessage(selectedSent)
        else if (selectedSent) replyToSent(selectedSent, selectedDetail, kind === 'all' || settings.replyAllDefault)
        else return false
        return true
      }
      case 'star': {
        if (selectedBulk.size) {
          flagOpenOrSelected({ starred: listItems.some(item => selectedBulk.has(item.id) && !item.starred) })
          return true
        }
        if (!current) return false
        flagOpenOrSelected({ starred: !current.starred })
        return true
      }
      case 'archive':
        if (folder === 'trash' || (!current && !selectedBulk.size)) return false
        flagOpenOrSelected({ archived: folder !== 'archived' })
        leaveConversation()
        return true
      case 'delete':
        if (!current && !selectedBulk.size) return false
        flagOpenOrSelected({ trashed: folder !== 'trash' })
        leaveConversation()
        return true
      case 'spam': {
        const ids = selectedBulk.size ? Array.from(selectedBulk) : selectedInbound ? threadIds(selectedInbound.id) : []
        if (!ids.length) return false
        void markSpam(ids, folder !== 'spam')
        return true
      }
      case 'markRead':
      case 'markUnread': {
        if (!current && !selectedBulk.size) return false
        const read = action === 'markRead'
        flagOpenOrSelected({ read })
        if (read && selectedInbound && !selectedBulk.size) {
          rememberUndo('Marked as read', () => setInboundFlagRef.current(threadIds(selectedInbound.id), { read: false }))
        }
        return true
      }
      case 'snooze':
        if (!current) return false
        setSnoozeMenuOpen(true)
        return true
      case 'label':
        if (!current) return false
        setLabelMenuOpen(true)
        return true
      case 'toggleSelect':
        if (!selectedId) return false
        toggleBulk(selectedId)
        return true
      case 'selectAll':
        if (settingsOpen || filesOpen || !listItems.length) return false
        selectWhere(() => true)
        return true
      case 'selectNone':
        setSelectedBulk(new Set())
        return true
      case 'selectRead':
        selectWhere(item => !item.unread)
        return true
      case 'selectUnread':
        selectWhere(item => item.unread)
        return true
      case 'selectStarred':
        selectWhere(item => item.starred)
        return true
      case 'selectUnstarred':
        selectWhere(item => !item.starred)
        return true
      case 'undo':
        return runUndo()
      case 'help':
        setShortcutsOpen(true)
        return true
      case 'goInbox':
        goToFolder('inbox')
        return true
      case 'goStarred':
        goToFolder('starred')
        return true
      case 'goSnoozed':
        goToFolder('snoozed')
        return true
      case 'goSent':
        goToFolder('sent')
        return true
      case 'goScheduled':
        goToFolder('scheduled')
        return true
      case 'goDrafts':
        goToFolder('drafts')
        return true
      case 'goArchive':
        goToFolder('archived')
        return true
      case 'addCc':
        focusCopyField(0)
        return true
      case 'addBcc':
        focusCopyField(1)
        return true
      case 'changeFrom': {
        const picker = composeRef.current?.querySelector<HTMLButtonElement>('[aria-label="Send from mailbox"]')
        picker?.click()
        return Boolean(picker)
      }
      case 'discard':
        void discardCompose()
        return true
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
      if (event.key === 'Escape') {
        if (shortcutsOpen) setShortcutsOpen(false)
        else if (composeOpen && !composeMinimised) closeCompose()
        else if (filesOpen) setFilesOpen(false)
        else if (settingsOpen) closeSettings()
        else if (threadOpening || openFailed) { cancelThreadOpen(); setReaderOpenMobile(false) }
        else if (readerOpenMobile) closeReader()
        else if (selectedId) setSelectedId(null)
        return
      }
      if (!isLoggedIn || event.isComposing) return
      const inCompose = Boolean(composeOpen && !composeMinimised && composeRef.current?.contains(target))
      const pending = chordRef.current && Date.now() - chordRef.current.at < 1500 ? chordRef.current.chord : null
      chordRef.current = null
      const result = resolveShortcut(
        { key: event.key, shift: event.shiftKey, mod: event.metaKey || event.ctrlKey, alt: event.altKey },
        { enabled: Boolean(settings.keyboardShortcuts), typing, inCompose, chord: pending },
      )
      if (!result) return
      if ('chord' in result) {
        event.preventDefault()
        chordRef.current = { chord: result.chord, at: Date.now() }
        return
      }
      if (runShortcut(result.action, event)) event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    if (!isLoggedIn || !settings.desktopNotifications || notifyPermission !== 'granted') return
    void subscribePush(apiHeaders())
  }, [isLoggedIn, settings.desktopNotifications, notifyPermission, apiHeaders, selectedSent, selectedDetail])

  useEffect(() => {
    announce(
      inboxEmails.map(item => ({
        id: item.id,
        from: item.from,
        subject: item.subject,
        read: item.read,
      })),
    )
  }, [inboxEmails, announce])

  const [security, setSecurity] = useState<SecurityInfo | null>(null)
  const [totpSetup, setTotpSetup] = useState<{ secret: string; uri: string } | null>(null)
  const [emailEnrol, setEmailEnrol] = useState<{ challenge: string; sentTo: string } | null>(null)
  const [factorCode, setFactorCode] = useState('')
  useEffect(() => {
    writePending(LS_PENDING_ENROL_KEY, emailEnrol)
  }, [emailEnrol])
  useEffect(() => {
    if (!deepTarget || !isLoggedIn || checking) return
    setSettingsTab('security')
    setSettingsOpen(true)
    if (deepTarget.enrol) {
      setEmailEnrol({ challenge: deepTarget.enrol.challenge, sentTo: deepTarget.enrol.sentTo })
      if (deepTarget.code) setFactorCode(spacedCode(deepTarget.code))
    }
    setDeepTarget(null)
  }, [deepTarget, isLoggedIn, checking])
  const [factorOff, setFactorOff] = useState<{ which: 'authenticator' | 'email'; password: string } | null>(null)
  const [securityBusy, setSecurityBusy] = useState(false)
  const [securityMsg, setSecurityMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)

  const loadSecurity = useCallback(async () => {
    const response = await fetch('/api/mail/security', { headers: apiHeaders() }).catch(() => null)
    const data = await response?.json().catch(() => null)
    if (data?.ok) setSecurity(data as SecurityInfo)
  }, [apiHeaders])

  useEffect(() => {
    if (settingsOpen && settingsTab === 'security') void loadSecurity()
  }, [settingsOpen, settingsTab, loadSecurity])

  const securityAction = useCallback(
    async (body: Record<string, string>, done: string | null): Promise<Record<string, unknown> | null> => {
      setSecurityBusy(true)
      setSecurityMsg(null)
      try {
        const response = await fetch('/api/mail/security', { method: 'POST', headers: apiHeaders(), body: JSON.stringify(body) })
        const data = await response.json().catch(() => null)
        if (!data?.ok) {
          setSecurityMsg({ tone: 'bad', text: data?.error ?? 'That did not work. Try again.' })
          return null
        }
        if (done) setSecurityMsg({ tone: 'ok', text: done })
        return data
      } catch {
        setSecurityMsg({ tone: 'bad', text: 'Couldn’t reach the server. Check your connection and try again.' })
        return null
      } finally {
        setSecurityBusy(false)
      }
    },
    [apiHeaders],
  )

  const totpQr = useMemo(() => {
    if (!totpSetup) return ''
    const code = qrcode(0, 'M')
    code.addData(totpSetup.uri)
    code.make()
    return code.createSvgTag({ cellSize: 4, margin: 2, scalable: true })
  }, [totpSetup])

  const changePassword = useCallback(async () => {
    setPwMsg(null)
    if (pwNext !== pwRepeat) {
      setPwMsg({ tone: 'bad', text: 'The two new passwords do not match.' })
      return
    }
    setPwBusy(true)
    try {
      const response = await fetch('/api/mail/password', {
        method: 'POST',
        headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: pwCurrent, next: pwNext }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.ok) {
        setPwMsg({ tone: 'bad', text: data?.error ?? 'Could not change your password.' })
        return
      }
      setPwCurrent(''); setPwNext(''); setPwRepeat('')
      setPwMsg({ tone: 'ok', text: 'Password changed. Other devices have been signed out.' })
      // The nudge should go the moment the reason for it does.
      setAccount(current => (current ? { ...current, defaultPassword: false } : current))
    } catch {
      setPwMsg({ tone: 'bad', text: 'Could not reach the server. Try again.' })
    } finally {
      setPwBusy(false)
    }
  }, [apiHeaders, pwCurrent, pwNext, pwRepeat])

  // Tracked so the panel can show it is working. Without it an empty list and a list
  // that has not arrived look the same, and the panel claims there are no files while
  // it is still fetching them.
  const [sharesLoading, setSharesLoading] = useState(true)
  const [libraryLoading, setLibraryLoading] = useState(true)

  const loadShares = useCallback(async () => {
    setSharesLoading(true)
    try {
      const response = await fetch(`/api/mail/share${mailboxQuery}`, { headers: apiHeaders() })
      const data = await response.json()
      if (data.ok) setShares(data.shares)
    } catch {
      // Keep whatever list was already showing.
    } finally {
      setSharesLoading(false)
    }
  }, [apiHeaders, mailboxQuery])

  const [libraryInbox, setLibraryInbox] = useState<LibraryFile[]>([])
  const loadLibrary = useCallback(async () => {
    setLibraryLoading(true)
    try {
      const response = await fetch(`/api/mail/attachments${mailboxQuery}`, { headers: apiHeaders() })
      const data = await response.json()
      if (data.ok) setLibraryInbox(data.files)
    } catch {
      // Keep whatever list was already showing.
    } finally {
      setLibraryLoading(false)
    }
  }, [apiHeaders, mailboxQuery])

  useEffect(() => {
    if (!filesOpen) {
      setShareDraft(null)
      setShareResult(null)
      setFilesMsg('')
      return
    }
    loadShares()
    loadLibrary()
  }, [filesOpen, loadShares, loadLibrary])

  const libraryFiles = useMemo<LibraryFile[]>(() => {
    const fromInbox = libraryInbox
    const fromSent = Object.values(detailCache).flatMap(detail =>
      detail.attachments
        .filter(file => file.downloadUrl && !file.shareId)
        .map(file => ({
          messageId: detail.id,
          filename: file.filename,
          size: file.size,
          url: file.downloadUrl,
          subject: detail.subject,
          from: detail.from,
          at: (detail as unknown as { createdAt?: string }).createdAt ?? '',
          sent: true,
        })),
    )
    return [...fromInbox, ...fromSent].sort((first, second) => (first.at < second.at ? 1 : -1))
  }, [libraryInbox, detailCache])

  const openAttachmentLink = (attachment: Attachment) => {
    if (!attachment.uid) return
    const big = attachment.size > ATTACH_LIMIT_BYTES
    setLinkEdit({
      kind: 'attachment',
      uid: attachment.uid,
      filename: attachment.filename,
      big,
      asLink: true,
      value: attachment.link ?? defaultLinkSettings(attachment.filename),
      busy: false,
      error: '',
      note: '',
    })
  }

  const saveLinkEdit = useCallback(async () => {
    if (!linkEdit) return
    setLinkEdit(current => (current ? { ...current, busy: true, error: '' } : current))
    const fail = (error: string) => setLinkEdit(current => (current ? { ...current, busy: false, error } : current))
    const patchShare = async (id: string, value: LinkSettingsValue, withPassword: boolean) => {
      const response = await fetch('/api/mail/share', {
        method: 'PATCH',
        headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, settings: linkSettingsPayload(value), ...(withPassword ? { password: value.password } : {}) }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.ok) throw new Error(data?.error ?? 'Could not save the link settings.')
    }
    try {
      if (linkEdit.kind === 'share') {
        await patchShare(linkEdit.id, linkEdit.value, false)
        setLinkEdit(null)
        loadShares()
        return
      }
      const target = attachments.find(entry => entry.uid === linkEdit.uid)
      if (!target) return setLinkEdit(null)
      if (!linkEdit.asLink && !linkEdit.big) {
        if (target.shareId) {
          await fetch(`/api/mail/share?id=${encodeURIComponent(target.shareId)}`, { method: 'DELETE', headers: apiHeaders() }).catch(() => {})
        }
        setAttachments(list =>
          list.map(entry => (entry.uid === target.uid ? { ...entry, shareId: undefined, shareUrl: undefined, link: undefined } : entry)),
        )
        return setLinkEdit(null)
      }
      if (target.shareId) {
        await patchShare(target.shareId, linkEdit.value, true)
        setAttachments(list => list.map(entry => (entry.uid === target.uid ? { ...entry, link: linkEdit.value } : entry)))
        return setLinkEdit(null)
      }
      if (!target.file) return fail('Attach the file again to send it as a link.')
      const uid = linkEdit.uid
      setAttachments(list => list.map(entry => (entry.uid === uid ? { ...entry, uploading: true, progress: 0 } : entry)))
      try {
        const finished = await uploadAsShare(target.file, uid, linkEdit.value)
        setAttachments(list =>
          list.map(entry => (entry.uid === uid ? { ...entry, shareId: finished.shareId, shareUrl: finished.shareUrl, link: finished.link, uploading: false } : entry)),
        )
        setLinkEdit(null)
      } catch (err) {
        setAttachments(list => list.map(entry => (entry.uid === uid ? { ...entry, uploading: false, progress: 0 } : entry)))
        throw err
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save the link settings.')
    }
  }, [apiHeaders, attachments, linkEdit, loadShares, uploadAsShare])

  const linkEditUrl = !linkEdit
    ? null
    : linkEdit.kind === 'share'
      ? `${window.location.origin}/share/${linkEdit.id}`
      : attachments.find(entry => entry.uid === linkEdit.uid)?.shareUrl ?? null

  const openShareDialog = (file: LibraryFile) => {
    setShareDraft(file)
    setShareResult(null)
    setShareLink(defaultLinkSettings(file.filename, 7))
    setFilesMsg('')
  }

  const createShareLink = async () => {
    if (!shareDraft) return
    setShareBusy(true)
    setFilesMsg('')
    try {
      const response = await fetch('/api/mail/share/attachment', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          messageId: shareDraft.messageId,
          filename: shareDraft.filename,
          ...linkSettingsPayload(shareLink),
          password: shareLink.password.trim() || undefined,
        }),
      })
      const data = await response.json()
      if (!data.ok) throw new Error(data.error || 'Could not create the link.')
      setShareResult(data.url)
      loadShares()
    } catch (err) {
      setFilesMsg(err instanceof Error ? err.message : 'Could not create the link.')
    } finally {
      setShareBusy(false)
    }
  }

  const revokeShareLink = async (id: string) => {
    const agreed = await confirm({
      title: 'Revoke this link?',
      body: 'Anyone holding it loses access immediately, including people you have already sent it to.',
      confirmLabel: 'Revoke link',
      danger: true,
    })
    if (!agreed) return
    await fetch(`/api/mail/share?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: apiHeaders() }).catch(() => {})
    loadShares()
  }

  const changeSharePassword = async (id: string) => {
    const next = await promptFor({
      title: 'Password for this link',
      body: 'Anyone opening the link is asked for this. Leave it blank to remove the password entirely.',
      confirmLabel: 'Save password',
      field: { label: 'Password', type: 'password', placeholder: 'Blank removes it' },
    })
    if (next === null) return
    await fetch('/api/mail/share', {
      method: 'PATCH',
      headers: apiHeaders(),
      body: JSON.stringify({ id, password: next }),
    }).catch(() => {})
    loadShares()
  }

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setFilesMsg('Link copied.')
    } catch {
      setFilesMsg(value)
    }
  }

  const accountName = account?.name ?? null
  const identityName =
    settings.senderName.trim() || accountName || (account?.address || email || '').split('@')[0] || 'Not signed in'
  const identityInitial = identityName.trim().charAt(0).toUpperCase() || '?'

  const signOut = async () => {
    const agreed = await confirm({
      title: 'Sign out?',
      body: 'You will need your password to get back in.',
      confirmLabel: 'Sign out',
    })
    if (!agreed) return
    // The cookie is httpOnly, so only the server can retire it. Awaited rather than
    // fired off: clearing local state first would show a signed-out screen while the
    // session was still live, and a reload would walk straight back in.
    try {
      await fetch('/api/mail/logout', { method: 'POST' })
    } catch {
      await confirm({
        title: 'Still signed in',
        body: 'We could not reach the server to end your session. Check your connection and try again.',
        confirmLabel: 'OK',
      })
      return
    }
    localStorage.removeItem(LS_EMAIL_KEY)
    localStorage.removeItem(LS_PASSWORD_KEY)
    forgetSavedInboxes()
    setEmail('')
    setPassword('')
    setIsLoggedIn(false)
    window.location.reload()
  }

  const requestReset = async () => {
    setLoginError('')
    if (!email) {
      setLoginError('Enter your account email first')
      return
    }
    setResetBusy(true)
    try {
      const response = await fetch('/api/mail/request-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, turnstile: humanToken }),
      })
      setHumanRound(round => round + 1)
      setHumanToken('')
      const data = await response.json().catch(() => ({}))
      const paused = readPause(response.status, response.headers.get('retry-after'), data)
      if (paused) {
        pauseReset(paused)
        return
      }
      if (!response.ok || data.ok === false) {
        setLoginError(typeof data.error === 'string' ? data.error : 'The reset link could not be sent. Try again.')
        return
      }
      setResetMessage(typeof data.message === 'string' ? data.message : '')
      setResetAgainAt(data.throttled === true ? readThrottle(data) : null)
      setResetSent(true)
    } catch {
      setLoginError('Network error — try again')
    } finally {
      setResetBusy(false)
    }
  }

  // Whoever the message will actually leave as: the mailbox being acted on when an
  // admin is standing in for someone, otherwise the signed-in one. The server picks
  // the sender the same way, so what compose shows is what the recipient sees.
  const sendingAddress = actingAs ?? account?.address ?? email
  const scheduledForSelected = selectedSent?.scheduledAt ? new Date(selectedSent.scheduledAt).getTime() : null
  const folderTitles: Record<Folder, string> = {
    inbox: 'Inbox',
    starred: 'Starred',
    snoozed: 'Snoozed',
    sent: 'Sent',
    scheduled: 'Scheduled',
    drafts: 'Drafts',
    archived: 'Archive',
    spam: 'Spam',
    trash: 'Trash',
  }

  const readerIdle = !threadOpening && !openFailed && !selectedInbound && !selectedSent
  const [settledIdle, setSettledIdle] = useState(readerIdle)
  useEffect(() => {
    if (settledIdle === readerIdle) return
    const timer = window.setTimeout(() => setSettledIdle(readerIdle), LIST_EASE_MS)
    return () => window.clearTimeout(timer)
  }, [readerIdle, settledIdle])

  if (checking) return <AccessCheck />

  if (!isLoggedIn) {
    if (resetMode) {
      return (
        <LoginShell domains={LOGIN_DOMAINS}>
          <div className={styles.loginCard}>
            <div className={styles.loginBrand}>
              <h1 className={styles.loginTitle}>Reset password</h1>
            </div>
            {resetSent ? (
              <>
                <p className={styles.loginSub}>
                  {resetMessage
                    ? resetMessage
                    : `If ${email} is an account, a reset link is on its way.`}
                </p>
                {resetAgainIn > 0 && <p className={styles.codeSentNote}>You can ask for a new one in {formatWait(resetAgainIn)}.</p>}
                <button className={styles.loginBtn} onClick={() => { setResetMode(false); setResetSent(false); setResetMessage(''); setResetAgainAt(null) }}>
                  Back to sign in
                </button>
              </>
            ) : (
              <>
                <p className={styles.loginSub}>Enter your account email and we&apos;ll send a reset link.</p>
                <label className={styles.loginField}>
                  <span>Email</span>
                  <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="username" />
                </label>
                {loginError && <p className={styles.loginError}>{loginError}</p>}
                {resetPaused ? (
                  <RequestPause pause={resetPaused} onEnd={endResetPause} />
                ) : (
                  <>
                    {humanKey && <HumanCheck key={humanRound} siteKey={humanKey} onToken={setHumanToken} />}
                    <button className={styles.loginBtn} onClick={requestReset} disabled={resetBusy || (Boolean(humanKey) && !humanToken)}>
                      {resetBusy ? 'Sending…' : 'Send reset link'}
                    </button>
                  </>
                )}
                <button className={styles.loginTextLink} onClick={() => { setResetMode(false); setLoginError('') }}>
                  ← Back to sign in
                </button>
              </>
            )}
            <PauseAnnouncer text={resetAnnouncement} />
          </div>
        </LoginShell>
      )
    }
    if (secondStep) {
      const byEmail = secondStep.method === 'email'
      const other = secondStep.methods.find(method => method !== secondStep.method)
      return (
        <LoginShell domains={LOGIN_DOMAINS}>
          <form
            method="post"
            className={styles.loginCard}
            onSubmit={event => {
              event.preventDefault()
              if (secondCode.replace(/\s/g, '').length === 6) void finishSecondStep()
            }}
          >
            <div className={styles.loginBrand}>
              <h1 className={styles.loginTitle}>Two-step sign-in</h1>
            </div>
            <p className={styles.loginSub}>
              {!byEmail
                ? 'Enter the 6-digit code from your authenticator app.'
                : secondStep.emailSent
                  ? `Enter the 6-digit code sent to ${secondStep.emailHint ?? 'your alternate email'}.`
                  : loginBusy
                    ? `Sending a 6-digit code to ${secondStep.emailHint ?? 'your alternate email'}…`
                    : `Your 6-digit code goes to ${secondStep.emailHint ?? 'your alternate email'}.`}
            </p>
            {byEmail && secondStep.emailSent && secondStep.throttled && (
              <p className={styles.codeSentNote} role="status">
                We&apos;ve just sent a code to {secondStep.emailHint ?? 'your alternate email'}. It can take a minute to arrive, so check spam too.
                {resendIn > 0 && <> You can ask for a new one in {formatWait(resendIn)}.</>}
              </p>
            )}
            <label className={styles.loginField}>
              <span>Code</span>
              <input
                className={styles.codeInput}
                value={secondCode}
                onChange={event => setSecondCode(event.target.value.replace(/[^\d ]/g, '').slice(0, 7))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123 456"
                autoFocus
                required
              />
            </label>
            {loginError && (
              <div className={styles.loginErrorBox} role="alert">
                <p className={styles.loginError}>{loginError}</p>
              </div>
            )}
            {codePaused ? (
              <RequestPause pause={codePaused} onEnd={endCodePause} />
            ) : (
              <button type="submit" className={styles.loginBtn} disabled={loginBusy || secondCode.replace(/\s/g, '').length !== 6}>
                {loginBusy
                  ? <><span className={styles.loginSpinner} aria-hidden />{byEmail && !secondStep.emailSent ? 'Sending…' : 'Checking…'}</>
                  : 'Sign in'}
              </button>
            )}
            {byEmail && !codePaused && (
              <button type="button" className={styles.loginTextLink} disabled={loginBusy || resendIn > 0} onClick={() => void sendLoginEmailCode()}>
                {!secondStep.emailSent ? 'Send a code' : resendIn > 0 ? `Send another code in ${formatWait(resendIn)}` : 'Send another code'}
              </button>
            )}
            {other && (
              <button
                type="button"
                className={styles.loginTextLink}
                onClick={() => {
                  setLoginError('')
                  setSecondCode('')
                  setSecondStep(current => (current ? { ...current, method: other } : current))
                }}
              >
                {other === 'email' ? 'Use an email code instead' : 'Use your authenticator app instead'}
              </button>
            )}
            <button
              type="button"
              className={styles.loginTextLink}
              onClick={() => { setSecondStep(null); setSecondCode(''); setLoginError('') }}
            >
              ← Back to sign in
            </button>
            <PauseAnnouncer text={codeAnnouncement} />
          </form>
        </LoginShell>
      )
    }
    return (
      <LoginShell domains={LOGIN_DOMAINS}>
        <form
          method="post"
          className={styles.loginCard}
          onSubmit={event => {
            event.preventDefault()
            setLoginError('')
            attemptLogin(email, password, false)
          }}
        >
          <div className={styles.loginBrand}>
            <h1 className={styles.loginTitle}>Sign in</h1>
          </div>
          <p className={styles.loginSub}>Admin access only. Sign in with your account credentials.</p>
          <label className={styles.loginField}>
            <span>Email</span>
            {/* Everyone here is at the same domain, so only the part before it is typed.
                The domain stays editable for the occasional account somewhere else. */}
            <div className={styles.loginAddr}>
              <input
                className={styles.loginLocal}
                value={loginRaw}
                onChange={event => {
                  const typed = event.target.value
                  setLoginRaw(typed)
                  // A seat's sign-in address can live outside this mailbox's own domains, so a
                  // full address is taken as typed; the picker only completes a bare local part.
                  const trimmed = typed.trim()
                  const [local, domain] = trimmed.split('@')
                  setEmail(domain ? trimmed.toLowerCase() : `${local}@${loginDomain}`)
                }}
                autoComplete="username webauthn"
                placeholder="you"
                required
              />
              {!loginRaw.includes('@') && (LOGIN_DOMAINS.length > 1 ? (
                <MailSelect
                  value={loginDomain}
                  options={LOGIN_DOMAINS.map(entry => ({ value: entry, label: `@${entry}` }))}
                  ariaLabel="Domain"
                  buttonClassName={styles.loginDomain}
                  onChange={value => {
                    setLoginDomain(value)
                    setEmail(current => `${current.split('@')[0]}@${value}`)
                    try { localStorage.setItem(LS_DOMAIN_KEY, value) } catch {}
                  }}
                />
              ) : domainOpen ? (
                <input
                  className={styles.loginDomainEdit}
                  value={loginDomain}
                  autoFocus
                  aria-label="Domain"
                  onChange={event => {
                    const next = event.target.value.replace(/^@+/, '')
                    setLoginDomain(next)
                    setEmail(current => `${current.split('@')[0]}@${next}`)
                  }}
                  onBlur={() => {
                    setDomainOpen(false)
                    localStorage.setItem(LS_DOMAIN_KEY, loginDomain)
                  }}
                  onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
                />
              ) : (
                <button
                  type="button"
                  className={styles.loginDomain}
                  onClick={() => setDomainOpen(true)}
                  title="Change the domain"
                >
                  @{loginDomain}
                </button>
              ))}
              {/* Appears once there is something to copy: the address is often needed
                  elsewhere, and it is only ever half-visible here. */}
              {email.split('@')[0] && (
                <button
                  type="button"
                  className={styles.loginCopy}
                  title={`Copy ${email}`}
                  aria-label={`Copy ${email}`}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(email)
                      setAddrCopied(true)
                      window.setTimeout(() => setAddrCopied(false), 1600)
                    } catch {
                      setAddrCopied(false)
                    }
                  }}
                >
                  {addrCopied ? ICONS.check : ICONS.copy}
                </button>
              )}
            </div>
          </label>
          <div className={styles.loginField}>
            <div className={styles.loginFieldHead}>
              <label htmlFor="login-password">Password</label>
              <button type="button" className={styles.loginInlineLink} onClick={() => { setResetMode(true); setLoginError('') }}>
                Forgot password?
              </button>
            </div>
            <div className={styles.pwWrap}>
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={event => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
              <button type="button" className={styles.pwToggle} onClick={() => setShowPassword(show => !show)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          {loginError && (
            <div className={styles.loginErrorBox} role="alert">
              <p className={styles.loginError}>{loginError}</p>
              {loginDetail && (
                <>
                  <button
                    type="button"
                    className={styles.loginDetailToggle}
                    onClick={() => setLoginDetailOpen(open => !open)}
                    aria-expanded={loginDetailOpen}
                  >
                    {loginDetailOpen ? 'Hide details' : 'View more'}
                  </button>
                  {loginDetailOpen && <pre className={styles.loginDetail}>{loginDetail}</pre>}
                </>
              )}
            </div>
          )}
          {signinPaused ? (
            <RequestPause pause={signinPaused} onEnd={endSigninPause} />
          ) : (
            <>
              {humanKey && <HumanCheck key={humanRound} siteKey={humanKey} onToken={setHumanToken} />}
              <button type="submit" className={styles.loginBtn} disabled={loginBusy || (Boolean(humanKey) && !humanToken)}>
                {loginBusy ? <><span className={styles.loginSpinner} aria-hidden />Signing in…</> : 'Sign in'}
              </button>
            </>
          )}
          <PasskeySignIn
            disabled={loginBusy}
            onSignedIn={signedInEmail => {
              enterMailbox(signedInEmail)
            }}
            onError={message => { setLoginError(message); setLoginDetail('') }}
            onPaused={paused => { setLoginError(''); pauseSignin(paused) }}
          />
          <PauseAnnouncer text={signinAnnouncement} />
        </form>
      </LoginShell>
    )
  }

  const toggleThreadMsg = (message: InboundEmail) => {
    const isOpen = threadExpanded.has(message.id)
    const unreadCopies = messageCopies(message).filter(copy => !copy.read)
    if (!isOpen && unreadCopies.length) setInboundFlag(unreadCopies.map(copy => copy.id), { read: true })
    setThreadExpanded(current => withoutOrOnly(current, message.id, isOpen))
  }

  /** Only some kinds open in the lightbox; a zip has nothing to show, so it only downloads. */
  const previewable = (attachment: DownloadAttachment) =>
    ['image', 'pdf', 'text', 'video', 'audio'].includes(attachmentKind(attachment.filename))

  // Attachment strip: thumbnail (images) or typed card, each with Preview + Download.
  const renderAttachmentTiles = (fullList: DownloadAttachment[]) => {
    const embedded = fullList.filter(isEmbeddedImage)
    const embeddedKey = embedded[0]?.downloadUrl ?? embedded[0]?.filename ?? ''
    const list = embedded.length && !showEmbedded[embeddedKey]
      ? fullList.filter(entry => !isEmbeddedImage(entry))
      : fullList
    // A share is a page behind a password, not bytes we can put in the lightbox.
    const ready: PreviewItem[] = list
      .filter(entry => entry.downloadUrl && !entry.shareId)
      .map(entry => ({
        filename: entry.filename,
        url: entry.downloadUrl,
        size: entry.size,
        contentType: entry.contentType,
      }))
    return (
      <div className={styles.attachGrid}>
        {list.map((attachment, index) => {
          const kind = attachmentKind(attachment.filename)
          const usable = Boolean(attachment.downloadUrl) && !attachment.shareId
          const previewIndex = ready.findIndex(entry => entry.url === attachment.downloadUrl)
          return (
            <div key={`${attachment.filename}-${index}`} className={styles.attachTile}>
              <button
                type="button"
                className={styles.attachThumb}
                disabled={!usable && !attachment.shareId}
                title={usable || attachment.shareId ? undefined : 'This file is no longer stored'}
                onClick={() =>
                  attachment.shareId
                    ? window.open(attachment.downloadUrl, '_blank', 'noopener')
                    : usable && setPreview({ items: ready, index: Math.max(0, previewIndex) })
                }
                aria-label={attachment.shareId ? `Open ${attachment.filename}` : `Preview ${attachment.filename}`}
              >
                {usable && kind === 'image' ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbUrl(attachment.downloadUrl)} alt={attachment.filename} loading="lazy" decoding="async" fetchPriority="low" />
                ) : (
                  <span className={styles.attachGlyph}>
                    {kind === 'pdf' ? 'PDF'
                      : kind === 'text' ? 'TXT'
                      : kind === 'video' ? ICONS.play
                      : kind === 'audio' ? ICONS.music
                      : ICONS.file}
                  </span>
                )}
              </button>
              <div className={styles.attachInfo}>
                <Ticker className={styles.attachName} title={attachment.filename} enabled={tickerOn('attachName')}>{attachment.filename}</Ticker>
                <span className={styles.attachMeta}>
                  {attachment.size ? formatSize(attachment.size) : null}
                  {attachment.shareId ? `${attachment.size ? ' · ' : ''}shared link` : null}
                </span>
              </div>
              <div className={styles.attachActions}>
                {attachment.shareId ? (
                  <a className={styles.attachAction} href={attachment.downloadUrl} target="_blank" rel="noopener noreferrer">
                    Open link
                  </a>
                ) : usable ? (
                  <>
                    {previewable(attachment) && (
                      <button
                        type="button"
                        className={styles.attachAction}
                        onClick={() => setPreview({ items: ready, index: Math.max(0, previewIndex) })}
                      >
                        Preview
                      </button>
                    )}
                    <a className={styles.attachAction} href={attachment.downloadUrl} target="_blank" rel="noopener noreferrer">
                      Download
                    </a>
                  </>
                ) : (
                  // No bytes and no link: say so, rather than offer a button that does nothing.
                  <span className={styles.attachGone}>Not available</span>
                )}
              </div>
            </div>
          )
        })}
        {embedded.length > 0 && (
          <button
            type="button"
            className={styles.attachEmbeddedNote}
            onClick={() => setShowEmbedded(current => ({ ...current, [embeddedKey]: !current[embeddedKey] }))}
          >
            {showEmbedded[embeddedKey]
              ? `Hide ${embedded.length} embedded image${embedded.length === 1 ? '' : 's'}`
              : `${embedded.length} embedded image${embedded.length === 1 ? '' : 's'} from the signature — show`}
          </button>
        )}
      </div>
    )
  }

  const toggleAttachPreview = (uid?: string) =>
    setAttachExpanded(current => (current === uid ? null : uid ?? null))

  const copyAttachment = async (attachment: Attachment) => {
    const file = attachment.file
    if (!file) return
    try {
      let blob: Blob = file
      // Browsers accept only PNG on the clipboard, so anything else is redrawn first.
      if (file.type !== 'image/png') {
        const bitmap = await createImageBitmap(file)
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
        blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(out => (out ? resolve(out) : reject(new Error('Could not convert the image'))), 'image/png'),
        )
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setAttachCopied({ uid: attachment.uid ?? '', ok: true })
    } catch {
      setAttachCopied({ uid: attachment.uid ?? '', ok: false })
    }
    window.setTimeout(() => setAttachCopied(null), 1800)
  }

  const renderAttachChip = (attachment: Attachment, index: number, withExtras: boolean) => {
    const extension = (attachment.filename.split('.').pop() ?? '').slice(0, 4).toUpperCase()
    const open = attachExpanded === attachment.uid && Boolean(attachment.preview)
    const state = attachment.error
      ? attachment.error
      : attachment.uploading
        ? `${attachment.progress ?? 0}%`
        : attachment.uploaded
          ? 'Uploaded'
          : formatBytes(attachment.size)
    return (
      <span
        key={attachment.uid ?? `${attachment.filename}-${index}`}
        className={`${styles.attachChip} ${attachment.uploading ? styles.attachChipBusy : ''} ${attachment.error ? styles.attachChipBad : ''} ${attachment.uploaded ? styles.attachChipDone : ''} ${open ? styles.attachChipOpen : ''}`}
      >
        {attachment.uploading && (
          <span
            className={styles.attachProgress}
            style={{ transform: `scaleX(${(attachment.progress ?? 0) / 100})` }}
            aria-hidden
          />
        )}
        <span
          className={`${styles.attachChipRow} ${attachment.preview ? styles.attachChipRowOpens : ''}`}
          onClick={event => {
            // The row is the target, but the controls sitting in it keep their own jobs.
            if (!attachment.preview || (event.target as HTMLElement).closest('button')) return
            toggleAttachPreview(attachment.uid)
          }}
        >
          {attachment.preview ? (
            <button
              type="button"
              className={`${styles.attachThumb} ${styles.attachThumbBtn} ${attachment.uploading ? styles.attachThumbBusy : ''}`}
              aria-expanded={open}
              title={open ? 'Hide the image' : 'Show the image'}
              onClick={() => toggleAttachPreview(attachment.uid)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={attachment.preview} alt="" />
            </button>
          ) : (
            <span className={styles.attachThumb} aria-hidden>
              <span className={styles.attachThumbExt}>{extension || 'FILE'}</span>
            </span>
          )}
          <Ticker className={styles.attachChipName} title={attachment.filename} enabled={tickerOn('attachChip')}>{attachment.filename}</Ticker>
          <span className={styles.attachChipSize}>{state}</span>
          {attachment.error && attachment.file && (
            <button type="button" className={styles.attachRetry} onClick={() => retryUpload(attachment)}>
              Retry
            </button>
          )}
          {withExtras && !attachment.uploading && !attachment.error && attachment.shareId && (
            <>
              <span className={styles.attachLink} title="Sent as a download link, not an attachment">
                link
              </span>
              <button
                type="button"
                className={`${styles.attachLock} ${linkSummary(attachment.link) !== 'Link settings' ? styles.attachLockOn : ''}`}
                title={linkTerms(attachment.link) || 'Set a password, expiry, opening time and view or download limits'}
                onClick={() => openAttachmentLink(attachment)}
              >
                {linkSummary(attachment.link)}
              </button>
            </>
          )}
          {withExtras && !attachment.uploading && !attachment.error && !attachment.shareId && attachment.file && (
            <button
              type="button"
              className={styles.attachLock}
              title="Send this file as a protected link with a password, expiry and limits"
              onClick={() => openAttachmentLink(attachment)}
            >
              Send as link
            </button>
          )}
          <button
            type="button"
            className={styles.attachChipDrop}
            aria-label={`Remove ${attachment.filename}`}
            onClick={() => setAttachments(list => list.filter(entry => entry !== attachment))}
          >
            ×
          </button>
        </span>
        {attachment.preview && (
          <span className={styles.attachChipShot}>
            <span className={styles.attachChipShotInner}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={attachment.preview} alt={attachment.filename} />
              {attachment.uploading && (
                <span className={styles.attachShotVeil}>
                  <span className={styles.attachShotRing} aria-hidden />
                  <span className={styles.attachShotPct}>{attachment.progress ?? 0}%</span>
                </span>
              )}
              {attachment.file && (
                <button
                  type="button"
                  className={`${styles.attachShotCopy} ${attachCopied && attachCopied.uid === attachment.uid && !attachCopied.ok ? styles.attachShotCopyBad : ''}`}
                  onClick={() => void copyAttachment(attachment)}
                >
                  {attachCopied && attachCopied.uid === attachment.uid ? (attachCopied.ok ? 'Copied' : 'Blocked') : 'Copy'}
                </button>
              )}
              <span className={styles.attachShotFoot}>{formatBytes(attachment.size)}</span>
            </span>
          </span>
        )}
      </span>
    )
  }

/**
   * A message whose whole content is its attachments — scans, photos, a statement, a DMARC
   * report — used to read as "(no content)". Show every file where the body would have been,
   * for the types a browser can actually render; the rest get named rather than hidden.
   */
  const renderBodylessAttachment = (list: DownloadAttachment[]) => {
    const files = list.filter(entry => entry.downloadUrl && !entry.shareId)
    if (!files.length) return null
    const renderFile = (file: DownloadAttachment) => {
      const kind = attachmentKind(file.filename, file.contentType)
      const source = inlineUrl(file.downloadUrl)
      if (kind === 'image') {
        return <ProgressiveImage className={styles.bodyFileImage} fillClassName={styles.bodyFileImageFill} src={source} thumb={thumbUrl(file.downloadUrl)} alt={file.filename} loading="lazy" />
      }
      if (kind === 'pdf') return <iframe className={styles.bodyFileFrame} src={source} title={file.filename} />
      if (kind === 'video') return <video className={styles.bodyFileImage} src={source} controls preload="metadata" />
      if (kind === 'audio') return <audio className={styles.bodyFileAudio} src={source} controls preload="metadata" />
      // Office documents and archives have no native viewer; naming the file and offering it
      // beats a blank panel, and beats pretending a preview exists.
      return (
        <a className={styles.bodyFileCard} href={file.downloadUrl} target="_blank" rel="noopener noreferrer">
          <span className={styles.bodyFileGlyph}>{ICONS.file}</span>
          <span>
            <strong>{file.filename}</strong>
            <small>{formatSize(file.size)} · opens in a new tab</small>
          </span>
        </a>
      )
    }
    return (
      <div className={styles.bodyFiles}>
        {files.map((file, index) => (
          <Fragment key={`${file.downloadUrl}-${index}`}>{renderFile(file)}</Fragment>
        ))}
      </div>
    )
  }

  const inboundFileList = (message: InboundEmail): DownloadAttachment[] => {
    if (!visibleAttachments(message).length) return []
    // The stored-blob lookup answers with an empty array for anything it does not
    // hold, which is every file sent as a share link. Falling back only on null
    // left the header counting attachments the grid then refused to draw.
    const fetched = inboundAttachments[message.id]
    const inline = inlineAttachmentNames(message)
    return (fetched?.length || attachmentsComplete.has(message.id)
      ? fetched ?? []
      : message.attachments.map(entry => ({
          filename: entry.filename,
          size: entry.size ?? 0,
          downloadUrl: entry.shareId ? `/share/${entry.shareId}` : '',
          shareId: entry.shareId,
          contentId: entry.contentId,
        }))
    ).filter(entry => !inline.has(entry.filename))
  }

  const renderInboundAttachments = (message: InboundEmail) => {
    const list = inboundFileList(message)
    return list.length ? renderAttachmentTiles(list) : null
  }

  const toggleQuote = (id: string) =>
    setQuoteOpen(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  /** The line offering the repeated thread underneath a reply. */
  const renderQuoteLine = (id: string, shown: boolean) => (
    <button type="button" className={styles.quoteLine} aria-expanded={shown} onClick={() => toggleQuote(id)}>
      <span className={styles.quoteLineLabel}>
        {ICONS.chevron}
        {shown ? 'Hide earlier messages' : 'Show earlier messages'}
      </span>
    </button>
  )

  const renderInboundBody = (message: InboundEmail, framed: boolean) => {
    if (readerMode === 'plain') {
      return <pre className={styles.readerText}>{message.text?.trim() || htmlToSnippetText(message.html, null) || '(no text part)'}</pre>
    }
    if (readerMode === 'html') return <pre className={styles.readerSource}>{formatHtmlSource(message.html ?? '')}</pre>
    if (readerMode === 'raw') return <pre className={styles.readerSource}>{rawInboundMessage(message)}</pre>
    if (message.html === null && !bodyFetched.has(message.id) && !bodyMissing.has(message.id)) return <BodySkeleton />
    if (!hasMarkup(message.html)) {
      const source = message.text?.trim() ? message.text : (message.html ?? '')
      const plain = splitQuotedText(source)
      const textShown = quoteOpen.has(message.id)
      return (
        <>
          {message.html === null && bodyMissing.has(message.id) && (
            <div className={styles.bodyMissing} role="status">
              <span>Only a preview is showing. The full message has not downloaded yet.</span>
              <button type="button" onClick={() => setBodyRetry(count => count + 1)}>
                Try again
              </button>
            </div>
          )}
          {(textShown ? source : plain.head)
            ? <pre className={styles.readerText}>{textShown ? source : plain.head}</pre>
            : renderBodylessAttachment(inboundAttachments[message.id] ?? []) ?? <pre className={styles.readerText}>(no content)</pre>}
          {plain.tail && renderQuoteLine(message.id, textShown)}
        </>
      )
    }
    const split = splitQuotedTail(message.html)
    const bodyHtml = resolveInlineImages(
      healGooglePrivateImages(
        split.tail ? foldQuote(split.head, split.tail) : message.html,
        sentByUs(message.from) ? CLIENT_BRAND.markUrl : null,
      ),
      message.inlineImages,
      window.location.origin,
    )
    if (framed) {
      // Thread messages auto-size to content (whole conversation scrolls as one).
      // sandbox omits allow-scripts, so no email JS runs; CSP still blocks fetches.
      return (
        <>
          <LoadingFrame
            key={`${message.id}:${showRemote}`}
            className={styles.threadFrame}
            {...mailFrame(bodyHtml, { allowRemote: showRemote, sameOrigin: true, spacing: readerSpacing, theme: resolvedTheme })}
            title="Email content"
            onLoad={event => fitFrame(event.currentTarget)}
          />
        </>
      )
    }
    return <LoadingFrame key={`${message.id}:${showRemote}`} fill className={styles.readerFrame} {...mailFrame(bodyHtml, { allowRemote: showRemote, spacing: readerSpacing, theme: resolvedTheme })} title="Email content" />
  }

  // One message open at a time — opening another collapses the rest.
  const toggleExpanded = (id: string) => {
    setThreadExpanded(prev => withoutOrOnly(prev, id, prev.has(id)))
  }

  const messageOpen = (id: string) => (messagesAlwaysOpen && !threadCollapsedAll) || threadExpanded.has(id)

  const renderCollapseAll = (items: ThreadItem[]) => {
    const anyOpen = items.some(item => messageOpen(item.id))
    const expandAll = () => {
      const ids = items.map(item => item.id)
      setThreadCollapsedAll(false)
      setThreadEverOpen(current => new Set([...current, ...ids]))
      setThreadExpanded(new Set(ids))
      const unread = items.flatMap(item => (item.kind === 'inbound' ? messageCopies(item.inbound).filter(copy => !copy.read) : []))
      if (unread.length) setInboundFlag(unread.map(copy => copy.id), { read: true })
    }
    const collapseAll = () => {
      setThreadCollapsedAll(true)
      setThreadExpanded(new Set())
    }
    return (
      <div className={styles.threadTools}>
        <button type="button" className={styles.orderToggle} onClick={anyOpen ? collapseAll : expandAll}>
          {anyOpen ? ICONS.collapseAll : ICONS.expandAll}
          {anyOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>
    )
  }

  const renderSentBody = (sent: SentEmail) => {
    const detail = detailCache[sent.id]
    if (!detail) return <div className={styles.threadPending}>{sentDetailFailed.has(sent.id) ? 'This message could not be loaded.' : 'Loading message…'}</div>
    const quoteShown = quoteOpen.has(sent.id)
    if (hasMarkup(detail.html)) {
      const split = splitQuotedTail(detail.html)
      return (
        <LoadingFrame
          key={sent.id}
          className={styles.threadFrame}
          {...mailFrame(resolveInlineImages(healGooglePrivateImages(split.tail ? foldQuote(split.head, split.tail) : detail.html, CLIENT_BRAND.markUrl), detail.inlineImages, window.location.origin), { allowRemote: true, sameOrigin: true, spacing: readerSpacing, theme: resolvedTheme })}
          title="Sent email"
          onLoad={event => fitFrame(event.currentTarget)}
        />
      )
    }
    const plainSent = detail.text?.trim() ? detail.text : (detail.html ?? '').trim()
    if (!plainSent) return renderBodylessAttachment(detail.attachments ?? []) ?? <pre className={styles.readerText}>(no content)</pre>
    const plain = splitQuotedText(plainSent)
    return (
      <>
        <pre className={styles.readerText}>{plain.tail && !quoteShown ? plain.head : plainSent}</pre>
        {plain.tail && renderQuoteLine(sent.id, quoteShown)}
      </>
    )
  }

  /** What we attached to a message we sent. The inbound side has always shown these. */
  const renderSentAttachments = (sent: SentEmail) => {
    const list = detailCache[sent.id]?.attachments ?? []
    return list.length ? renderAttachmentTiles(list) : null
  }

  // Bubble body: just the new message text (quoted history + signature stripped) with any
  // real images shown on top, like a chat message.
  // Queue any URLs we haven't judged yet for a reputation check; heuristics render instantly.
  // Plain function (not a hook) — it lives below an early return and is called through a ref.
  const scanLinks = (urls: string[]) => {
    const pending = urls.filter(url => !linkVerdicts[url])
    if (!pending.length) return
    setLinkVerdicts(current => {
      const next = { ...current }
      for (const url of pending) next[url] = inspectUrl(url)
      return next
    })
    fetch('/api/mail/link-check', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({ links: pending.map(url => ({ url })) }),
    })
      .then(response => response.json())
      .then(data => {
        if (!data?.ok || !data.results) return
        setLinkVerdicts(current => ({ ...current, ...data.results }))
      })
      .catch(() => {})
  }

  scanLinksRef.current = scanLinks

  // Turn bare URLs in plain-text bodies into real links, flagged by their safety verdict.
  const linkifyText = (body: string) => {
    // Cap the alternation: a sender controls how many URLs land here, and an
    // unbounded pattern turns a crafted message into a tab-hanging split().
    const urls = extractUrls(body).slice(0, 200)
    if (!urls.length) return body
    const pattern = new RegExp(`(${urls.map(url => url.replace(/^https:\/\/(?=www\.)/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
    return body.split(pattern).map((chunk, index) => {
      if (!chunk) return null
      const match = urls.find(url => url === chunk || url === `https://${chunk}`)
      if (!match) return <Fragment key={index}>{chunk}</Fragment>
      const judged = linkVerdicts[match] ?? inspectUrl(match)
      const danger = judged.verdict === 'dangerous'
      const warn = judged.verdict === 'suspicious'
      return (
        <a
          key={index}
          href={match}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className={`${styles.msgLink} ${danger ? styles.msgLinkBad : warn ? styles.msgLinkWarn : ''}`}
          title={judged.reasons.length ? judged.reasons.join(' · ') : match}
          onClick={event => {
            if (!danger) return
            // The dialog resolves after the click, so the navigation is cancelled
            // here and re-issued only once the answer is in.
            event.preventDefault()
            void confirm({
              title: 'This link looks unsafe',
              body: (
                <>
                  {judged.reasons.join(' · ')}
                  <br />
                  Only open it if you were expecting it from this sender.
                </>
              ),
              confirmLabel: 'Open anyway',
              danger: true,
            }).then(agreed => {
              if (agreed) window.open(match, '_blank', 'noopener,noreferrer')
            })
          }}
        >
          {chunk}
          {(danger || warn) && (
            <span className={danger ? styles.linkBadgeBad : styles.linkBadgeWarn}>
              <span className={styles.linkBadgeIcon}>{ICONS.alert}</span>
              {danger ? 'unsafe' : 'check'}
            </span>
          )}
        </a>
      )
    })
  }

  const renderBubbleBody = (html: string | null, text: string | null, allowRemote = true) => {
    const images = extractBubbleImages(html).filter(
      src => allowRemote || src.startsWith('data:') || src.startsWith(window.location.origin),
    )
    const body = cleanBubbleText(html, text)
    return (
      <div className={styles.bubbleContent}>
        {images.length > 0 && (
          <div className={styles.bubbleImages}>
            {images.map((src, index) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={index} className={styles.bubbleImg} src={src} alt="" loading="lazy" />
            ))}
          </div>
        )}
        {body ? (
          <div className={styles.bubbleText}>{linkifyText(body)}</div>
        ) : (
          images.length === 0 && <div className={styles.bubbleText}>(no text)</div>
        )}
      </div>
    )
  }

  const printThreadItem = async (item: ThreadItem) => {
    if (item.kind === 'sent') {
      const detail = await fetchSentDetail(item.sent.id)
      printMessage(item.sent.subject, detail?.from ?? item.sent.from, item.sent.createdAt, detail?.html ?? null, detail?.text ?? null, {
        to: item.sent.to,
        cc: detail?.cc ?? item.sent.cc,
      })
      return
    }
    const message = item.inbound
    printMessage(
      message.subject,
      message.from,
      message.receivedAt,
      message.html && resolveInlineImages(message.html, message.inlineImages, window.location.origin),
      message.text,
      { to: message.to, cc: message.cc },
    )
  }

  const replyToThreadItem = async (item: ThreadItem, everyone: boolean, items: ThreadItem[]) => {
    if (item.kind === 'sent') {
      replyToSent(item.sent, await fetchSentDetail(item.sent.id), everyone)
      return
    }
    const message = item.inbound
    const latestInbound = [...items].reverse().find(entry => entry.kind === 'inbound')
    if (latestInbound?.id === message.id) {
      startReply(message, everyone ? 'all' : 'reply')
      return
    }
    if (!everyone) {
      replyTo(message)
      return
    }
    const { to, cc } = replyAllFor(message, ownAddresses(message))
    openCompose({
      to,
      cc,
      intent: { kind: 'reply', to: senderLabel(fullFrom(message)) },
      subject: replySubject(message.subject, settings.subjectPrefixes),
      quoteHtml: quoteBlock(fullFrom(message), message.receivedAt, message.html, message.text),
      useSignature: true,
      inReplyTo: headerValue(message, 'message-id') || message.id,
    })
  }

  const downloadThreadItem = async (item: ThreadItem) => {
    if (item.kind === 'inbound') {
      downloadEml(item.inbound)
      return
    }
    const detail = await fetchSentDetail(item.sent.id)
    downloadEml({
      subject: item.sent.subject,
      from: detail?.from ?? item.sent.from,
      to: item.sent.to,
      createdAt: item.sent.createdAt,
      html: detail?.html ?? null,
      text: detail?.text ?? null,
    })
  }

  const renderSendError = (failure: { text: string; tick: number }, dismiss: () => void, placement: string) => (
    <div key={failure.tick} className={`${styles.sendError} ${placement}`} role="alert">
      <span className={styles.sendErrorIcon} aria-hidden>{ICONS.alert}</span>
      <span className={styles.sendErrorText}>{failure.text}</span>
      <button type="button" className={styles.sendErrorClose} onClick={dismiss} title="Dismiss" aria-label="Dismiss">
        {ICONS.close}
      </button>
    </div>
  )

  const renderMessageActions = (item: ThreadItem, items: ThreadItem[]) => {
    const tool = (title: string, icon: React.ReactNode, onPress: () => void) => (
      <button
        type="button"
        className={`${styles.threadMsgTool} ${styles.threadMsgToolBtn}`}
        title={title}
        aria-label={title}
        onClick={event => {
          event.stopPropagation()
          onPress()
        }}
      >
        {icon}
      </button>
    )
    const later = items.slice(items.findIndex(entry => entry.id === item.id))
    const unreadFromHere = later.flatMap(entry => (entry.kind === 'inbound' ? [entry.inbound.id] : []))
    const compact: MenuAction[] = isPhone
      ? [
          { key: 'reply-all', label: 'Reply all', icon: ICONS.replyAll, onSelect: () => void replyToThreadItem(item, true, items) },
          { key: 'forward', label: 'Forward', icon: ICONS.forward, onSelect: () => void forwardThreadMessage(items, item) },
        ]
      : []
    const more: MenuAction[] = [
      ...compact,
      ...(items.length > 1
        ? [{ key: 'forward-all', label: 'Forward all', icon: ICONS.forwardAll, onSelect: () => void forwardWholeThread(items) }]
        : []),
      { key: 'print', label: 'Print', icon: ICONS.print, onSelect: () => void printThreadItem(item) },
      { key: 'eml', label: 'Download .eml', icon: ICONS.download, onSelect: () => void downloadThreadItem(item) },
      ...(unreadFromHere.length
        ? [{ key: 'unread', label: 'Mark unread from here', icon: ICONS.unread, onSelect: () => setInboundFlag(unreadFromHere, { read: false }) }]
        : []),
      {
        key: 'delete',
        label: 'Delete this message',
        icon: ICONS.trash,
        danger: true,
        onSelect: () =>
          item.kind === 'sent' ? setSentFlag([item.sent.id], { trashed: true }) : setInboundFlag(messageCopies(item.inbound).map(copy => copy.id), { trashed: true }),
      },
    ]
    return (
      <span className={styles.threadMsgActions}>
        {tool('Reply', ICONS.reply, () => void replyToThreadItem(item, false, items))}
        {!isPhone && tool('Reply all', ICONS.replyAll, () => void replyToThreadItem(item, true, items))}
        {!isPhone && tool('Forward', ICONS.forward, () => void forwardThreadMessage(items, item))}
        <ActionMenu actions={more} label="More actions for this message" buttonClassName={`${styles.threadMsgTool} ${styles.threadMsgToolBtn}`} />
      </span>
    )
  }

  // One message in a conversation (inbound or our sent reply) — shared by list + bubble layouts.
  const pendingSendsIn = (items: ThreadItem[]): SentEmail[] => {
    const bare = (value?: string | null) => (value ?? '').replace(/[<>]/g, '').trim().toLowerCase()
    const tokens = new Set(
      items.flatMap(item =>
        item.kind === 'inbound'
          ? [item.id, ...messageTokens(item.inbound)].map(bare)
          : [item.id, item.sent.providerId ?? ''].map(bare),
      ).filter(Boolean),
    )
    return queuedSends.filter(sent => sent.delayed && tokens.has(bare(sent.inReplyTo)))
  }

  const renderPendingSend = (sent: SentEmail) => {
    const sendsAt = sent.scheduledAt ? Date.parse(sent.scheduledAt) : 0
    return (
      <div key={sent.id} className={`${styles.threadMsg} ${styles.threadMsgStatic} ${styles.threadMsgPending}`}>
        <div className={styles.threadMsgHead}>
          <span className={styles.avatar}>{(identityName || 'Y')[0].toUpperCase()}</span>
          <span className={styles.threadMsgMeta}>
            <span className={styles.threadMsgFrom}>
              <span className={styles.threadMsgFromText}>You</span>
            </span>
            <span className={styles.threadMsgSnippet}>{sent.preview || sent.subject}</span>
          </span>
          {sendsAt > now ? (
            renderSendNow(sent.id, `Sending in ${formatCountdown(sendsAt - now)}`, styles.threadPendingChip)
          ) : (
            <span className={styles.threadPendingChip}>Sending…</span>
          )}
          <button type="button" className={styles.toastUndo} onClick={() => void undoQueuedSend(sent.id)}>
            Undo
          </button>
        </div>
      </div>
    )
  }

  const recipientsLine = (recips: { to: string[]; cc: string[]; bcc: string[] }, emptyTo: string) =>
    (['to', 'cc', 'bcc'] as const)
      .filter(field => field === 'to' || recips[field].length)
      .map((field, index) => (
        <Fragment key={field}>
          {index > 0 && '  ·  '}
          {field}{' '}
          {recips[field].length ? <PeopleNames people={recips[field]} names={knownNames} preferNames={showNames} /> : emptyTo}
        </Fragment>
      ))
  const renderThreadMessage = (item: ThreadItem, open: boolean, layout: 'list' | 'bubbles', items: ThreadItem[]) => {
    const mine = item.kind === 'sent'
    const from = mine ? 'You' : <PeopleNames people={[item.inbound.from]} names={knownNames} preferNames={showNames} />
    const initial = (mine ? 'N' : parseAddress(item.inbound.from)[0] ?? '?').toUpperCase()
    const when = mine ? item.sent.createdAt : item.inbound.receivedAt
    const detail = mine ? detailCache[item.sent.id] : null
    const snippet = (
      mine ? (detail ? htmlToSnippetText(detail.html, detail.text) : item.sent.subject) : htmlToSnippetText(item.inbound.html, item.inbound.text)
    ).slice(0, 100)
    const unread = !mine && !item.inbound.read
    // Who each reply actually went to. A thread quietly gains and loses people in Cc, and
    // that is the change most worth noticing partway down a conversation.
    const recips = mine
      ? { to: item.sent.to, cc: detail?.cc ?? [], bcc: detail?.bcc ?? [] }
      : { to: item.inbound.to, cc: item.inbound.cc ?? [], bcc: item.inbound.bcc ?? [] }
    const recipsLine = recipientsLine(recips, 'you')
    const detailsOpen = msgDetails.has(item.id)
    const toggleMsgDetails = () =>
      setMsgDetails(current => {
        const next = new Set(current)
        if (next.has(item.id)) next.delete(item.id)
        else next.add(item.id)
        return next
      })
    const hasAttach = mine ? (detail?.attachments?.length ?? 0) > 0 : inboundFileList(item.inbound).length > 0
    const folds = !messagesAlwaysOpen || threadCollapsedAll || layout === 'bubbles'
    const shellClass =
      layout === 'bubbles'
        ? `${styles.bubble} ${mine ? styles.bubbleOut : styles.bubbleIn} ${open ? styles.bubbleOpen : ''}`
        : `${styles.threadMsg} ${open ? styles.threadMsgOpen : ''} ${folds ? '' : styles.threadMsgStatic}`
    // Body stays mounted once opened so collapsing animates too, instead of snapping shut.
    const toggleOpen = () => {
      setThreadEverOpen(current => (current.has(item.id) ? current : new Set(current).add(item.id)))
      if (mine) toggleExpanded(item.id)
      else toggleThreadMsg(item.inbound)
    }
    return (
      <div key={item.id} className={shellClass}>
        {/* A container rather than a button: the print control has to sit in this row beside
            the attachment mark, and a button cannot hold another button. */}
        <div
          className={styles.threadMsgHead}
          {...(folds
            ? {
                role: 'button' as const,
                tabIndex: 0,
                'aria-expanded': open,
                onClick: toggleOpen,
                onKeyDown: (event: React.KeyboardEvent) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    toggleOpen()
                  }
                },
              }
            : {})}
        >
          <span className={styles.avatar}>{initial}</span>
          <span className={styles.threadMsgMeta}>
            <span className={styles.threadMsgFrom}>
              {unread && <span className={styles.unreadDot} />}
              <Ticker className={styles.threadMsgFromText} enabled={tickerOn('threadFrom')}>{from}</Ticker>
              {folds && !open && <span className={styles.threadMsgHint}>(click to open)</span>}
            </span>
            {!open && <Ticker className={styles.threadMsgSnippet} enabled={tickerOn('threadSnippet')}>{snippet}</Ticker>}
            {open && layout !== 'bubbles' && (
              <span
                className={`${styles.threadMsgRecips} ${styles.recipsToggle}`}
                onClick={event => {
                  event.stopPropagation()
                  toggleMsgDetails()
                }}
              >
                <Ticker className={styles.threadMsgRecipsText} enabled={tickerOn('readerTo')}>{recipsLine}</Ticker>
                <button
                  type="button"
                  className={styles.threadMsgDetails}
                  aria-expanded={detailsOpen}
                  onClick={event => {
                    event.stopPropagation()
                    toggleMsgDetails()
                  }}
                >
                  {detailsOpen ? 'Hide details' : 'Details'}
                </button>
              </span>
            )}
          </span>
          {hasAttach && (
            <span className={styles.threadMsgTool} title="Carries an attachment" aria-label="Carries an attachment">
              {ICONS.attach}
            </span>
          )}
          {renderMessageActions(item, items)}
          <span className={styles.threadMsgDate} title={quoteDate(when)}>{formatStamp(when)}</span>
          {folds && <span className={styles.threadChevron} aria-hidden>{ICONS.chevron}</span>}
        </div>
        {(open || threadEverOpen.has(item.id)) && (
          <div className={`${styles.threadMsgWrap} ${open ? styles.threadMsgWrapOpen : ''}`}>
          {open && detailsOpen && layout !== 'bubbles' && (
            <dl className={styles.fullHeaders}>
              <div><dt>From</dt><dd>{mine ? 'You' : item.inbound.from}</dd></div>
              <div><dt>To</dt><dd>{recips.to.join(', ') || '—'}</dd></div>
              {recips.cc.length > 0 && <div><dt>Cc</dt><dd>{recips.cc.join(', ')}</dd></div>}
              {recips.bcc.length > 0 && <div><dt>Bcc</dt><dd>{recips.bcc.join(', ')}</dd></div>}
              {!mine && item.inbound.replyTo.length > 0 && <div><dt>Reply-To</dt><dd>{item.inbound.replyTo.join(', ')}</dd></div>}
              <div><dt>Date</dt><dd>{quoteDate(when)}</dd></div>
              <div><dt>Message ID</dt><dd>{mine ? item.sent.id : headerValue(item.inbound, 'message-id') || item.inbound.id}</dd></div>
              {!mine && !plainSpoken && authSummary(item.inbound) && <div><dt>Security</dt><dd>{authSummary(item.inbound)}</dd></div>}
            </dl>
          )}
          <div className={styles.threadMsgBody}>
            {layout === 'bubbles' ? (
              mine && !detail ? (
                <div className={styles.threadPending}>{sentDetailFailed.has(item.sent.id) ? 'This message could not be loaded.' : 'Loading message…'}</div>
              ) : (
                <>
                  {mine ? renderSentAttachments(item.sent) : renderInboundAttachments(item.inbound)}
                  {renderBubbleBody(
                    mine
                      ? detail?.html ? resolveInlineImages(detail.html, detail.inlineImages, window.location.origin) : null
                      : item.inbound.html ? resolveInlineImages(item.inbound.html, item.inbound.inlineImages, window.location.origin) : null,
                    mine ? detail?.text ?? null : item.inbound.text,
                    mine || showRemote,
                  )}
                </>
              )
            ) : mine ? (
              <>
                {/* Files first. The document is what a broker opened the message for; the
                    covering note is read second, and burying the attachment under a long
                    quoted thread meant scrolling past the reply to reach the thing itself. */}
                {renderSentAttachments(item.sent)}
                {renderSentBody(item.sent)}
              </>
            ) : (
              <>
                {renderInboundAttachments(item.inbound)}
                {renderInboundBody(item.inbound, true)}
              </>
            )}
          </div>
          </div>
        )}
      </div>
    )
  }

  const reader = (() => {
    if (threadOpening) return <ReaderSkeleton />
    if (openFailed) {
      const failedRow = threads.find(row => row.threadId === openFailed.threadId)
      return (
        <div className={styles.openFailed} role="alert">
          <span className={styles.listErrorMark} aria-hidden />
          {failedRow?.subject && <p className={styles.openFailedSubject}>{failedRow.subject}</p>}
          <p className={styles.listErrorTitle}>This conversation did not open</p>
          <p className={styles.listErrorSub}>{openFailed.reason}</p>
          <button
            type="button"
            className={styles.listErrorRetry}
            onClick={() => void openThread(openFailed.threadId, openFailed.latestId)}
          >
            Try again
          </button>
        </div>
      )
    }
    if (selectedInbound) {
      const inbound = selectedInbound
      const inboundMembers = threadMembers(inbound.id)
      const unified = unifiedThread(inbound.id)
      const isThread = unified.length > 1
      const pendingHere = pendingSendsIn(unified)
      const starter = isThread ? unified[0] : null
      const starterInbound = starter?.kind === 'inbound' ? starter.inbound : null
      const headline = starter?.kind === 'sent'
        ? { from: starter.sent.from, to: starter.sent.to, cc: starter.sent.cc ?? [], bcc: starter.sent.bcc ?? [], replyTo: [] as string[], date: starter.sent.createdAt, source: null }
        : (() => {
            const message = starterInbound ?? inbound
            return { from: message.from, to: message.to, cc: message.cc, bcc: message.bcc, replyTo: message.replyTo, date: message.receivedAt, source: message }
          })()
      const remoteRefs = inboundMembers.reduce((total, message) => total + countRemoteRefs(message.html), 0)
      return (
        <>
          <div className={styles.readerHead}>
            <div className={styles.readerTitleRow}>
              <h2 className={styles.readerSubject}>
                {inbound.subject}
                {isThread && <span className={styles.threadCount}>{unified.length}</span>}
              </h2>
              <button
                className={`${styles.iconBtn} ${inbound.starred ? styles.iconBtnStarOn : ''}`}
                title={inbound.starred ? 'Unstar' : 'Star'}
                onClick={() => setInboundFlag(threadIds(inbound.id), { starred: !inbound.starred })}
              >
                {ICONS.star}
              </button>
            </div>
            {inbound.labels.length > 0 && (
              <div className={styles.readerLabels}>
                {inbound.labels.map(labelId => {
                  const label = LABEL_BY_ID.get(labelId)
                  if (!label) return null
                  return (
                    <span
                      key={labelId}
                      className={styles.labelPill}
                      style={{ color: label.color, borderColor: label.color } as React.CSSProperties}
                    >
                      {label.name}
                      <button
                        type="button"
                        aria-label={`Remove ${label.name}`}
                        onClick={() => toggleLabel(inbound.id, labelId)}
                      >
                        ×
                      </button>
                    </span>
                  )
                })}
              </div>
            )}
            <div className={styles.readerMeta}>
              <div className={styles.avatar}>{(parseAddress(headline.from)[0] ?? '?').toUpperCase()}</div>
              <div className={styles.readerMetaText}>
                <Ticker className={`${styles.readerFrom} ${styles.tickerBlock}`} enabled={tickerOn('readerFrom')}><PeopleNames people={[headline.from]} names={knownNames} preferNames={showNames} /></Ticker>
                <span className={`${styles.threadMsgRecips} ${styles.recipsToggle}`} onClick={() => setShowFullHeaders(open => !open)}>
                  <Ticker className={styles.threadMsgRecipsText} enabled={tickerOn('readerTo')}>
                    {recipientsLine(headline, 'you')}
                  </Ticker>
                  <button
                    className={styles.threadMsgDetails}
                    aria-expanded={showFullHeaders}
                    onClick={event => {
                      event.stopPropagation()
                      setShowFullHeaders(open => !open)
                    }}
                  >
                    {showFullHeaders ? 'Hide details' : 'Details'}
                  </button>
                </span>
              </div>
              <div className={styles.readerDate}>{readerDate(headline.date, now)}</div>
            </div>
            {inbound.risk && inbound.risk !== 'clean' && (
              <div className={styles.riskBanner} role="alert">
                <span className={styles.riskBannerIcon}>{ICONS.warn}</span>
                <span>
                  <strong>
                    {inbound.risk === 'virus'
                      ? 'A virus scan failed on this message'
                      : inbound.risk === 'spam'
                        ? 'This message looks like spam'
                        : 'This message may not be from who it claims'}
                  </strong>
                  {(inbound.riskReasons ?? []).length > 0 && (
                    <ul className={styles.riskBannerReasons}>
                      {(inbound.riskReasons ?? []).map(reason => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  )}
                  <span className={styles.riskBannerWhy}>
                    Treat links and attachments here with care, and do not enter passwords or payment details.
                  </span>
                  {inbound.risk === 'suspicious' && (inbound.riskReasons ?? []).some(reason => reason === FIRST_MESSAGE_REASON || isLookalikeReason(reason)) && (
                    <button
                      type="button"
                      className={styles.riskBannerTrust}
                      disabled={trustingId === inbound.id}
                      onClick={() => void trustSender(inbound)}
                    >
                      {trustingId === inbound.id ? 'Trusting…' : 'Trust this sender'}
                    </button>
                  )}
                </span>
              </div>
            )}
            {inbound.addressed && inbound.addressed !== 'direct' && (
              <p className={styles.copiedBanner} role="note">
                <span className={styles.copiedBannerIcon}>{ICONS.info}</span>
                {inbound.addressed === 'copied'
                  ? 'You were copied in this mail — it was addressed to someone else.'
                  : 'You were not addressed directly — this copy reached you another way.'}
              </p>
            )}
            {showFullHeaders && (
              <dl className={styles.fullHeaders}>
                <div><dt>From</dt><dd>{headline.from}</dd></div>
                <div><dt>To</dt><dd>{headline.to.join(', ') || '—'}</dd></div>
                {headline.cc.length > 0 && <div><dt>Cc</dt><dd>{headline.cc.join(', ')}</dd></div>}
                {headline.bcc.length > 0 && <div><dt>Bcc</dt><dd>{headline.bcc.join(', ')}</dd></div>}
                {headline.replyTo.length > 0 && <div><dt>Reply-To</dt><dd>{headline.replyTo.join(', ')}</dd></div>}
                <div><dt>Date</dt><dd>{new Date(headline.date).toUTCString()}</dd></div>
                {headline.source && <div><dt>Message ID</dt><dd>{headerValue(headline.source, 'message-id') || headline.source.id}</dd></div>}
                {headline.source && !plainSpoken && authSummary(headline.source) && <div><dt>Security</dt><dd>{authSummary(headline.source)}</dd></div>}
                {inbound.labels.length > 0 && <div><dt>Labels</dt><dd>{inbound.labels.join(', ')}</dd></div>}
              </dl>
            )}
          </div>
          <div className={styles.actions}>
            <button className={styles.actionBtn} onClick={() => startReply(inbound, 'reply')}>
              {ICONS.reply} Reply
            </button>
            {!settings.replyAllDefault && (
              <button className={styles.actionBtn} onClick={() => startReply(inbound, 'all')}>
                {ICONS.replyAll} Reply all
              </button>
            )}
            <button className={styles.actionBtn} onClick={() => startReply(inbound, 'forward')}>
              {ICONS.forward} Forward
            </button>
            {isThread && (
              <button className={styles.actionBtn} onClick={() => void forwardWholeThread(unified)}>
                {ICONS.forwardAll} Forward all
              </button>
            )}
            <span className={styles.actionSpacer} />
            <span className={styles.labelWrap} ref={labelWrapRef}>
              <button
                className={`${styles.iconBtn} ${labelMenuOpen ? styles.iconBtnOn : ''}`}
                title="Label"
                onClick={() => setLabelMenuOpen(open => !open)}
              >
                {ICONS.tag}
              </button>
              {labelMenuOpen && (
                <div className={styles.labelMenu}>
                  {LABELS.map(label => {
                    const applied = inbound.labels.includes(label.id)
                    return (
                      <button
                        key={label.id}
                        type="button"
                        className={`${styles.labelOption} ${applied ? styles.labelOptionOn : ''}`}
                        onClick={() => toggleLabel(inbound.id, label.id)}
                      >
                        <span className={styles.labelDot} style={{ background: label.color } as React.CSSProperties} />
                        {label.name}
                        {applied && <span className={styles.labelCheck}>✓</span>}
                      </button>
                    )
                  })}
                </div>
              )}
            </span>
            {folder !== 'trash' && (
              <button
                className={styles.iconBtn}
                title={inbound.archived ? 'Move to inbox' : 'Archive'}
                onClick={() => {
                  setInboundFlag(threadIds(inbound.id), { archived: !inbound.archived })
                  setSelectedId(null)
                  setReaderOpenMobile(false)
                }}
              >
                {inbound.archived ? ICONS.restore : ICONS.archive}
              </button>
            )}
            {inbound.threadId && (() => {
              // A snooze that has already come round leaves its timestamp behind, since
              // nothing runs to clear it. Asleep means the time is still ahead, which is
              // what every folder query asks too.
              const wakesAt = inbound.snoozedUntil ? Date.parse(inbound.snoozedUntil) : 0
              const asleep = wakesAt > Date.now()
              return (
              <span className={styles.snoozeWrap} ref={snoozeWrapRef}>
                <button
                  className={`${styles.iconBtn} ${snoozeMenuOpen ? styles.iconBtnOn : ''}`}
                  title={
                    asleep
                      ? `Snoozed until ${new Date(wakesAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })} — wake it now`
                      : 'Snooze'
                  }
                  aria-haspopup="menu"
                  aria-expanded={snoozeMenuOpen}
                  onClick={() => {
                    if (asleep) applySnooze(inbound.threadId ?? null, null)
                    else setSnoozeMenuOpen(open => !open)
                  }}
                >
                  {ICONS.snooze}
                </button>
                {snoozeMenuOpen && (
                  <div className={styles.snoozeMenu} role="menu">
                    {snoozeChoices.map(choice => (
                      <button
                        key={choice.key}
                        role="menuitem"
                        className={styles.snoozeItem}
                        onClick={() => applySnooze(inbound.threadId ?? null, choice.at)}
                      >
                        <span>{choice.label}</span>
                        <span className={styles.snoozeWhen}>
                          {choice.at.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </span>
              )
            })()}
            <button
              className={styles.iconBtn}
              title={inbound.read ? 'Mark unread' : 'Mark read'}
              onClick={() => setInboundFlag(threadIds(inbound.id), { read: !inbound.read })}
            >
              {ICONS.unread}
            </button>
            {folder === 'trash' ? (
              <button
                className={styles.iconBtn}
                title="Restore"
                onClick={() => {
                  setInboundFlag(threadIds(inbound.id), { trashed: false })
                  setSelectedId(null)
                }}
              >
                {ICONS.restore}
              </button>
            ) : (
              <button
                className={styles.iconBtn}
                title="Delete"
                onClick={() => {
                  setInboundFlag(threadIds(inbound.id), { trashed: true })
                  setSelectedId(null)
                  setReaderOpenMobile(false)
                }}
              >
                {ICONS.trash}
              </button>
            )}
            <ActionMenu
              label="More actions for this conversation"
              buttonClassName={styles.iconBtn}
              actions={[
                {
                  key: 'print',
                  label: 'Print',
                  icon: ICONS.print,
                  onSelect: () =>
                    printMessage(inbound.subject, inbound.from, inbound.receivedAt, inbound.html && resolveInlineImages(inbound.html, inbound.inlineImages, window.location.origin), inbound.text, { to: inbound.to, cc: inbound.cc }),
                },
                { key: 'eml', label: 'Download .eml', icon: ICONS.download, onSelect: () => downloadEml(inbound) },
              ]}
            />
          </div>
          <div className={styles.readerModeBar}>
            <div className={styles.readerModeTabs}>
              {(([
                ['preview', 'Preview'],
                ['plain', 'Plain text'],
                ['html', 'HTML'],
                ['raw', 'Raw'],
              ] as const).filter(([mode]) => !plainSpoken || mode === 'preview' || mode === 'plain')).map(([mode, label]) => (
                <button
                  key={mode}
                  className={`${styles.modeTab} ${readerMode === mode ? styles.modeTabActive : ''}`}
                  onClick={() => setReaderMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className={styles.readerLayoutTabs}>
              <button
                className={`${styles.modeTab} ${readerLayout === 'list' ? styles.modeTabActive : ''}`}
                onClick={() => chooseLayout('list')}
                title="Conversation list"
              >
                Conversation
              </button>
              <button
                className={`${styles.modeTab} ${readerLayout === 'bubbles' ? styles.modeTabActive : ''}`}
                onClick={() => chooseLayout('bubbles')}
                title="Chat bubbles"
              >
                Bubbles
              </button>
              {isThread && readerLayout === 'list' && (
                <>
                  <span className={styles.orderDivider} />
                  <button
                    className={styles.orderToggle}
                    onClick={() => setThreadOrder(current => (current === 'newest' ? 'oldest' : 'newest'))}
                    title={threadOrder === 'newest' ? 'Newest first — click for oldest first' : 'Oldest first — click for newest first'}
                  >
                    {threadOrder === 'newest' ? '↓ Newest' : '↑ Oldest'}
                  </button>
                </>
              )}
            </div>
          </div>
          {remoteRefs > 0 && !showRemote && readerMode === 'preview' && (
            <div className={styles.remoteBanner}>
              {ICONS.image}
              <span>Remote images blocked ({remoteRefs}) to protect against tracking.</span>
              <button className={styles.remoteShow} onClick={() => setShowRemote(true)}>
                Show images
              </button>
            </div>
          )}
          {inboxEarlier && inboxEarlier.threadId === inbound.threadId &&
            renderEarlierOffer({ key: `inbox:${inboxEarlier.threadId}`, subject: inboxEarlier.subject, latestAt: inboxEarlier.latestAt, join: () => void joinEarlierInbox(inboxEarlier) })}
          {isThread || pendingHere.length > 0 || readerLayout === 'bubbles' ? (
            <div className={readerLayout === 'bubbles' ? styles.bubbles : styles.thread}>
              {isThread && readerLayout === 'list' && renderCollapseAll(unified)}
              {/* Bubbles stay chronological — a chat reads oldest to newest. */}
              {!(readerLayout === 'bubbles' || threadOrder === 'oldest') && pendingHere.map(renderPendingSend)}
              {(readerLayout === 'bubbles' || threadOrder === 'oldest' ? unified : [...unified].reverse()).map(item =>
                renderThreadMessage(item, messageOpen(item.id), readerLayout, unified),
              )}
              {(readerLayout === 'bubbles' || threadOrder === 'oldest') && pendingHere.map(renderPendingSend)}
            </div>
          ) : (
            <div className={styles.readerBodyWrap}>
              <div
                className={styles.readerBody}
                style={attachBarHeight ? { marginBottom: attachBarHeight + 22 } : undefined}
              >
                {renderInboundBody(inbound, false)}
              </div>
              {inboundFileList(inbound).length > 0 &&
                (attachBar === 'closed' ? (
                  <div className={styles.attachPillWrap} ref={attachBarRef}>
                    <button
                      type="button"
                      className={styles.attachPill}
                      onClick={() => setAttachBar('open')}
                      title="Show attachments"
                    >
                      {ICONS.attach} {inboundFileList(inbound).length}
                    </button>
                  </div>
                ) : (
                  <div className={styles.attachFloat} ref={attachBarRef}>
                    <div className={styles.attachFloatHead}>
                      <button
                        type="button"
                        className={styles.attachFloatToggle}
                        onClick={() => setAttachBar(attachBar === 'open' ? 'collapsed' : 'open')}
                        title={attachBar === 'open' ? 'Collapse attachments' : 'Expand attachments'}
                        aria-expanded={attachBar === 'open'}
                      >
                        <span
                          className={`${styles.attachFloatChevron} ${attachBar === 'open' ? styles.attachFloatChevronOpen : ''}`}
                          aria-hidden
                        >
                          {ICONS.chevron}
                        </span>
                        <span className={styles.attachFloatTitle}>
                          {inboundFileList(inbound).length} attachment{inboundFileList(inbound).length > 1 ? 's' : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={styles.attachFloatClose}
                        onClick={() => setAttachBar('closed')}
                        title="Hide attachments"
                        aria-label="Hide attachments"
                      >
                        ✕
                      </button>
                    </div>
                    {attachBar === 'open' && (
                      <div className={styles.attachFloatBody}>{renderInboundAttachments(inbound)}</div>
                    )}
                  </div>
                ))}
            </div>
          )}
          {folder !== 'trash' && (() => {
            if (isPhone) {
              const phoneDraft = buildReplyDraft(inbound)
              const named = phoneDraft.to.map(address => parseAddress(address).split('@')[0])
              const phoneSummary = [
                `${replyBar === 'forward' ? 'Forward to' : 'To'} ${named.length ? named.join(', ') : 'choose recipients'}`,
                phoneDraft.cc.length ? `Cc ${phoneDraft.cc.length}` : null,
                phoneDraft.bcc.length ? `Bcc ${phoneDraft.bcc.length}` : null,
              ].filter(Boolean).join('  ·  ')
              const phoneCanSend = (Boolean(htmlToPlainText(replyRich).trim() || quickReply.trim()) || replyBar === 'forward') && !quickSending
              const dropRecipient = (address: string) => {
                const keep = (chip: string) => parseAddress(chip).toLowerCase() !== address
                setReplyRecipsEdited(true)
                setReplyToList(list => list.filter(keep))
                setReplyCc(list => list.filter(keep))
                setReplyBcc(list => list.filter(keep))
              }
              return (
                <div className={styles.phoneReply}>
                  {replyError && renderSendError(replyFailure, () => setReplyError(''), styles.replyError)}
                  {!composeOpen && attachments.length > 0 && (
                    <div className={styles.replyAttachRow}>
                      {attachments.map((attachment, index) => renderAttachChip(attachment, index, false))}
                    </div>
                  )}
                  <BlockedNote recipients={[...phoneDraft.to, ...phoneDraft.cc, ...phoneDraft.bcc]} blocked={blockedMap} sendAnyway={replySendAnyway} isAdmin={isAdmin} onRemove={dropRecipient} onToggleSendAnyway={toggleReplySendAnyway} />
                  <div className={styles.phoneReplyHead}>
                    <button type="button" className={styles.phoneReplyTo} onClick={() => openPhoneRecips(inbound)}>
                      {phoneSummary}
                    </button>
                    <button
                      type="button"
                      className={styles.phoneReplyIcon}
                      title="Write the reply full screen"
                      aria-label="Write the reply full screen"
                      onClick={() => openReplyPage(inbound)}
                    >
                      {ICONS.expand}
                    </button>
                  </div>
                  <div className={styles.phoneReplyRow}>
                    <button
                      type="button"
                      className={styles.phoneReplyIcon}
                      title="Attach a file"
                      aria-label="Attach a file"
                      onClick={() => replyFileRef.current?.click()}
                    >
                      {ICONS.attach}
                    </button>
                    <input
                      ref={replyFileRef}
                      type="file"
                      multiple
                      hidden
                      onChange={event => {
                        void onPickFiles(event.target.files)
                        event.target.value = ''
                      }}
                    />
                    <div className={styles.phoneReplyEditor}>
                      <RichEditor
                        compact
                        html={replyRich}
                        onChange={setReplyRich}
                        placeholder={replyBar === 'forward' ? 'Add a note…' : `Reply to ${named[0] || 'sender'}…`}
                        uploadImage={uploadInlineImage}
                        fontFaceCss={fontCss}
                        baseFont={defaultFont}
                        writing={writingSettings}
                        onWritingChange={saveWriting}
                        templates={templates}
                        onSaveTemplate={saveTemplate}
                        onDeleteTemplate={deleteTemplate}
                        templateContext={{
                          firstName: firstNameFromAddress(phoneDraft.to[0]),
                          email: phoneDraft.to[0],
                          senderName: settings.senderName || account?.name || undefined,
                        }}
                        companyWords={companyWords}
                        onCompanyWords={isAdmin ? saveCompanyWords : undefined}
                        isAdmin={isAdmin}
                        onSubmit={() => void sendQuickReply(inbound)}
                        requestHeaders={apiHeaders}
                        onEditor={keepPhoneEditor}
                      />
                    </div>
                    <button
                      type="button"
                      className={styles.phoneReplyIcon}
                      title="Recipients, Cc and Bcc"
                      aria-label="Recipients, Cc and Bcc"
                      onClick={() => openPhoneRecips(inbound)}
                    >
                      {ICONS.users}
                    </button>
                    <button
                      type="button"
                      className={styles.quickReplySend}
                      title="Send reply"
                      aria-label="Send reply"
                      disabled={!phoneCanSend}
                      onClick={() => void sendQuickReply(inbound)}
                    >
                      {ICONS.send}
                    </button>
                  </div>
                  {phoneRecipsOpen && (
                    <div className={styles.phoneSheetScrim} onClick={() => setPhoneRecipsOpen(false)}>
                      <div className={styles.phoneSheet} role="dialog" aria-label="Recipients" onClick={event => event.stopPropagation()}>
                        <div className={styles.phoneSheetHead}>
                          <strong>{replyBar === 'forward' ? 'Forward to' : 'Who gets this reply'}</strong>
                          <button type="button" className={styles.phoneSheetDone} onClick={() => setPhoneRecipsOpen(false)}>Done</button>
                        </div>
                        {replyFromRow(inbound)}
                        <div className={styles.replyRecipRow}>
                          <span className={styles.replyRecipLabel}>To</span>
                          <ChipField chips={replyToList} onChange={next => { setReplyRecipsEdited(true); setReplyToList(next) }} placeholder="someone@example.com" suggest={suggestContacts} blocked={withoutChosen(blockedMap, replySendAnyway)} />
                        </div>
                        <div className={styles.replyRecipRow}>
                          <span className={styles.replyRecipLabel}>Cc</span>
                          <ChipField chips={replyCc} onChange={next => { setReplyRecipsEdited(true); setReplyCc(next) }} placeholder="cc@example.com" suggest={suggestContacts} blocked={withoutChosen(blockedMap, replySendAnyway)} />
                        </div>
                        <div className={styles.replyRecipRow}>
                          <span className={styles.replyRecipLabel}>Bcc</span>
                          <ChipField chips={replyBcc} onChange={next => { setReplyRecipsEdited(true); setReplyBcc(next) }} placeholder="bcc@example.com" suggest={suggestContacts} blocked={withoutChosen(blockedMap, replySendAnyway)} />
                        </div>
                        <BlockedNote recipients={[...replyToList, ...replyCc, ...replyBcc]} blocked={blockedMap} sendAnyway={replySendAnyway} isAdmin={isAdmin} onRemove={dropRecipient} onToggleSendAnyway={toggleReplySendAnyway} />
                      </div>
                    </div>
                  )}
                </div>
              )
            }
            return null
          })()}
        </>
      )
    }
    if (selectedSent) {
      const isScheduled = Boolean(selectedSent.delayed) || scheduledEmails.some(entry => entry.id === selectedSent.id)
      const conversation = selectedSentConversation.some(item => item.id === selectedSent.id)
        ? selectedSentConversation
        : [{ kind: 'sent' as const, id: selectedSent.id, date: selectedSent.createdAt, sent: selectedSent }]
      const sentIsThread = conversation.length > 1
      const sentPending = pendingSendsIn(conversation)
      const sentLabels = selectedSent.labels ?? []
      const sentWakesAt = selectedSent.snoozedUntil ? Date.parse(selectedSent.snoozedUntil) : 0
      const sentSnoozed = sentWakesAt > Date.now()
      const leaveSent = () => {
        setSelectedId(null)
        setReaderOpenMobile(false)
      }
      return (
        <>
          <div className={styles.readerHead}>
            <div className={styles.readerTitleRow}>
              <h2 className={styles.readerSubject}>
                {selectedSent.subject}
                {sentIsThread && <span className={styles.threadCount}>{conversation.length}</span>}
              </h2>
              {!isScheduled && (
                <button
                  className={`${styles.iconBtn} ${selectedSent.starred ? styles.iconBtnStarOn : ''}`}
                  title={selectedSent.starred ? 'Unstar' : 'Star'}
                  onClick={() => setSentFlag([selectedSent.id], { starred: !selectedSent.starred })}
                >
                  {ICONS.star}
                </button>
              )}
            </div>
            {sentLabels.length > 0 && (
              <div className={styles.readerLabels}>
                {sentLabels.map(labelId => {
                  const label = LABEL_BY_ID.get(labelId)
                  if (!label) return null
                  return (
                    <span
                      key={labelId}
                      className={styles.labelPill}
                      style={{ color: label.color, borderColor: label.color } as React.CSSProperties}
                    >
                      {label.name}
                      <button
                        type="button"
                        aria-label={`Remove ${label.name}`}
                        onClick={() => setSentFlag([selectedSent.id], { labels: sentLabels.filter(entry => entry !== labelId) })}
                      >
                        ×
                      </button>
                    </span>
                  )
                })}
              </div>
            )}
            <div className={styles.readerMeta}>
              <div className={styles.avatar}>N</div>
              <div className={styles.readerMetaText}>
                <Ticker className={`${styles.readerFrom} ${styles.tickerBlock}`} enabled={tickerOn('readerFrom')}><PeopleNames people={[selectedDetail?.from ?? selectedSent.from]} names={knownNames} preferNames={showNames} /></Ticker>
                <span className={`${styles.threadMsgRecips} ${styles.recipsToggle}`} onClick={() => setShowFullHeaders(open => !open)}>
                  <Ticker className={styles.threadMsgRecipsText} enabled={tickerOn('readerTo')}>
                    {recipientsLine({ to: selectedSent.to, cc: selectedDetail?.cc ?? [], bcc: selectedDetail?.bcc ?? [] }, '')}
                  </Ticker>
                  <button
                    className={styles.threadMsgDetails}
                    aria-expanded={showFullHeaders}
                    onClick={event => {
                      event.stopPropagation()
                      setShowFullHeaders(open => !open)
                    }}
                  >
                    {showFullHeaders ? 'Hide details' : 'Details'}
                  </button>
                </span>
                {selectedSent.origin && (
                  <span className={styles.readerTo}>
                    sent from {[selectedSent.origin.device, selectedSent.origin.location, selectedSent.origin.ip].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
              <div className={styles.readerDate}>
                {isScheduled && selectedSent.scheduledAt
                  ? `sends ${new Date(selectedSent.scheduledAt).toLocaleString()}`
                  : readerDate(selectedSent.createdAt, now)}
              </div>
            </div>
            {showFullHeaders && (
              <dl className={styles.fullHeaders}>
                <div><dt>From</dt><dd>{selectedDetail?.from ?? selectedSent.from}</dd></div>
                <div><dt>To</dt><dd>{selectedSent.to.join(', ') || '—'}</dd></div>
                {(selectedDetail?.cc ?? []).length > 0 && <div><dt>Cc</dt><dd>{selectedDetail!.cc.join(', ')}</dd></div>}
                {(selectedDetail?.bcc ?? []).length > 0 && <div><dt>Bcc</dt><dd>{selectedDetail!.bcc.join(', ')}</dd></div>}
                {selectedDetail?.replyTo && <div><dt>Reply-To</dt><dd>{selectedDetail.replyTo}</dd></div>}
                <div><dt>Date</dt><dd>{new Date(selectedSent.createdAt).toUTCString()}</dd></div>
                <div><dt>Message ID</dt><dd>{selectedSent.id}</dd></div>
              </dl>
            )}
          </div>
          <div className={styles.actions}>
            {isScheduled && scheduledForSelected ? (
              <>
                <span className={styles.countdownChip}>sends in {formatCountdown(scheduledForSelected - now)}</span>
                <button
                  className={styles.actionBtn}
                  onClick={() => rescheduleScheduled(selectedSent.id, new Date(Date.now() + 5000).toISOString())}
                >
                  Send now
                </button>
                <input
                  type="datetime-local"
                  className={styles.datetime}
                  onChange={event => {
                    if (event.target.value) rescheduleScheduled(selectedSent.id, new Date(event.target.value).toISOString())
                  }}
                  aria-label="Reschedule"
                />
                <button className={`${styles.actionBtn} ${styles.actionDanger}`} onClick={() => cancelScheduled(selectedSent.id)}>
                  Cancel send
                </button>
              </>
            ) : (
              <>
                <button className={styles.actionBtn} onClick={() => replyToSent(selectedSent, selectedDetail, settings.replyAllDefault)}>
                  {ICONS.reply} Reply
                </button>
                {!settings.replyAllDefault && (
                  <button className={styles.actionBtn} onClick={() => replyToSent(selectedSent, selectedDetail, true)}>
                    {ICONS.replyAll} Reply all
                  </button>
                )}
                <button className={styles.actionBtn} onClick={() => forwardSentMessage(selectedSent)}>
                  {ICONS.forward} Forward
                </button>
                {sentIsThread && (
                  <button className={styles.actionBtn} onClick={() => void forwardWholeThread(conversation)}>
                    {ICONS.forwardAll} Forward all
                  </button>
                )}
                <span className={styles.actionSpacer} />
                <span className={styles.labelWrap} ref={labelWrapRef}>
                  <button
                    className={`${styles.iconBtn} ${labelMenuOpen ? styles.iconBtnOn : ''}`}
                    title="Label"
                    onClick={() => setLabelMenuOpen(open => !open)}
                  >
                    {ICONS.tag}
                  </button>
                  {labelMenuOpen && (
                    <div className={styles.labelMenu}>
                      {LABELS.map(label => {
                        const applied = sentLabels.includes(label.id)
                        return (
                          <button
                            key={label.id}
                            type="button"
                            className={`${styles.labelOption} ${applied ? styles.labelOptionOn : ''}`}
                            onClick={() =>
                              setSentFlag([selectedSent.id], {
                                labels: applied ? sentLabels.filter(entry => entry !== label.id) : [...sentLabels, label.id],
                              })
                            }
                          >
                            <span className={styles.labelDot} style={{ background: label.color } as React.CSSProperties} />
                            {label.name}
                            {applied && <span className={styles.labelCheck}>✓</span>}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </span>
                {!selectedSent.trashed && (
                  <button
                    className={styles.iconBtn}
                    title={selectedSent.archived ? 'Move to Sent' : 'Archive'}
                    onClick={() => {
                      setSentFlag(sentGroupIds(selectedSent.id), { archived: !selectedSent.archived })
                      if (!selectedSent.archived) leaveSent()
                    }}
                  >
                    {selectedSent.archived ? ICONS.restore : ICONS.archive}
                  </button>
                )}
                <span className={styles.snoozeWrap} ref={snoozeWrapRef}>
                  <button
                    className={`${styles.iconBtn} ${snoozeMenuOpen ? styles.iconBtnOn : ''}`}
                    title={
                      sentSnoozed
                        ? `Snoozed until ${new Date(sentWakesAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })} — wake it now`
                        : 'Snooze'
                    }
                    aria-haspopup="menu"
                    aria-expanded={snoozeMenuOpen}
                    onClick={() => {
                      if (sentSnoozed) setSentFlag(sentGroupIds(selectedSent.id), { snoozedUntil: null })
                      else setSnoozeMenuOpen(open => !open)
                    }}
                  >
                    {ICONS.snooze}
                  </button>
                  {snoozeMenuOpen && (
                    <div className={styles.snoozeMenu} role="menu">
                      {snoozeChoices.map(choice => (
                        <button
                          key={choice.key}
                          role="menuitem"
                          className={styles.snoozeItem}
                          onClick={() => {
                            setSnoozeMenuOpen(false)
                            setSentFlag(sentGroupIds(selectedSent.id), { snoozedUntil: choice.at.toISOString() })
                            leaveSent()
                          }}
                        >
                          <span>{choice.label}</span>
                          <span className={styles.snoozeWhen}>
                            {choice.at.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </span>
                <button
                  className={styles.iconBtn}
                  title={selectedSent.unread ? 'Mark read' : 'Mark unread'}
                  onClick={() => {
                    setSentFlag(sentGroupIds(selectedSent.id), { unread: !selectedSent.unread })
                    if (!selectedSent.unread) leaveSent()
                  }}
                >
                  {ICONS.unread}
                </button>
                {selectedSent.trashed ? (
                  <button
                    className={styles.iconBtn}
                    title="Restore"
                    onClick={() => setSentFlag(sentGroupIds(selectedSent.id), { trashed: false })}
                  >
                    {ICONS.restore}
                  </button>
                ) : (
                  <button
                    className={styles.iconBtn}
                    title="Delete"
                    onClick={() => {
                      setSentFlag(sentGroupIds(selectedSent.id), { trashed: true })
                      leaveSent()
                    }}
                  >
                    {ICONS.trash}
                  </button>
                )}
                <ActionMenu
                  label="More actions for this conversation"
                  buttonClassName={styles.iconBtn}
                  actions={[
                    {
                      key: 'print',
                      label: 'Print',
                      icon: ICONS.print,
                      onSelect: () =>
                        printMessage(selectedSent.subject, selectedDetail?.from ?? selectedSent.from, selectedSent.createdAt, selectedDetail?.html ?? null, selectedDetail?.text ?? null, { to: selectedSent.to, cc: selectedDetail?.cc ?? selectedSent.cc }),
                    },
                    {
                      key: 'eml',
                      label: 'Download .eml',
                      icon: ICONS.download,
                      onSelect: () =>
                        downloadEml({ subject: selectedSent.subject, from: selectedDetail?.from ?? selectedSent.from, to: selectedSent.to, createdAt: selectedSent.createdAt, html: selectedDetail?.html ?? null, text: selectedDetail?.text ?? null }),
                    },
                  ]}
                />
              </>
            )}
          </div>
          {!sentIsThread && (selectedDetail?.attachments?.length ?? 0) > 0 && (
            <div className={styles.readerAttach}>
              {/* The same tiles the inbox uses. These were bare download links, so a PDF
                  in the Sent folder saved itself instead of opening, which is not what a
                  file sitting on a message looks like it will do. */}
              {renderAttachmentTiles(selectedDetail!.attachments)}
            </div>
          )}
          {(() => {
            const everyoneSent = [...(selectedDetail?.to ?? selectedSent.to), ...(selectedDetail?.cc ?? selectedSent.cc ?? []), ...(selectedDetail?.bcc ?? selectedSent.bcc ?? [])]
            const recipientsOf = [...new Map(everyoneSent.map(raw => [parseAddress(raw).toLowerCase(), raw])).values()]
            const nameOf = (raw: string) => personLabel(raw, knownNames, showNames)
            const openRow = openSummary(selectedSent, recipientsOf, nameOf, iso => new Date(iso).toLocaleString())
            const opened: MailEvent[] = openRow?.firstAt ? [{ emailId: selectedSent.id, type: 'email.opened', at: openRow.firstAt }] : []
            const recent = eventsByEmail[selectedSent.id] ?? []
            const history = sentHistory[selectedSent.id] ?? []
            const seen = new Set(history.map(event => `${event.type}|${event.at}|${event.meta?.to ?? ''}`))
            const ordered = [...history, ...recent.filter(event => !seen.has(`${event.type}|${event.at}|${event.meta?.to ?? ''}`)), ...opened].sort(
              (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
            )
            // One event arrives per recipient, so a message to nine people that reached
            // eight of them carries eight "delivered" and one "bounced". Collapsed to a
            // bare type each, that read as though the whole message had bounced. Group
            // them instead: keep the count, and name the addresses that actually failed.
            const groups = new Map<string, { type: string; at: string; count: number; who: string[]; meta?: Record<string, string> }>()
            for (const event of ordered) {
              const recipient = event.meta?.to
              const group = groups.get(event.type)
              if (!group) {
                groups.set(event.type, { type: event.type, at: event.at, count: 1, who: recipient ? [recipient] : [], meta: event.meta })
                continue
              }
              group.count += 1
              if (recipient && !group.who.includes(recipient)) group.who.push(recipient)
              // Keep the first reason given; they are the same message per bounce type.
              if (!group.meta?.bounceMessage && event.meta?.bounceMessage) group.meta = event.meta
            }
            const timeline = [...groups.values()]
              // sent/delivered often share a timestamp, so order by the email
              // lifecycle rather than time, which can flip them.
              .sort((a, b) => statusRank(a.type) - statusRank(b.type))
            const audience = groups.get('email.sent')?.who.length ?? 0
            if (!timeline.length && !openRow) return null
            const renderOpenRow = () =>
              openRow && (
                <div className={styles.eventRow}>
                  <div className={styles.eventHead}>
                    <span className={`${styles.eventOpenIcon} ${openRow.opened ? styles.eventOpenIconOn : ''}`} aria-hidden>
                      {ICONS.eye}
                    </span>
                    <span
                      className={`${styles.eventOpenTitle} ${openRow.opened ? '' : styles.eventOpenWaiting}`}
                      title={recipientsOf.length === 1 && showNames ? parseAddress(recipientsOf[0]) : undefined}
                    >
                      {openRow.title}
                    </span>
                    {openRow.firstAt && <span className={styles.eventTime}>{new Date(openRow.firstAt).toLocaleString()}</span>}
                  </div>
                  {openRow.detail && (
                    <span className={styles.eventMeta} title={openRow.note ?? undefined}>
                      {openRow.detail}
                    </span>
                  )}
                </div>
              )
            return (
              <div className={styles.activity}>
                {timeline.map((event, index) => (
                  <Fragment key={event.type}>
                    {index > 0 && (
                      <span className={styles.eventArrow} aria-hidden>
                        ↓
                      </span>
                    )}
                    {event.type === 'email.opened' && openRow ? renderOpenRow() : (
                    <div className={styles.eventRow}>
                      <div className={styles.eventHead}>
                        <span
                          className={`${styles.eventDot} ${
                            event.type.includes('bounce') || event.type.includes('fail') || event.type.includes('complain')
                              ? styles.eventDotBad
                              : event.type.includes('open') || event.type.includes('click') || event.type.includes('deliver')
                                ? styles.eventDotGood
                                : ''
                          }`}
                        />
                        <span className={styles.eventType}>
                          {event.type.replace('email.', '')}
                          {event.meta?.count ? ` ×${event.meta.count}` : ''}
                          {audience > 1 && event.count < audience && !/bounce|fail|complain/.test(event.type)
                            ? ` — ${event.count} of ${audience}`
                            : ''}
                        </span>
                        <span className={styles.eventTime}>{new Date(event.at).toLocaleString()}</span>
                      </div>
                      {/* Which addresses failed, not just that something did. */}
                      {/bounce|fail|complain/.test(event.type) && event.who.length > 0 && (
                        <span className={styles.eventMeta} title={showNames ? event.who.join(', ') : undefined}>
                          {event.who.map(nameOf).join(', ')}
                        </span>
                      )}
                      {event.meta?.link && (
                        <span className={styles.eventMeta} title={event.meta.link}>
                          {event.meta.link}
                        </span>
                      )}
                      {event.meta?.bounceMessage && <span className={styles.eventMeta}>{event.meta.bounceMessage}</span>}
                    </div>
                    )}
                  </Fragment>
                ))}
                {openRow && !openRow.opened && (
                  <>
                    {timeline.length > 0 && (
                      <span className={styles.eventArrow} aria-hidden>
                        ↓
                      </span>
                    )}
                    {renderOpenRow()}
                  </>
                )}
              </div>
            )
          })()}
          {sentEarlier &&
            renderEarlierOffer({ key: `sent:${sentEarlier.from}`, subject: sentEarlier.subject, latestAt: sentEarlier.latestAt, join: () => void joinEarlierSent(sentEarlier) })}
          {sentIsThread || sentPending.length > 0 ? (
            <div className={readerLayout === 'bubbles' ? styles.bubbles : styles.thread}>
              {sentIsThread && readerLayout === 'list' && renderCollapseAll(conversation)}
              {!(readerLayout === 'bubbles' || threadOrder === 'oldest') && sentPending.map(renderPendingSend)}
              {(readerLayout === 'bubbles' || threadOrder === 'oldest' ? conversation : [...conversation].reverse()).map(item =>
                renderThreadMessage(item, messageOpen(item.id), readerLayout, conversation),
              )}
              {(readerLayout === 'bubbles' || threadOrder === 'oldest') && sentPending.map(renderPendingSend)}
            </div>
          ) : (
          <div className={styles.readerBody}>
            {!selectedDetail ? (
              selectedSent && sentDetailFailed.has(selectedSent.id) ? (
                <div className={styles.threadPending}>This message could not be loaded.</div>
              ) : (
                <BodySkeleton />
              )
            ) : selectedDetail.html ? (
              <LoadingFrame key={selectedSent?.id} fill className={styles.readerFrame} {...mailFrame(resolveInlineImages(selectedDetail.html, selectedDetail.inlineImages, window.location.origin), { allowRemote: true, spacing: readerSpacing, theme: resolvedTheme })} title="Email content" />
            ) : selectedDetail.text ? (
              <pre className={styles.readerText}>{selectedDetail.text}</pre>
            ) : (
              renderBodylessAttachment(selectedDetail.attachments ?? []) ?? <pre className={styles.readerText}>(no content)</pre>
            )}
          </div>
          )}
        </>
      )
    }
    const shortcutsOn = Boolean(settings.keyboardShortcuts)
    const openMailSettings = () => {
      setSettingsTab('mail')
      setSettingsOpen(true)
    }
    const tips: Tip[] = [
      shortcutsOn
        ? { id: 'keys', topic: 'Keyboard shortcuts', body: <>Press <kbd>?</kbd> to see every shortcut. <kbd>e</kbd> archives, <kbd>g</kbd> then <kbd>i</kbd> goes to the Inbox.</>, action: { label: 'Show shortcuts', run: () => setShortcutsOpen(true) } }
        : { id: 'keys', topic: 'Keyboard shortcuts', body: <>Gmail&rsquo;s keyboard shortcuts work here too. Turn them on in Settings, then press <kbd>?</kbd> to see them all.</>, action: { label: 'Turn them on', run: openMailSettings } },
      { id: 'resize', topic: 'Resize the list', body: <>Drag the grip on the list&rsquo;s right edge. With nothing open it can take up to 70% of the screen; double-click the grip to reset it.</> },
      { id: 'undo', topic: 'Undo', body: <>Archived or deleted the wrong thing? Press <kbd>{modKey} Z</kbd>, or Undo on the note that appears at the bottom.</> },
      { id: 'select', topic: 'Select everything', body: <>Press <kbd>{modKey} A</kbd> to select every conversation in this folder, then archive, delete or mark them in one go.</> },
      { id: 'search', topic: 'Search', body: <>Narrow a search with <kbd>is:unread</kbd>, <kbd>has:attachment</kbd>, <kbd>from:</kbd> and <kbd>to:</kbd>.</> },
      { id: 'compose', topic: 'Drafts', body: <>Minimise a message to keep writing later. Drafts save as you type, and each one waits at the bottom of the screen.</> },
      { id: 'composeSize', topic: 'Compose size', body: <>Drag the compose panel&rsquo;s left or top edge, or its top-left corner, to resize it. Double-click a grip to reset.</> },
      { id: 'send', topic: 'Undo send', body: <>Every message waits a few seconds before it goes, so you can still take it back. Pick the wait under Send.</> },
      { id: 'snooze', topic: 'Snooze', body: <>Snooze a conversation and it leaves the Inbox, then comes back at the time you pick.</> },
      { id: 'show', topic: 'Show only', body: <>The filter menu in every folder can show only unread mail or mail with files.</> },
    ]
    const mailboxLogo = settings.signatureLogo || companyLogo || CLIENT_BRAND.markUrl
    return (
      <div className={styles.readerEmpty}>
        <div className={styles.emptyIntro}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.emptyLogo} src={mailboxLogo} alt="" />
          <p className={styles.emptyTitle}>Nothing open</p>
          <p className={styles.emptySub}>
            Pick a conversation from the list to read it here, or{' '}
            <button type="button" className={styles.emptyLink} onClick={pressCompose}>
              write a new message
            </button>
            .
          </p>
        </div>
        <TipCarousel tips={tips} />
      </div>
    )
  })()

  const removeQuote = async () => {
    const forwarding = compose.intent?.kind === 'forward'
    const agreed = await confirm({
      title: forwarding ? 'Remove the forwarded message?' : 'Remove the quoted message?',
      body: forwarding ? (
        <>The message you are forwarding will not be sent. Recipients get only what you write here and any attached files. You cannot bring it back into this draft.</>
      ) : (
        <>The earlier messages will not be quoted under your reply. Recipients see only what you write, and the reply still joins the conversation. You cannot bring them back into this draft.</>
      ),
      confirmLabel: 'Remove',
      danger: true,
    })
    if (agreed) setCompose(data => ({ ...data, quoteHtml: '', quoteImages: {} }))
  }

  const composeInRow = !isPhone && (composeMinimised || (!composeExpanded && !composeFull))
  const composePanel = composeOpen ? (
    <div
      key="active-compose"
      ref={composeRef}
      className={`${styles.compose} ${composeSize ? styles.composeSized : ''} ${composeInRow ? styles.composeInRow : ''} ${composeExpanded && !composeMinimised ? styles.composeExpanded : ''} ${composeFull && !composeMinimised ? styles.composeFull : ''} ${composeMinimised ? styles.composeMin : ''}`}
      role="region"
      aria-label="Compose email"
      data-composing
    >
      {!composeMinimised && !composeExpanded && !composeFull && (
        <>
          <div className={`${styles.composeGrip} ${styles.composeGripLeft}`} aria-hidden title="Drag to resize · double-click to reset" onPointerDown={event => startComposeResize(event, { left: true, top: false })} onDoubleClick={resetComposeSize} />
          <div className={`${styles.composeGrip} ${styles.composeGripTop}`} aria-hidden title="Drag to resize · double-click to reset" onPointerDown={event => startComposeResize(event, { left: false, top: true })} onDoubleClick={resetComposeSize} />
          <div className={`${styles.composeGrip} ${styles.composeGripCorner}`} aria-hidden title="Drag to resize · double-click to reset" onPointerDown={event => startComposeResize(event, { left: true, top: true })} onDoubleClick={resetComposeSize} />
        </>
      )}
      <div
        className={styles.composeHead}
        onClick={composeMinimised ? () => setComposeMinimised(false) : undefined}
      >
        <h2 className={styles.composeTitle}>
          <Ticker className={styles.tickerBlock} enabled={tickerOn('composeTitle')}>
            {composeMinimised ? compose.subject.trim() || composeTitle(compose) : composeTitle(compose)}
          </Ticker>
        </h2>
        {!composeMinimised && (draftStatus === 'saving' || draftStatus === 'failed' || drafts.some(entry => entry.id === draftId)) && (
          <span
            className={`${styles.composeSaved} ${draftStatus === 'failed' ? styles.composeSavedFailed : ''}`}
            role="status"
            title={draftStatus === 'failed' ? 'This draft could not be saved. It tries again with your next change.' : 'Saved to Drafts as you type · Esc closes'}
          >
            {draftStatus === 'saving' ? <span className={styles.composeSavingDot} aria-hidden /> : draftStatus === 'failed' ? ICONS.warn : ICONS.check}
            {draftStatus === 'saving' ? 'Saving…' : draftStatus === 'failed' ? 'Not saved' : 'Saved'}
          </span>
        )}
        <div className={styles.composeHeadActions} onClick={event => event.stopPropagation()}>
          <button
            className={styles.composeIconBtn}
            onClick={() => setComposeMinimised(minimised => !minimised)}
            type="button"
            aria-label={composeMinimised ? 'Open' : 'Minimise'}
            title={composeMinimised ? 'Open' : 'Minimise'}
          >
            {composeMinimised ? ICONS.expand : ICONS.minimise}
          </button>
          {!composeMinimised && (
            <button
              className={`${styles.composeIconBtn} ${styles.composeExpandBtn}`}
              onClick={() => setComposeExpanded(open => !open)}
              type="button"
              aria-pressed={composeExpanded}
              aria-label={composeExpanded ? 'Shrink back to a panel' : 'Open full width'}
              title={composeExpanded ? 'Shrink back to a panel' : 'Open full width'}
            >
              {composeExpanded ? ICONS.shrink : ICONS.expand}
            </button>
          )}
          <button className={`${styles.composeIconBtn} ${styles.composeIconDanger}`} onClick={discardCompose} type="button" aria-label="Discard" title="Discard">
            {ICONS.trash}
          </button>
          <button className={styles.composeIconBtn} onClick={closeCompose} type="button" aria-label="Close" title="Close (kept in Drafts)">
            {ICONS.close}
          </button>
        </div>
      </div>
      {composeMinimised && (
        <button type="button" className={`${styles.parkedBody} ${styles.composeMinPreview}`} onClick={() => setComposeMinimised(false)} aria-label="Continue writing">
          <span className={styles.parkedLine}><strong>To</strong> {compose.to.map(parseAddress).join(', ') || '—'}</span>
          {compose.subject.trim() && (
            <span className={styles.parkedLine}><strong>Subject</strong> {compose.subject.trim()}</span>
          )}
          <span className={styles.parkedText}>{htmlToPlainText(compose.bodyHtml) || compose.markdown || ' '}</span>
        </button>
      )}
      <div
        className={`${styles.composeBody} ${dragState !== 'idle' ? styles.composeBodyArmed : ''} ${dragState === 'over' ? styles.composeBodyOver : ''}`}
        onDragEnter={event => {
          if (Array.from(event.dataTransfer.types).includes('Files')) setDragState('over')
        }}
        onDragOver={event => {
          if (!Array.from(event.dataTransfer.types).includes('Files')) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setDragState('over')
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragState(dragDepth.current > 0 ? 'armed' : 'idle')
          }
        }}
        onDrop={event => {
          if (!Array.from(event.dataTransfer.types).includes('Files')) return
          event.preventDefault()
          event.stopPropagation()
          dragDepth.current = 0
          setDragState('idle')
          onPickFiles(event.dataTransfer.files)
        }}
      >
        {dragState !== 'idle' && (
          <div className={`${styles.dropVeil} ${dragState === 'over' ? styles.dropVeilOver : ''}`}>
            <div className={styles.dropVeilInner}>
              {ICONS.attach}
              <strong>{dragState === 'over' ? 'Release to attach' : 'Drop files to attach'}</strong>
              <span>Up to 100MB each</span>
            </div>
          </div>
        )}
        <div className={styles.fieldRow}>
          <span className={styles.fieldLabel}>From</span>
          <input
            value={compose.fromName}
            onChange={event => setCompose(data => ({ ...data, fromName: event.target.value }))}
            placeholder="Sender name"
          />
          {choosesSender ? (
            <MailSelect
              value={senderFor(draftMailbox)}
              options={sendFromOptions}
              ariaLabel="Send from mailbox"
              buttonClassName={styles.sendFromBtn}
              onChange={value => setDraftMailbox(value)}
            />
          ) : (
            <span className={styles.composeHint}>via {sendingAddress}</span>
          )}
        </div>
        <div className={styles.fieldRow}>
          <span className={styles.fieldLabel}>To</span>
          <ChipField chips={compose.to} onChange={next => setCompose(data => ({ ...data, to: next }))} placeholder="someone@example.com" suggest={suggestContacts} blocked={withoutChosen(blockedMap, compose.sendAnyway)} />
          <button
            className={`${styles.ccToggle} ${showCcBcc ? styles.ccToggleOn : ''}`}
            onClick={() => {
              setCcAuto(false)
              setShowCcBcc(open => !open)
            }}
            aria-expanded={showCcBcc}
            type="button"
          >
            Cc/Bcc
            {!showCcBcc && compose.cc.length + compose.bcc.length > 0 && (
              <span className={styles.ccToggleCount}>{compose.cc.length + compose.bcc.length}</span>
            )}
          </button>
        </div>
        <div ref={ccRowsRef} className={`${styles.ccRows} ${showCcBcc ? styles.ccRowsOpen : ''}`} inert={!showCcBcc}>
          <div className={styles.ccRowsInner}>
            <div className={styles.fieldRow}>
              <span className={styles.fieldLabel}>Cc</span>
              <ChipField chips={compose.cc} onChange={next => setCompose(data => ({ ...data, cc: next }))} placeholder="cc@example.com" suggest={suggestContacts} blocked={withoutChosen(blockedMap, compose.sendAnyway)} />
            </div>
            <div className={styles.fieldRow}>
              <span className={styles.fieldLabel}>Bcc</span>
              <ChipField chips={compose.bcc} onChange={next => setCompose(data => ({ ...data, bcc: next }))} placeholder="bcc@example.com" suggest={suggestContacts} blocked={withoutChosen(blockedMap, compose.sendAnyway)} />
            </div>
            <div className={styles.fieldRow}>
              <span className={styles.fieldLabel}>Reply</span>
              <input
                value={compose.replyTo}
                onChange={event => setCompose(data => ({ ...data, replyTo: event.target.value }))}
                placeholder="reply-to@example.com (optional)"
              />
            </div>
          </div>
        </div>
        <BlockedNote
          recipients={[...compose.to, ...compose.cc, ...compose.bcc]}
          blocked={blockedMap}
          sendAnyway={compose.sendAnyway}
          isAdmin={isAdmin}
          onToggleSendAnyway={address => {
            setComposeError('')
            setCompose(data => ({ ...data, sendAnyway: toggleAddress(data.sendAnyway, address) }))
          }}
          onRemove={address => {
            const keep = (chip: string) => parseAddress(chip).toLowerCase() !== address
            setCompose(data => ({ ...data, to: data.to.filter(keep), cc: data.cc.filter(keep), bcc: data.bcc.filter(keep) }))
          }}
        />
        <div className={styles.fieldRow}>
          <span className={styles.fieldLabel}>Subj</span>
          <input
            value={compose.subject}
            onChange={event => setCompose(data => ({ ...data, subject: event.target.value }))}
            placeholder="Subject"
          />
        </div>


        {compose.campaign.kind && (
          <div className={styles.campaign}>
            <div className={styles.campaignHead}>
              <span className={styles.campaignTag}>
                {compose.campaign.kind === 'academy' ? 'Academy follow-up' : 'Contact follow-up'}
              </span>
              <button
                type="button"
                className={styles.campaignClear}
                onClick={() => setCompose(data => ({ ...data, campaign: EMPTY_CAMPAIGN, htmlDirty: false, htmlSource: '' }))}
              >
                Clear template
              </button>
            </div>
            <div className={styles.campaignGrid}>
              <label className={styles.campaignField}>
                <span>First name</span>
                <input
                  value={compose.campaign.firstName}
                  placeholder="Recipient's first name"
                  onChange={event =>
                    setCompose(data => ({ ...data, campaign: { ...data.campaign, firstName: event.target.value } }))
                  }
                />
              </label>
              {compose.campaign.kind === 'academy' ? (
                <>
                  <label className={styles.campaignField}>
                    <span>Cohort date</span>
                    <input
                      value={compose.campaign.cohortDate}
                      placeholder="e.g. 1 June"
                      onChange={event =>
                        setCompose(data => ({ ...data, campaign: { ...data.campaign, cohortDate: event.target.value } }))
                      }
                    />
                  </label>
                  <div className={styles.campaignFieldWide}>
                    <span className={styles.campaignLabel}>Courses (up to {MAX_COURSES})</span>
                    <div className={styles.campaignChips}>
                      {ACADEMY_COURSES.map(course => {
                        const active = compose.campaign.courses.includes(course)
                        return (
                          <button
                            key={course}
                            type="button"
                            className={`${styles.campaignChip} ${active ? styles.campaignChipOn : ''}`}
                            onClick={() =>
                              setCompose(data => {
                                const has = data.campaign.courses.includes(course)
                                let next = data.campaign.courses
                                if (has) next = next.filter(entry => entry !== course)
                                else if (next.length < MAX_COURSES) next = [...next, course]
                                else return data
                                return { ...data, campaign: { ...data.campaign, courses: next } }
                              })
                            }
                          >
                            {course}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.campaignField}>
                    <span className={styles.campaignLabel}>Project type</span>
                    <MailSelect
                      value={compose.campaign.projectType}
                      options={PROJECT_TYPES.map(type => ({ value: type, label: type }))}
                      onChange={type =>
                        setCompose(data => ({ ...data, campaign: { ...data.campaign, projectType: type } }))
                      }
                      ariaLabel="Project type"
                      buttonClassName={styles.campaignSelectBtn}
                    />
                  </div>
                  <label className={styles.campaignToggle}>
                    <input
                      type="checkbox"
                      checked={compose.campaign.includeAcademy}
                      onChange={event =>
                        setCompose(data => ({ ...data, campaign: { ...data.campaign, includeAcademy: event.target.checked } }))
                      }
                    />
                    <span>Include the Academy section</span>
                  </label>
                </>
              )}
            </div>
            <button type="button" className={styles.campaignBuild} onClick={buildCampaign}>
              Build email →
            </button>
          </div>
        )}

        {!compose.campaign.kind && (
          <RichEditor
            html={compose.bodyHtml}
            onChange={html => {
              setCompose(data => ({ ...data, bodyHtml: html, htmlDirty: false }))
              if (showCcBcc) {
                setCcAuto(false)
                setShowCcBcc(false)
              }
            }}
            placeholder="Type your message here"
            uploadImage={uploadInlineImage}
            fonts={(settings.fonts ?? []).map(font => font.name)}
            fontFaceCss={fontCss}
            baseFont={defaultFont}
            writing={writingSettings}
            onWritingChange={saveWriting}
            templates={templates}
            onSaveTemplate={saveTemplate}
            onDeleteTemplate={deleteTemplate}
            templateContext={{
              firstName: firstNameFromAddress(compose.to[0]),
              email: compose.to[0],
              senderName: compose.fromName || settings.senderName || account?.name || undefined,
            }}
            companyWords={companyWords}
            onCompanyWords={isAdmin ? saveCompanyWords : undefined}
            isAdmin={isAdmin}
            onSubmit={() => void sendEmail()}
            requestHeaders={apiHeaders}
            onSetDefault={setDefaultFont}
          />
        )}
        {compose.quoteHtml && !compose.campaign.kind && (
          <details
            className={styles.composeQuote}
            onToggle={event => {
              if (event.currentTarget.open) followInCompose(event.currentTarget, QUOTE_GROW_MS)
            }}
          >
            <summary className={styles.composeQuoteLabel}>
              <span className={styles.composeQuoteChevron} aria-hidden>{ICONS.chevron}</span>
              <span>{compose.intent?.kind === 'forward' ? 'Forwarded message' : 'Quoted message'}</span>
              <button
                type="button"
                className={styles.composeQuoteRemove}
                title="Remove from this email"
                onClick={event => {
                  event.preventDefault()
                  event.stopPropagation()
                  void removeQuote()
                }}
              >
                {ICONS.trash}
                Remove
              </button>
            </summary>
            <iframe className={styles.composeQuoteFrame} {...mailFrame(resolveInlineImages(compose.quoteHtml, compose.quoteImages, window.location.origin), { allowRemote: true, spacing: readerSpacing, theme: resolvedTheme })} sandbox={frameSandbox({ sameOrigin: true, opensHere: false })} title="Quoted message" />
          </details>
        )}
        {/* The signature is appended on send, so show it here rather than leaving the
            composer looking as though the message will go out without one. It reads
            from the same value the send path uses, so a mailbox that has written
            nothing still sees the house signature it will actually send. */}
        {compose.useSignature && !compose.campaign.kind && signatureBody.trim() && (
          <div className={`${styles.composeSignature} ${sigExpanded ? styles.composeSignatureOpen : ''}`}>
            <div className={styles.composeSignatureBar}>
              <button
                type="button"
                className={styles.composeSignatureLabel}
                onClick={toggleSignature}
                aria-expanded={sigExpanded}
              >
                {ownSignature ? 'Signature' : 'Signature · default'}
                <span className={styles.composeSignatureChevron} aria-hidden>{sigExpanded ? '▾' : '▸'}</span>
              </button>
              <button
                type="button"
                className={styles.composeSignatureEdit}
                onClick={() => { setSignatureTab(isAdmin && !ownSignature ? 'company' : 'personal'); setSettingsTab('signature'); setSettingsOpen(true) }}
              >
                Edit
              </button>
            </div>
            {signatureMarkSrc && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className={styles.composeSignatureLogo} src={signatureMarkSrc} alt="" />
            )}
            <div
              className={styles.composeSignatureBody}
              onClick={expandSignatureFromBody}
              dangerouslySetInnerHTML={{ __html: asRichHtml(signatureBody) }}
            />
            <button
              type="button"
              className={styles.composeSignatureMore}
              onClick={toggleSignature}
              aria-expanded={sigExpanded}
            >
              {sigExpanded ? 'Show less' : 'Show full signature'}
            </button>
          </div>
        )}
        {compose.campaign.kind && !compose.htmlDirty && (
          <div className={styles.campaignHint}>Fill the fields above, then Build email to preview and send.</div>
        )}

        {compose.htmlDirty && (
          <div className={styles.attachRow}>
            <button
              type="button"
              className={styles.toolBtn}
              onClick={() => setCompose(data => ({ ...data, htmlDirty: false, htmlSource: '' }))}
            >
              ← back to editor content
            </button>
          </div>
        )}

        {(attachments.length > 0 || attachmentsLoading) && (
          <div className={styles.attachTray}>
            <div className={styles.attachTrayHead}>
              {ICONS.attach}
              <span className={styles.attachTrayCount}>
                {attachmentsLoading && attachments.length === 0
                  ? 'Fetching attachments…'
                  : `${attachments.length} file${attachments.length > 1 ? 's' : ''} · ${formatBytes(attachments.reduce((sum, entry) => sum + entry.size, 0))}`}
              </span>
              <button
                type="button"
                className={styles.attachTrayClear}
                onClick={() => setAttachments([])}
              >
                Remove all
              </button>
            </div>
            <div className={styles.attachTrayList}>
              {attachments.map((attachment, index) => renderAttachChip(attachment, index, true))}
              {attachmentsLoading &&
                attachments.length === 0 &&
                Array.from({ length: 2 }).map((_, index) => (
                  <div key={`skeleton-${index}`} className={`${styles.attachChip} ${styles.attachChipSkeleton}`} aria-hidden>
                    <span className={styles.skelBar} />
                  </div>
                ))}
            </div>
            {attachments.some(entry => entry.shareId || entry.size > ATTACH_LIMIT_BYTES) && (
              <span className={styles.attachNote}>files over 20MB, or over 25MB together, and files sent as links go out as download links</span>
            )}
            {attachments.every(entry => !entry.shareId && entry.size <= ATTACH_LIMIT_BYTES) && (
              <span className={styles.attachNoteMuted}>attachments send immediately (no delay)</span>
            )}
          </div>
        )}
      </div>

      <div className={styles.composeFoot}>
        <button className={styles.sendBtn} onClick={sendEmail} disabled={sending} type="button">
          {sending ? 'Sending…' : compose.delayKey === '0' ? 'Send' : 'Send'}
        </button>
        {attachments.some(entry => !entry.shareId) ? (
          <span className={styles.sendNowNote} title="Resend can't schedule a send that carries attachments, so it goes out right away.">
            Sends now · attachments can’t be scheduled
          </span>
        ) : (
          <>
            <MailSelect
              value={compose.delayKey}
              options={DELAY_OPTIONS.map(option => ({ value: option.key, label: option.label }))}
              onChange={key => setCompose(data => ({ ...data, delayKey: key }))}
              ariaLabel="Send delay"
              buttonClassName={styles.delaySelectBtn}
            />
            {compose.delayKey === 'custom' && (
              <input
                type="datetime-local"
                className={styles.datetime}
                value={compose.customDate}
                onChange={event => setCompose(data => ({ ...data, customDate: event.target.value }))}
              />
            )}
          </>
        )}
        {composeError && renderSendError(composeFailure, () => setComposeError(''), styles.composeError)}
        <span className={styles.footSpacer} />
        <button
          className={`${styles.attachBtn} ${composeTracked ? '' : styles.attachBtnActive}`}
          onClick={() => setCompose(data => ({ ...data, track: !(data.track ?? trackOpensDefault) }))}
          title={composeTracked ? 'An invisible image reports when this email is opened. Click to send it without one.' : 'This email goes out without the open-tracking image. Click to track opens.'}
          aria-pressed={composeTracked}
          type="button"
        >
          {composeTracked ? ICONS.eye : ICONS.eyeOff}
          <span>{composeTracked ? 'Tracking on' : 'Not tracked'}</span>
        </button>
        <button
          className={`${styles.attachBtn} ${attachments.length ? styles.attachBtnActive : ''}`}
          onClick={() => fileRef.current?.click()}
          aria-label={attachments.length ? `${attachments.length} files attached — add more` : 'Attach files'}
          title="Attach files"
          type="button"
        >
          {ICONS.attach}
          <span>Attach</span>
          {attachments.length > 0 && <span className={styles.attachBadge}>{attachments.length}</span>}
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={event => {
            onPickFiles(event.target.files)
            event.target.value = ''
          }}
        />
      </div>
    </div>
  ) : null

  return (
    <div
      className={`${styles.app} ${readerIdle ? styles.appListWide : ''} ${readerIdle !== settledIdle ? styles.appListEasing : ''}`}
      data-density={settings.density === 'relaxed' ? 'relaxed' : 'compact'}
      data-mail-theme={themePreview?.base ?? resolvedTheme}
      data-lenis-prevent
      style={{
        ...themeVars(
          themePreview?.accent ?? accent,
          themePreview?.base ?? resolvedTheme,
          themePreview?.vars ?? themeCustom,
        ),
        ['--acting-offset' as string]: `${actingBarHeight}px`,
        ['--brand-mark' as string]: `url('${CLIENT_BRAND.chromeMarkUrl}')`,
        ['--mail-lead' as string]: String(readerSpacing),
        ['--list-chosen' as string]: `${listWidth}px`,
        ...(idleListWidth ? { ['--list-idle' as string]: `${idleListWidth}px` } : {}),
        ...(composeSize ? { ['--compose-w' as string]: `${composeSize.width}px`, ['--compose-h' as string]: `${composeSize.height}px` } : {}),
      } as React.CSSProperties}
    >
      {actingAs && (
        <div className={styles.actingBar} role="status" ref={actingBarRef}>
          <span className={styles.actingDot} aria-hidden />
          Acting as <strong>{actingAs}</strong>. Anything you send goes out from this address.
          <button
            type="button"
            className={styles.actingExit}
            onClick={() => { setMailbox('all'); setSelectedId(null) }}
          >
            Back to all mailboxes
          </button>
        </div>
      )}
      {(() => {
        const notices: Array<{ key: string; title: string; body: string; dismiss: string; action: string; onDismiss: () => void; onAction: () => void }> = []
        if (switchedTo) {
          notices.push({
            key: 'switched',
            title: 'Signed in as someone else',
            body: `This browser is now signed in as ${switchedTo}, from another tab. This page still shows ${account?.address || account?.email || 'your previous account'}, so anything you do here will be refused.`,
            dismiss: 'Sign out',
            action: `Continue as ${switchedTo}`,
            onDismiss: () => void signOut(),
            onAction: () => window.location.reload(),
          })
        }
        if (isLoggedIn && !switchedTo && account?.passkeys === 0 && passkeyDevice && !passkeyNoticeHidden) {
          notices.push({
            key: 'passkey',
            title: 'Sign in with a passkey',
            body: 'Use Face ID, Touch ID, your fingerprint or your device PIN instead of your password. It is quicker, and it cannot be phished.',
            dismiss: 'Not now',
            action: 'Create one',
            onDismiss: dismissPasskeyNotice,
            onAction: () => {
              setSettingsOpen(true)
              setSettingsTab('security')
              setPasskeyNoticeHidden(true)
              setPasskeyAddRequest(request => request + 1)
            },
          })
        }
        if (isLoggedIn && !settings.desktopNotifications && notifyPermission !== 'denied' && notifyPermission !== 'unsupported' && !notifyNoticeHidden) {
          notices.push({
            key: 'notifications',
            title: 'Turn on notifications',
            body: 'Hear about new mail the moment it arrives, even with this tab in the background or the app closed.',
            dismiss: 'Not now',
            action: 'Turn on',
            onDismiss: dismissNotifyNotice,
            onAction: () => {
              void (async () => {
                const result = await requestNotifyPermission()
                if (result === 'denied') dismissNotifyNotice()
                if (result !== 'granted') return
                const ok = await subscribePush(apiHeaders())
                setNotifyNoticeHidden(true)
                if (ok) setMailSettings(current => ({ ...current, desktopNotifications: true }))
                else {
                  setSettingsOpen(true)
                  setSettingsTab('notifications')
                }
              })()
            },
          })
        }
        const adminNeedsTwoStep = account?.role === 'admin' && (security ? !security.authenticator && !security.email : Boolean(account?.twoStepRequired))
        if (adminNeedsTwoStep && !twoStepNoticeHidden) {
          notices.unshift({
            key: 'two-step',
            title: 'Turn on two-step sign-in',
            body: 'Admin tools stay locked until your account has an authenticator app or email codes. It takes a minute.',
            dismiss: 'Not now',
            action: 'Set it up',
            onDismiss: () => setTwoStepNoticeHidden(true),
            onAction: () => {
              setSettingsOpen(true)
              setSettingsTab('security')
              setTwoStepNoticeHidden(true)
            },
          })
        }
        if (account?.defaultPassword && !pwNoticeHidden) {
          notices.push({
            key: 'password',
            title: 'Set your own password',
            body: 'This mailbox still uses the password it was created with, which is your own address. Anyone who knows it could sign in as you.',
            dismiss: 'Not now',
            action: 'Change it',
            onDismiss: () => setPwNoticeHidden(true),
            onAction: () => {
              setSettingsOpen(true)
              setSettingsTab('security')
              setPwNoticeHidden(true)
              setPwFocusRequest(request => request + 1)
            },
          })
        }
        if (!notices.length) return null
        return notices.slice(0, 3).map((notice, depth) => (
          <div
            key={notice.key}
            className={`${styles.pwNotice} ${depth > 0 ? styles.pwNoticeBehind : ''}`}
            style={{ ['--depth' as string]: depth } as React.CSSProperties}
            role={depth === 0 ? 'status' : undefined}
            aria-hidden={depth > 0}
          >
            {depth === 0 && notices.length > 1 && (
              <span className={styles.pwNoticeMore}>{notices.length - 1} more</span>
            )}
            <div className={styles.pwNoticeText}>
              <p className={styles.pwNoticeTitle}>{notice.title}</p>
              <p className={styles.pwNoticeSub}>{notice.body}</p>
            </div>
            <div className={styles.pwNoticeActions}>
              <button type="button" className={styles.pwNoticeDismiss} onClick={notice.onDismiss} tabIndex={depth === 0 ? 0 : -1}>
                {notice.dismiss}
              </button>
              <button type="button" className={styles.pwNoticeGo} onClick={notice.onAction} tabIndex={depth === 0 ? 0 : -1}>
                {notice.action}
              </button>
            </div>
          </div>
        ))
      })()}
      <div className={styles.topRight}>
      {isPhone && (
        <button
          className={`${styles.themeToggle} ${refreshing ? styles.spinning : ''}`}
          onClick={refreshAll}
          aria-label="Refresh"
        >
          {ICONS.refresh}
        </button>
      )}
      {!installed && (canInstall || ios) && (
        <button
          className={styles.themeToggle}
          onClick={canInstall ? install : () => { setSettingsTab('app'); setSettingsOpen(true) }}
          aria-label={`Install ${CLIENT_BRAND.name} Mail as an app`}
        >
          {ICONS.install}
        </button>
      )}
      {!isPhone && (
        <button
          className={styles.themeToggle}
          onClick={() => { setSettingsTab('notifications'); setSettingsOpen(true) }}
          aria-label={
            settings.desktopNotifications && notifyPermission === 'granted'
              ? 'Notifications are on. Open notification settings.'
              : 'Notifications are off. Open notification settings.'
          }
        >
          {settings.desktopNotifications && notifyPermission === 'granted' ? ICONS.bell : ICONS.bellOff}
        </button>
      )}
      <div
        className={styles.themeSwitcher}
        onMouseEnter={openThemeMenu}
        onMouseLeave={closeThemeMenuSoon}
      >
      {/* No title attribute: the native tooltip renders on top of the menu this same hover opens. */}
      <button
        className={styles.themeToggle}
        onClick={cycleTheme}
        aria-label={`Theme: ${themePref}${themePref === 'system' ? ` (following device — ${resolvedTheme})` : ''}. Click to change.`}
      >
        {resolvedTheme === 'dark' ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="1.7" />
            <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5 5l1.6 1.6M17.4 17.4 19 19M19 5l-1.6 1.6M6.6 17.4 5 19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        )}
        {themePref === 'system' && <span className={styles.themeAuto}>auto</span>}
      </button>
      {themeMenuOpen && (
        <div
          className={styles.themeMenu}
          onMouseEnter={openThemeMenu}
          onMouseLeave={() => {
            setThemePreview(null)
            closeThemeMenuSoon()
          }}
        >
          <div className={styles.themeMenuHead}>Theme</div>
          {([
            ['system', 'Auto', 'Follows your device'],
            ['light', 'Light', 'Bright surfaces'],
            ['dim', 'Dim', 'Mid slate'],
            ['dark', 'Dark', 'Near-black'],
          ] as [ThemePref, string, string][]).map(([pref, label, hint]) => {
            const swatchBase: ThemeBase = pref === 'system' ? resolvedTheme : (pref as ThemeBase)
            const swatch = BASE_PREVIEW[swatchBase]
            return (
              <button
                key={pref}
                type="button"
                className={`${styles.themeOption} ${themePref === pref ? styles.themeOptionOn : ''}`}
                // Clearing per option repainted the whole app to the live theme for a frame
                // on every crossing between rows; the menu clears it on the way out instead.
                onMouseEnter={() => setThemePreview({ base: swatchBase, accent, vars: themeCustom })}
                onFocus={() => setThemePreview({ base: swatchBase, accent, vars: themeCustom })}
                onClick={() => {
                  chooseTheme(pref)
                  setThemePreview(null)
                  setThemeMenuOpen(false)
                }}
              >
                <span className={styles.themeSwatch} style={{ background: swatch.surface, borderColor: swatch.panel } as React.CSSProperties}>
                  <span className={styles.themeSwatchRail} style={{ background: swatch.sidebar } as React.CSSProperties} />
                  <span className={styles.themeSwatchBody}>
                    <span style={{ background: swatch.panel } as React.CSSProperties} />
                    <span style={{ background: accent } as React.CSSProperties} />
                    <span style={{ background: swatch.panel } as React.CSSProperties} />
                  </span>
                </span>
                <span className={styles.themeOptionText}>
                  <span className={styles.themeOptionLabel}>{label}</span>
                  <span className={styles.themeOptionHint}>{hint}</span>
                </span>
                {themePref === pref && <span className={styles.themeOptionTick}>✓</span>}
              </button>
            )
          })}
          <button
            type="button"
            className={styles.themeMenuLink}
            onClick={() => {
              setThemePreview(null)
              setThemeMenuOpen(false)
              setSettingsTab('appearance')
              setSettingsOpen(true)
            }}
          >
            {ICONS.settings} Theme settings…
          </button>
          <div className={styles.themeMenuFoot}>Hover to preview · click to apply</div>
        </div>
      )}
      </div>
      </div>
      {railOpen && <div className={styles.railScrim} onClick={() => setRailOpen(false)} />}
      <aside className={`${styles.rail} ${railOpen ? styles.railOpen : ''} ${railCollapsed ? styles.railCollapsed : ''}`}>
        <div className={styles.brand}>
          <span className={styles.brandLogo} role="img" aria-label={CLIENT_BRAND.name} />
          <span className={styles.brandName}>Mail</span>
          <span className={styles.brandTag}>{CLIENT_BRAND.name}</span>
          <button
            type="button"
            className={`${styles.railToggle} ${railCollapsed ? '' : styles.railToggleOn}`}
            onClick={event => {
              event.currentTarget.blur()
              toggleRail()
            }}
            aria-label={railCollapsed ? 'Pin the menu open at full width' : 'Unpin the menu, so it slides out on hover'}
            aria-pressed={!railCollapsed}
            title={railCollapsed ? 'Pin the menu open at full width' : 'Unpin the menu, so it slides out on hover'}
          >
            {ICONS.pin}
          </button>
          <button className={styles.railClose} onClick={() => setRailOpen(false)} aria-label="Close menu">
            {ICONS.close}
          </button>
        </div>
        <button className={styles.composeBtn} data-compose-keep onClick={() => { pressCompose(); setRailOpen(false) }}>
          <span className={styles.composePen}>{ICONS.pencil}</span>
          <span className={styles.railLabel}>Compose</span>
        </button>
        {(['inbox', 'starred', 'snoozed', 'sent', 'scheduled', 'drafts', 'archived', 'spam', 'trash'] as Folder[]).map(key => {
          const count =
            key === 'inbox'
              ? folderCounts.inbox || ''
              : key === 'starred'
                ? folderCounts.starred || ''
                : key === 'snoozed'
                  ? folderCounts.snoozed || ''
                : key === 'sent'
                  ? deliveredEmails.filter(entry => !entry.archived && !entry.trashed).length || ''
                  : key === 'scheduled'
                    ? scheduledEmails.length || ''
                    : key === 'drafts'
                      ? drafts.length || ''
                      : key === 'archived'
                        ? folderCounts.archived || ''
                        : key === 'spam'
                          ? folderCounts.spam || ''
                          : folderCounts.trashed || ''
          return (
            <button
              key={key}
              className={`${styles.folder} ${folder === key ? styles.folderActive : ''}`}
              title={folderTitles[key]}
              onClick={() => goToFolder(key)}
            >
              {FOLDER_ICONS[key]}
              <span className={styles.railLabel}>{folderTitles[key]}</span>
              {/* Unread is a filled pill; the plain number is the folder total. */}
              <span className={styles.folderMeta}>
                {key === 'inbox' && unreadCount > 0 && (
                  <span className={styles.folderUnread} title={`${unreadCount} unread`}>
                    {unreadCount.toLocaleString()}
                  </span>
                )}
                {countsLoading ? (
                  <span className={styles.folderSpinner} role="status" aria-label="Refreshing counts" />
                ) : (
                  <span className={styles.folderCount} title={count ? `${count} messages` : undefined}>
                    {typeof count === 'number' ? count.toLocaleString() : count}
                  </span>
                )}
              </span>
            </button>
          )
        })}
        <div className={styles.railFoot}>
          <button className={styles.railSettings} onClick={() => { setFilesOpen(true); setRailOpen(false) }} title="Files">
            {ICONS.attach} <span className={styles.railLabel}>Files</span>
          </button>
          <button className={styles.railSettings} onClick={() => { setSettingsOpen(true); setRailOpen(false) }} title="Settings">
            {ICONS.settings} <span className={styles.railLabel}>Settings</span>
          </button>
          <button
            type="button"
            className={styles.railIdentity}
            onClick={() => { setSettingsTab('profile'); setSettingsOpen(true); setRailOpen(false) }}
            title="Open your profile"
          >
            <span className={styles.railAvatar} aria-hidden>{identityInitial}</span>
            <span className={styles.railIdentityText}>
              <span className={styles.railName}>{identityName}</span>
              <span className={styles.railAddress}>{account?.address || email || 'Not signed in'}</span>
            </span>
          </button>
          <button className={styles.railLink} onClick={signOut}>
            Sign out
          </button>
          <button
            type="button"
            className={styles.railVersion}
            onClick={() => { setSettingsTab('app'); setSettingsOpen(true); setRailOpen(false) }}
            title={`${APP_VERSION ? `Version ${APP_VERSION} · ` : ''}built ${builtAt()}`}
            aria-label={BUILD_LABEL}
          >
            <span className={styles.railVersionFull}>{BUILD_LABEL}</span>
            <span className={styles.railVersionShort}>{BUILD_NUMBER || BUILD_SHA || 'dev'}</span>
          </button>
        </div>
      </aside>

      <section className={styles.listPane} ref={listPaneRef}>
        <div
          className={styles.listResize}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the message list"
          title="Drag to resize · double-click to reset"
          onPointerDown={startListResize}
          onDoubleClick={() => {
            try {
              if (listWidened()) {
                setIdleListWidth(null)
                localStorage.removeItem(LS_LIST_IDLE_W_KEY)
                return
              }
              setListWidth(LIST_W_DEFAULT)
              localStorage.setItem(LS_LIST_W_KEY, String(LIST_W_DEFAULT))
            } catch {}
          }}
        />
        <div className={styles.listHead}>
          <button className={styles.menuBtn} onClick={() => setRailOpen(true)} aria-label="Open menu">
            {ICONS.menu}
          </button>
          <h1 className={styles.listTitle}>{folder === 'inbox' && showFiltered ? 'Filtered' : folderTitles[folder]}</h1>
          <span className={styles.listMeta} title={listCountTitle}>
            {listCountLoading ? (
              <span className={styles.listMetaUnit}>{listCountTitle}</span>
            ) : (
              <>
                {listCountFigure}{' '}
                <span className={styles.listMetaUnit}>{listCountUnit}</span>
              </>
            )}
          </span>
          <InboxFilters
            rules={
              folder === 'inbox'
                ? { filters: inboxFilters, counts: serverCounts?.filtered ?? null, showing: showFiltered, onShowingChange: setShowFiltered, onFiltersChange: changeInboxFilters }
                : undefined
            }
            show={listShow}
            onShowChange={setListShow}
          />
          <button
            className={`${styles.refreshBtn} ${refreshing ? styles.spinning : ''}`}
            onClick={refreshAll}
            aria-label="Refresh"
          >
            {ICONS.refresh}
          </button>
        </div>
        {mailboxAll && mailboxes.length > 1 && (
          <div className={styles.mailboxPick}>
            <MailSelect
              value={mailbox}
              options={mailboxOptions}
              ariaLabel="Mailbox"
              buttonClassName={styles.mailboxPickBtn}
              onChange={value => { setMailbox(value); setSelectedId(null) }}
            />
          </div>
        )}
        {crossFolder && listItems.length > 0 && (
          <button type="button" className={styles.crossFolderHint} onClick={followCrossFolder}>
            {crossFolderLabel}
          </button>
        )}
        <div className={styles.search} ref={searchBoxRef}>
          {ICONS.search}
          <input
            value={search}
            placeholder="Search your mail"
            onChange={event => {
              setSearch(event.target.value)
              setSearchOpen(true)
              setSearchPick(-1)
            }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
            onKeyDown={event => {
              if (!searchOpen || !searchSuggestions.length) return
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setSearchPick(current => (current + 1) % searchSuggestions.length)
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setSearchPick(current => (current <= 0 ? searchSuggestions.length : current) - 1)
              } else if (event.key === 'Enter') {
                event.preventDefault()
                if (searchPick >= 0) setSearch(searchSuggestions[searchPick].apply)
                setSearchPick(-1)
                setSearchOpen(false)
              } else if (event.key === 'Escape') {
                setSearchOpen(false)
              }
            }}
          />
          {search && (
            <button className={styles.searchClear} onClick={() => setSearch('')} aria-label="Clear search">
              {ICONS.close}
            </button>
          )}
          {searchOpen && searchSuggestions.length > 0 && (
            <div className={styles.searchSuggest} role="listbox" onMouseLeave={() => setSearchPick(-1)}>
              {searchSuggestions.map((suggestion, index) => (
                <button
                  key={suggestion.apply}
                  type="button"
                  role="option"
                  aria-selected={index === searchPick}
                  className={`${styles.searchOption} ${index === searchPick ? styles.searchOptionOn : ''}`}
                  onMouseEnter={() => setSearchPick(index)}
                  onMouseDown={event => {
                    event.preventDefault()
                    setSearch(suggestion.apply)
                    setSearchPick(-1)
                  }}
                >
                  <span className={styles.searchOptionLabel}>{suggestion.label}</span>
                  <span className={styles.searchOptionHint}>{suggestion.hint}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {selectedBulk.size > 0 && (
          <div className={styles.bulkBar}>
            <span className={styles.bulkCount}>{selectedBulk.size} selected</span>
            {folder === 'drafts' ? (
              <button className={styles.bulkBtn} onClick={bulkDeleteDrafts} title="Delete drafts">
                {ICONS.trash}
                <span className={styles.bulkBtnLabel}>Delete</span>
              </button>
            ) : folder === 'spam' ? (
              <button className={styles.bulkBtn} onClick={() => markSpam(Array.from(selectedBulk), false)} title="Not spam">
                {ICONS.inbox}
                <span className={styles.bulkBtnLabel}>Not spam</span>
              </button>
            ) : folder === 'scheduled' ? (
              <button className={styles.bulkBtn} onClick={bulkCancelScheduled} title="Cancel sends">
                {ICONS.trash}
                <span className={styles.bulkBtnLabel}>Cancel</span>
              </button>
            ) : (
              <>
                {folder === 'inbox' && (
                  <>
                    <button className={styles.bulkBtn} onClick={() => markSpam(Array.from(selectedBulk), true)} title="Report spam">
                      {ICONS.warn}
                      <span className={styles.bulkBtnLabel}>Spam</span>
                    </button>
                    <button className={styles.bulkBtn} onClick={() => bulkFlag({ read: true })} title="Mark read">
                      {ICONS.unread}
                      <span className={styles.bulkBtnLabel}>Read</span>
                    </button>
                    <button className={styles.bulkBtn} onClick={() => bulkFlag({ read: false })} title="Mark unread">
                      <span className={styles.bulkDot}>●</span>
                      <span className={styles.bulkBtnLabel}>Unread</span>
                    </button>
                  </>
                )}
                {folder === 'starred' ? (
                  <button className={styles.bulkBtn} onClick={() => bulkFlag({ starred: false })} title="Unstar">
                    {ICONS.star}
                    <span className={styles.bulkBtnLabel}>Unstar</span>
                  </button>
                ) : folder !== 'trash' && folder !== 'archived' ? (
                  <button className={styles.bulkBtn} onClick={() => bulkFlag({ starred: true })} title="Star">
                    {ICONS.star}
                    <span className={styles.bulkBtnLabel}>Star</span>
                  </button>
                ) : null}
                {folder === 'archived' ? (
                  <button className={styles.bulkBtn} onClick={() => bulkFlag({ archived: false })} title="Move to inbox">
                    {ICONS.restore}
                    <span className={styles.bulkBtnLabel}>Unarchive</span>
                  </button>
                ) : folder !== 'trash' ? (
                  <button className={styles.bulkBtn} onClick={() => bulkFlag({ archived: true })} title="Archive">
                    {ICONS.archive}
                    <span className={styles.bulkBtnLabel}>Archive</span>
                  </button>
                ) : null}
                {folder === 'trash' ? (
                  <button className={styles.bulkBtn} onClick={() => bulkFlag({ trashed: false })} title="Restore">
                    {ICONS.restore}
                    <span className={styles.bulkBtnLabel}>Restore</span>
                  </button>
                ) : (
                  <button className={styles.bulkBtn} onClick={() => bulkFlag({ trashed: true })} title="Delete">
                    {ICONS.trash}
                    <span className={styles.bulkBtnLabel}>Delete</span>
                  </button>
                )}
                {isAdmin && assignOptions.length > 1 && (
                  <label className={styles.bulkAssign}>
                    <span className={styles.bulkBtnLabel}>Assign to</span>
                    <MailSelect
                      value=""
                      options={assignOptions}
                      ariaLabel="Assign selected messages to a mailbox"
                      buttonClassName={styles.bulkAssignBtn}
                      onChange={value => bulkAssign(value)}
                    />
                  </label>
                )}
              </>
            )}
            <span className={styles.actionSpacer} />
            <button
              className={styles.bulkBtn}
              onClick={() => setSelectedBulk(new Set(listItems.map(item => item.id)))}
              title="Select all"
            >
              <span className={styles.bulkDot}>✓</span>
              <span className={styles.bulkBtnLabel}>All</span>
            </button>
            <button className={styles.bulkBtn} onClick={() => setSelectedBulk(new Set())} title="Clear selection">
              {ICONS.close}
              <span className={styles.bulkBtnLabel}>Clear</span>
            </button>
          </div>
        )}
        {listRefreshing && (
          <div className={styles.listRefreshing} role="status">
            <span className={styles.listRefreshingBar} aria-hidden />
            <span className={styles.srOnly}>Checking for new mail</span>
          </div>
        )}
        <div
          className={styles.pullHint}
          style={{ height: pullDistance, opacity: pullDistance > 6 ? 1 : 0 }}
          aria-hidden
        >
          <span className={`${styles.pullSpinner} ${pullDistance >= PULL_TRIGGER * 0.75 ? styles.pullSpinnerReady : ''}`}>
            {ICONS.refresh}
          </span>
        </div>
        <button
          type="button"
          className={`${styles.toTop} ${listScrolled ? styles.toTopOn : ''}`}
          onClick={scrollListToTop}
          aria-label="Back to the top of the list"
          title="Back to top"
          tabIndex={listScrolled ? 0 : -1}
          aria-hidden={!listScrolled}
        >
          {ICONS.chevron}
        </button>
        <div className={styles.list} ref={listRef}>
          {listSettling ? (
            Array.from({ length: 7 }).map((_, index) => (
              <div key={index} className={styles.skelItem} aria-hidden>
                <span className={styles.skelAvatar} />
                <div className={styles.skelItemLines}>
                  <span className={styles.skelBar} />
                  <span className={styles.skelBar} />
                </div>
              </div>
            ))
          ) : loadError && listItems.length === 0 ? (
            <div className={styles.listError} role="alert">
              <span className={styles.listErrorMark} aria-hidden />
              <p className={styles.listErrorTitle}>Could not load your mail</p>
              <p className={styles.listErrorSub}>{loadError}</p>
              <button
                type="button"
                className={styles.listErrorRetry}
                onClick={() => {
                  setLoadError(null)
                  setMailboxLoading(true)
                  void refreshAll()
                }}
              >
                Try again
              </button>
            </div>
          ) : listItems.length === 0 && search.trim() ? (
            <div className={styles.emptyList}>
              <EmptyState
                icon={ICONS.search}
                title={<>No results for &ldquo;{search.trim()}&rdquo;</>}
                body={`Nothing in ${folderTitles[folder]} matches. Try fewer or different words, or narrow with from:, to: or has:attachment.`}
                actions={[
                  ...(crossFolder ? [{ label: crossFolderLabel, run: followCrossFolder, primary: true }] : []),
                  { label: 'Clear search', run: () => setSearch('') },
                ]}
              />
            </div>
          ) : listItems.length === 0 && listShow !== 'all' ? (
            <div className={styles.emptyList}>
              <EmptyState
                icon={listShow === 'unread' ? ICONS.unread : ICONS.attach}
                title={listShow === 'unread' ? 'All caught up' : 'No mail with files'}
                body={
                  listShow === 'unread'
                    ? `Everything in ${folderTitles[folder]} has been read.`
                    : `Nothing in ${folderTitles[folder]} carries an attachment.`
                }
                actions={[{ label: `Show all of ${folderTitles[folder]}`, run: () => setListShow('all'), primary: true }]}
              />
            </div>
          ) : listItems.length === 0 ? (
            <div className={styles.emptyList}>
              {(() => {
                const shortcutHint = (keys: string, what: string) =>
                  settings.keyboardShortcuts ? <>Press <kbd>{keys}</kbd> {what}.</> : undefined
                const writeAction = { label: <>{ICONS.pencil} Write a message</>, run: pressCompose, primary: true }
                const goInbox = { label: 'Go to Inbox', run: () => goToFolder('inbox') }
                const copy: Record<Folder, { title: string; body: string; actions?: Array<{ label: React.ReactNode; run: () => void; primary?: boolean }>; hint?: React.ReactNode }> = {
                  inbox: showFiltered
                    ? { title: 'Nothing filtered', body: 'Mail that matches your filter rules waits here instead of the Inbox.' }
                    : { title: 'Inbox zero', body: 'Nothing new right now. Messages sent to your address will appear here.', actions: [writeAction], hint: shortcutHint('c', 'to write a message') },
                  starred: { title: 'No starred mail', body: 'Star a message and it will be kept here so you can find it again.', actions: [goInbox], hint: shortcutHint('s', 'on an open conversation to star it') },
                  snoozed: { title: 'Nothing snoozed', body: 'Put a conversation aside and it waits here, then returns to the inbox by itself at the time you chose.', actions: [goInbox], hint: shortcutHint('b', 'on an open conversation to snooze it') },
                  sent: { title: 'Nothing sent yet', body: 'Everything you send is kept here, newest first.', actions: [writeAction] },
                  scheduled: { title: 'Nothing scheduled', body: 'Messages waiting to go out. You can still edit or cancel them.', actions: [writeAction] },
                  drafts: { title: 'No drafts', body: 'Unfinished messages are saved here automatically, so nothing is lost.', actions: [writeAction] },
                  archived: { title: 'Archive is empty', body: 'Messages you have filed away. They are out of the inbox but never deleted.', actions: [goInbox], hint: shortcutHint('e', 'on an open conversation to archive it') },
                  spam: { title: 'No spam', body: 'Mail that looks like spam waits here, away from your Inbox, until you decide what to do with it.', actions: [goInbox] },
                  trash: { title: 'Trash is empty', body: 'Deleted messages stay here so you can put them back if you change your mind.', actions: [goInbox] },
                }
                const entry = copy[folder]
                return <EmptyState icon={FOLDER_ICONS[folder]} title={entry.title} body={entry.body} actions={entry.actions} hint={entry.hint} />
              })()}
            </div>
          ) : (
            <>
            {swipe && (() => {
              const action = swipe.dx > 0 ? swipeActions.right : swipeActions.left
              if (!action || swipe.dx === 0) return null
              return (
                <div
                  className={`${styles.swipeBand} ${swipe.dx > 0 ? styles.swipeBandRight : styles.swipeBandLeft} ${Math.abs(swipe.dx) >= SWIPE_COMMIT ? styles.swipeBandArmed : ''}`}
                  style={{ top: swipe.top, height: swipe.height }}
                  aria-hidden
                >
                  <span>{action.label}</span>
                </div>
              )
            })()}
            {(() => {
              const row = (item: (typeof listItems)[number]) => (
              <button
                key={item.id}
                className={`${styles.item} ${selectedId === item.id || ('threadId' in item && item.threadId && openFailed?.threadId === item.threadId) ? styles.itemActive : ''} ${item.unread ? styles.itemUnread : ''} ${selectedBulk.has(item.id) ? styles.itemChecked : ''} ${'threadId' in item && item.threadId && threadOpening === item.threadId ? styles.itemOpening : ''}`}
                aria-busy={'threadId' in item && item.threadId ? threadOpening === item.threadId : undefined}
                style={
                  swipe?.id === item.id
                    // Two things get in the way of a row following a finger: the staggered
                    // entry animation, which outranks an inline transform, and a 160ms
                    // transform transition, which makes the row chase the finger instead of
                    // tracking it. Both stand down for the duration of the drag.
                    ? { transform: `translateX(${swipe.dx}px)`, animation: 'none', transition: 'none' }
                    : undefined
                }
                onPointerEnter={item.kind === 'inbound' ? () => prefetchBody(item.id) : undefined}
                onTouchStart={
                  item.kind === 'inbound'
                    ? event => {
                        prefetchBody(item.id)
                        onRowTouchStart(item.id, 'threadId' in item ? item.threadId ?? null : null, event)
                      }
                    : undefined
                }
                onTouchMove={item.kind === 'inbound' ? onRowTouchMove : undefined}
                onTouchEnd={item.kind === 'inbound' ? onRowTouchEnd : undefined}
                onTouchCancel={item.kind === 'inbound' ? onRowTouchEnd : undefined}
                onClick={() => {
                  // A swipe ends on the row it started on, so without this the release
                  // opens the message the reader just archived.
                  if (swipeRef.current?.moved) return
                  if (item.kind === 'draft') {
                    void openDraft(item.id)
                  } else if (item.kind === 'inbound') {
                    if ('threadId' in item && item.threadId) void openThread(item.threadId, item.id, item.unread)
                    else openInbound(item.id)
                  } else {
                    cancelThreadOpen()
                    setSelectedId(item.id)
                    setReaderOpenMobile(true)
                  }
                }}
              >
                <span
                  role="checkbox"
                  aria-checked={selectedBulk.has(item.id)}
                  tabIndex={0}
                  className={`${styles.checkbox} ${selectedBulk.has(item.id) ? styles.checkboxOn : ''}`}
                  onClick={event => {
                    event.stopPropagation()
                    toggleBulk(item.id)
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.stopPropagation()
                      event.preventDefault()
                      toggleBulk(item.id)
                    }
                  }}
                >
                  {selectedBulk.has(item.id) ? '✓' : ''}
                </span>
                <span className={styles.itemBody}>
                  <span className={styles.itemTop}>
                    <Ticker className={styles.itemFrom} title={'peopleTitle' in item ? item.peopleTitle : undefined} enabled={tickerOn('listFrom')}>{item.primary}</Ticker>
                    {item.threadCount > 1 && <span className={styles.threadBadge}>{item.threadCount}</span>}
                    {'opened' in item && item.opened && (
                      <span className={styles.itemOpened} title="Opened" aria-label="Opened">
                        {ICONS.eye}
                      </span>
                    )}
                    <span className={styles.itemTime}>{item.time}</span>
                  </span>
                  <p className={styles.itemSubject}>
                    {item.hasAttachment && <span className={styles.itemClip}>{ICONS.attach}</span>}
                    <Ticker className={styles.itemSubjectText} enabled={tickerOn('listSubject')}>{item.subject}</Ticker>
                  </p>
                  {item.snippet && <Ticker className={`${styles.itemSnippet} ${styles.tickerBlock}`} enabled={tickerOn('listSnippet')}>{item.snippet}</Ticker>}
                  {item.kind === 'inbound' && item.risk && item.risk !== 'clean' && (
                    <span className={styles.riskNote}>
                      <span className={styles.riskNoteIcon}>{ICONS.warn}</span>
                      {item.risk === 'virus' ? 'Virus scan failed' : item.risk === 'spam' ? 'Looks like spam' : 'Sender unverified'}
                    </span>
                  )}
                  {item.kind === 'inbound' && item.addressed !== 'direct' && (
                    <span className={styles.copiedNote}>
                      <span className={styles.copiedNoteIcon}>{ICONS.info}</span>
                      {item.addressed === 'copied'
                        ? 'You were copied in this mail'
                        : 'You were not addressed directly'}
                    </span>
                  )}
                  {item.labels.length > 0 && (
                    <span className={styles.itemLabels}>
                      {item.labels.map(labelId => {
                        const label = LABEL_BY_ID.get(labelId)
                        if (!label) return null
                        return (
                          <span
                            key={labelId}
                            role="button"
                            tabIndex={0}
                            className={styles.labelPill}
                            style={{ color: label.color, borderColor: label.color, cursor: 'pointer' } as React.CSSProperties}
                            title={`Filter by ${label.name}`}
                            onClick={event => {
                              event.stopPropagation()
                              setSearch(`label:${labelId}`)
                            }}
                            onKeyDown={event => {
                              if (event.key === 'Enter') {
                                event.stopPropagation()
                                setSearch(`label:${labelId}`)
                              }
                            }}
                          >
                            {label.name}
                          </span>
                        )
                      })}
                    </span>
                  )}
                  {item.chip && (() => {
                    const chipClass = `${styles.chip} ${
                        item.chip === 'scheduled' || item.chip === 'sending'
                          ? styles.chipScheduled
                          : item.chip === 'delivered' || item.chip.startsWith('opened') || item.chip.startsWith('clicked')
                            ? styles.chipDelivered
                            : item.chip === 'bounced' || item.chip === 'failed' || item.chip === 'complained'
                              ? styles.chipBounced
                              : item.chip === 'draft'
                                ? styles.chipDraft
                                : item.chip === 'automated'
                                  ? styles.chipAuto
                                  : ''
                      }`
                    return item.chip === 'sending' && 'sendsAt' in item && item.sendsAt && item.sendsAt > now
                      ? renderSendNow(item.id, `sending in ${formatCountdown(item.sendsAt - now)}`, chipClass, true)
                      : <span className={chipClass}>{item.chip}</span>
                  })()}
                  {item.chip === 'sending' && (
                    <span
                      role="button"
                      tabIndex={0}
                      className={`${styles.toastUndo} ${styles.rowUndo}`}
                      onClick={event => {
                        event.stopPropagation()
                        undoQueuedSend(item.id)
                      }}
                      onKeyDown={event => {
                        if (event.key === 'Enter') {
                          event.stopPropagation()
                          undoQueuedSend(item.id)
                        }
                      }}
                    >
                      Undo
                    </span>
                  )}
                </span>
                {item.unread && <span className={styles.unreadDot} />}
                {inboxFolder && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={item.starred ? 'Unstar' : 'Star'}
                    className={`${styles.itemStar} ${item.starred ? styles.itemStarOn : ''}`}
                    onClick={event => {
                      event.stopPropagation()
                      toggleRowStar(item.id, item.kind === 'inbound' ? item.threadId : null, !item.starred)
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter') {
                        event.stopPropagation()
                        toggleRowStar(item.id, item.kind === 'inbound' ? item.threadId : null, !item.starred)
                      }
                    }}
                  >
                    {ICONS.star}
                  </span>
                )}
                {folder === 'drafts' && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label="Delete draft"
                    className={styles.itemTime}
                    onClick={event => {
                      event.stopPropagation()
                      deleteDraft(item.id)
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter') {
                        event.stopPropagation()
                        deleteDraft(item.id)
                      }
                    }}
                  >
                    ✕
                  </span>
                )}
              </button>
              )
              const pinnedCount = listItems.findIndex(item => !('priority' in item && item.priority))
              const pinned = pinnedCount === -1 ? listItems : listItems.slice(0, pinnedCount)
              if (!pinned.length || !('priority' in pinned[0] && pinned[0].priority)) return listItems.map(row)
              const rest = listItems.slice(pinned.length)
              return (
                <>
                  <section className={styles.priority} aria-label="Priority">
                    <div className={styles.priorityHead}>
                      <span className={styles.priorityIcon}>{ICONS.pin}</span>
                      <span className={styles.priorityTitle}>Priority</span>
                      <span className={styles.priorityCount}>{pinned.length}</span>
                      <span className={styles.priorityHint}>Stays here until opened</span>
                    </div>
                    {pinned.map(row)}
                  </section>
                  {rest.length > 0 && <div className={styles.restHead}>Everything else</div>}
                  {rest.map(row)}
                </>
              )
            })()}
            </>
          )}
          {/* Nothing to load more of when nothing is listed: the skeleton under an empty
              folder read as a mailbox that never finished loading. */}
          {moreCursor && listItems.length > 0 && (
            <div className={styles.listSentinel} aria-busy={loadingMore}>
              {[0, 1, 2].map(row => (
                <div key={row} className={styles.rowSkeleton} aria-hidden>
                  <span className={styles.rowSkeletonAvatar} />
                  <span className={styles.rowSkeletonLines}>
                    <span />
                    <span />
                  </span>
                </div>
              ))}
              <span className={styles.srOnly} role="status">Loading more messages</span>
            </div>
          )}
            {/* Only the inbound folders are paged and carry a server-side total. Sent,
                scheduled and drafts arrive whole, so their count is the list itself —
                reporting the inbox's total under them said "All 6 messages" over a list
                of four. */}
            {!moreCursor && listItems.length > 0 && (
              <div className={styles.listEnd}>
                {!isInboundFolder
                  ? sentSearchTruncated
                    ? `Newest ${listItems.length.toLocaleString()} matches shown — narrow the search to reach older ones`
                    : `${listItems.length.toLocaleString()} ${listRowNoun(listItems.length)}`
                  : search.trim() && inboxTotal
                    // A search knows how many messages it matched but not how many
                    // conversations they fall into, so say both rather than neither.
                    ? `${listItems.length.toLocaleString()} ${listItems.length === 1 ? 'conversation' : 'conversations'} from ${inboxTotal.toLocaleString()} matching ${inboxTotal === 1 ? 'message' : 'messages'}`
                    : `All ${listItems.length.toLocaleString()} ${listItems.length === 1 ? 'conversation' : 'conversations'} loaded`}
              </div>
            )}
        </div>
      </section>

      <section className={`${styles.reader} ${readerOpenMobile ? styles.readerMobileOpen : ''} ${selectedIsThread ? styles.readerScroll : ''}`}>
        {(readerOpenMobile || selectedId) && (
          <div className={styles.readerBackBar}>
            {/* The list is behind this panel on a narrow window, so there is somewhere to go
                back to. On a wide one it is beside us, and the only thing to do is close. */}
            <button
              className={styles.actionBtn}
              onClick={closeReader}
            >
              {listHidden ? <>{ICONS.back} Back</> : <>{ICONS.close} Close</>}
            </button>
          </div>
        )}
        {/* Keyed so React rebuilds it when the selection changes, which is what lets the
            animation replay: switching threads swapped the panel with no sign that
            anything had happened. */}
        <div className={styles.readerSwap} key={threadOpening ? `opening:${threadOpening}` : openFailed ? `failed:${openFailed.threadId}` : (selectedId ?? 'empty')}>
          {reader}
        </div>
      </section>

      {preview && (
        <AttachmentLightbox
          items={preview.items}
          index={preview.index}
          onIndex={next => setPreview(current => (current ? { ...current, index: next } : current))}
          onClose={() => setPreview(null)}
        />
      )}

      {!composeOpen && !readerOpenMobile && (
        <button className={styles.fab} data-compose-keep onClick={pressCompose} aria-label="Compose">
          {ICONS.pencil}
        </button>
      )}

      {(parkedComposes.length > 0 || composeOpen) && (() => {
        const slot = activeSlot === null ? parkedComposes.length : Math.min(activeSlot, parkedComposes.length)
        const renderCard = (entry: ParkedCompose) => {
          const title = entry.data.subject.trim() || composeTitle(entry.data)
          const restore = (event: React.MouseEvent) => restoreParkedCompose(entry.key, event.currentTarget)
          return (
            <div key={entry.key} className={styles.parkedCompose} data-parked-key={entry.key}>
              <div className={styles.composeHead} onClick={restore}>
                <span className={styles.parkedTitle}>{title}</span>
                <div className={styles.composeHeadActions} onClick={event => event.stopPropagation()}>
                  <button type="button" className={styles.composeIconBtn} aria-label="Open" title="Open" onClick={restore}>
                    {ICONS.expand}
                  </button>
                  <button
                    type="button"
                    className={styles.composeIconBtn}
                    aria-label="Close (kept in Drafts)"
                    title="Close (kept in Drafts)"
                    onClick={() => closeParkedCompose(entry.key)}
                  >
                    {ICONS.close}
                  </button>
                </div>
              </div>
              <button type="button" className={styles.parkedBody} onClick={restore} aria-label={`Continue writing ${title}`}>
                <span className={styles.parkedLine}><strong>To</strong> {entry.data.to.map(parseAddress).join(', ') || '—'}</span>
                {entry.data.subject.trim() && (
                  <span className={styles.parkedLine}><strong>Subject</strong> {entry.data.subject.trim()}</span>
                )}
                <span className={styles.parkedText}>{htmlToPlainText(entry.data.bodyHtml) || entry.data.markdown || ' '}</span>
                {entry.attachments.length > 0 && (
                  <span className={styles.parkedLine}>{ICONS.attach} {entry.attachments.length === 1 ? '1 file' : `${entry.attachments.length} files`}</span>
                )}
              </button>
            </div>
          )
        }
        const row = composeInRow
          ? [...parkedComposes.slice(0, slot).map(renderCard), composePanel, ...parkedComposes.slice(slot).map(renderCard)]
          : [...parkedComposes.map(renderCard), composePanel]
        return (
          <div
            className={`${styles.composeDock} ${composeOpen && composeExpanded && !composeMinimised ? styles.composeDockBeside : ''} ${composeOpen && composeInRow && !composeMinimised ? styles.composeDockDocked : ''} ${composeOpen && composeMinimised && !composeInRow ? styles.composeDockMin : ''}`}
            data-compose-keep
            onWheel={event => {
              if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY
            }}
          >
            {row}
          </div>
        )
      })()}


      {settingsOpen && (
        <div className={styles.settingsScrim} onClick={closeSettings}>
          <div className={styles.settingsCard} onClick={event => event.stopPropagation()}>
            <div className={styles.settingsHead}>
              <h2>Settings</h2>
              <button className={styles.iconBtn} onClick={closeSettings} aria-label="Close">
                {ICONS.close}
              </button>
            </div>

            <div className={styles.settingsLayout}>
              <nav className={styles.settingsNav} aria-label="Settings sections">
                {SETTINGS_TABS.filter(tab => !tab.adminOnly || isAdmin).map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    className={`${styles.settingsNavItem} ${settingsTab === tab.key ? styles.settingsNavItemOn : ''}`}
                    onClick={() => setSettingsTab(tab.key)}
                    aria-current={settingsTab === tab.key}
                  >
                    <span className={styles.settingsNavIcon}>{SETTINGS_TAB_ICONS[tab.key]}</span>
                    <span className={styles.settingsNavText}>
                      <span className={styles.settingsNavLabel}>{tab.label}</span>
                      <span className={styles.settingsNavHint}>{tab.hint}</span>
                    </span>
                  </button>
                ))}
              </nav>

              <div className={styles.settingsBody}>
            <p className={styles.settingsCrumb}>
              Settings <span aria-hidden>›</span>{' '}
              {SETTINGS_TABS.find(tab => tab.key === settingsTab)?.label}
              {settingsTab === 'signature' && isAdmin && (
                <>
                  {' '}<span aria-hidden>›</span> {signatureTab === 'company' ? 'Workspace' : 'Personal'}
                </>
              )}
            </p>
            {settingsTab === 'appearance' && (<>
            <div className={styles.settingsField}>
              <span>Theme</span>
              <div className={styles.themeRow}>
                {([
                  ['system', 'Auto'],
                  ['light', 'Light'],
                  ['dim', 'Dim'],
                  ['dark', 'Dark'],
                ] as [ThemePref, string][]).map(([pref, label]) => (
                  <button
                    key={pref}
                    type="button"
                    className={`${styles.themeChip} ${themePref === pref ? styles.themeChipOn : ''}`}
                    onClick={() => chooseTheme(pref)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.settingsField}>
              <span>Presets</span>
              <div className={styles.presetGrid}>
                {THEME_PRESETS.map(preset => {
                  const swatch = BASE_PREVIEW[preset.base]
                  const surface = preset.vars.surface ?? swatch.surface
                  const sidebar = preset.vars.sidebar ?? swatch.sidebar
                  const panel = preset.vars.panel ?? swatch.panel
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      className={styles.presetCard}
                      onClick={() => applyPreset(preset.key)}
                      onMouseEnter={() => setThemePreview({ base: preset.base, accent: preset.accent, vars: preset.vars })}
                      onMouseLeave={() => setThemePreview(null)}
                      title={`Apply ${preset.label}`}
                    >
                      <span className={styles.presetSwatch} style={{ background: surface } as React.CSSProperties}>
                        <span style={{ background: sidebar } as React.CSSProperties} />
                        <span style={{ background: panel } as React.CSSProperties} />
                        <span style={{ background: preset.accent } as React.CSSProperties} />
                      </span>
                      <span className={styles.presetLabel}>{preset.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div className={styles.settingsField}>
              <span>Customise surfaces</span>
              <div className={styles.tokenGrid}>
                {THEME_FIELDS.map(field => {
                  const active = themeCustom[field.key]
                  // Show the colour actually in effect — the override if set, otherwise the
                  // current base's own value — so the swatches reflect the applied preset.
                  const effective = active ?? BASE_TOKENS[resolvedTheme][field.key] ?? '#000000'
                  return (
                    <label key={field.key} className={styles.tokenRow}>
                      <input
                        type="color"
                        value={effective}
                        onChange={event => setThemeField(field.key, event.target.value)}
                        aria-label={field.label}
                      />
                      <span className={styles.tokenLabel}>{field.label}</span>
                      {active && (
                        <button
                          type="button"
                          className={styles.tokenClear}
                          onClick={event => { event.preventDefault(); setThemeField(field.key, null) }}
                          title="Use the theme default"
                        >
                          ×
                        </button>
                      )}
                    </label>
                  )
                })}
              </div>
              {Object.keys(themeCustom).length > 0 && (
                <button type="button" className={styles.themeReset} onClick={resetTheme}>
                  Reset customised surfaces
                </button>
              )}
            </div>
            <div className={styles.settingsField}>
              <span>Accent colour</span>
              <div className={styles.accentRow}>
                {ACCENT_PRESETS.map(preset => (
                  <button
                    key={preset.key}
                    type="button"
                    title={preset.label}
                    aria-label={preset.label}
                    aria-pressed={accent.toLowerCase() === preset.hex.toLowerCase()}
                    className={`${styles.accentDot} ${accent.toLowerCase() === preset.hex.toLowerCase() ? styles.accentDotOn : ''}`}
                    style={{ background: preset.hex } as React.CSSProperties}
                    onClick={() => chooseAccent(preset.hex)}
                  />
                ))}
                <label className={styles.accentCustom} title="Pick any colour">
                  <input type="color" value={accent} onChange={event => chooseAccent(event.target.value)} />
                  <span>Custom</span>
                </label>
              </div>
            </div>
            <div className={styles.settingsField}>
              <span>Interface size</span>
              <div className={styles.themeRow}>
                {([
                  ['Small', 90],
                  ['Default', 100],
                  ['Large', 110],
                  ['Largest', 125],
                ] as Array<[string, number]>).map(([label, value]) => (
                  <button
                    key={label}
                    type="button"
                    className={`${styles.themeChip} ${settings.uiScale === value ? styles.themeChipOn : ''}`}
                    onClick={() => setMailSettings(current => ({ ...current, uiScale: value }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className={styles.scaleRow}>
                <input
                  type="range"
                  className={styles.scaleSlider}
                  min={SCALE_MIN}
                  max={SCALE_MAX}
                  step={5}
                  value={settings.uiScale}
                  aria-label="Interface size, as a percentage"
                  onChange={event => setMailSettings(current => ({ ...current, uiScale: Number(event.target.value) }))}
                />
                <span className={styles.scaleValue}>{settings.uiScale}%</span>
              </div>
              {appliedScale < chosenScale && (
                <p className={styles.scaleNote} role="status">
                  This window fits up to {appliedScale}%, so that is what it shows. Make the window larger, or pick a
                  smaller size, to use {chosenScale}%.
                </p>
              )}
            </div>
            <div className={styles.settingsField}>
              <span>Density</span>
              <div className={styles.themeRow}>
                {([
                  ['compact', 'Compact'],
                  ['relaxed', 'Airy'],
                ] as Array<[MailSettings['density'], string]>).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`${styles.themeChip} ${settings.density === value ? styles.themeChipOn : ''}`}
                    onClick={() => setMailSettings(current => ({ ...current, density: value }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.settingsField}>
              <span>Conversation messages</span>
              <div className={styles.themeRow}>
                {([
                  ['collapsible', 'Collapsible'],
                  ['open', 'Always open'],
                ] as Array<[NonNullable<MailSettings['threadMessages']>, string]>).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`${styles.themeChip} ${(settings.threadMessages ?? 'collapsible') === value ? styles.themeChipOn : ''}`}
                    onClick={() => setMailSettings(current => ({ ...current, threadMessages: value }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className={styles.settingsNote}>Collapsible folds each message away until you click it. Always open lays the whole conversation out to read straight through.</p>
            </div>
            <div className={styles.settingsField}>
              <span>Scrolling text</span>
              <p className={styles.settingsNote}>A line that does not fit glides back and forth. Turn that off anywhere you would rather see it cut short.</p>
              {TICKER_SPOTS.map(group => (
                <div key={group.group} className={styles.tickerGroup}>
                  <span className={styles.tickerGroupName}>{group.group}</span>
                  {group.spots.map(([spot, label]) => (
                    <label key={spot} className={styles.settingsToggle}>
                      <input
                        type="checkbox"
                        checked={tickerOn(spot)}
                        onChange={event => setMailSettings(current => ({ ...current, ticker: { ...current.ticker, [spot]: event.target.checked } }))}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
            </>)}

            {settingsTab === 'profile' && (<>
            <label className={styles.settingsField}>
              <span>Default sender name</span>
              <input
                value={settings.senderName}
                onChange={event => setMailSettings(current => ({ ...current, senderName: event.target.value }))}
                placeholder={account?.name || CLIENT_BRAND.name}
              />
            </label>
            <label className={styles.settingsField}>
              <span>Mobile number</span>
              <input
                value={settings.mobile}
                onChange={event => setMailSettings(current => ({ ...current, mobile: event.target.value }))}
                placeholder="Shown in your signature, when it asks for one"
                inputMode="tel"
              />
            </label>
            <div className={styles.settingsField}>
              <span>Your address</span>
              <p className={styles.settingsNote}>{account?.address || email || 'Not signed in'}</p>
            </div>

            </>)}

            {settingsTab === 'security' && (<>
            <div
              ref={pwSectionRef}
              className={`${styles.pwSection} ${pwHighlight ? styles.pwSectionFocus : ''}`}
            >
              <p className={styles.pwHeading}>Password</p>
              <p className={styles.settingsProse}>
                {account?.defaultPassword
                  ? 'You are still using the password this mailbox was created with. Anyone who knows your address can guess it.'
                  : 'Changing this signs out every other device.'}
              </p>
              <label className={styles.settingsField}>
                <span>Current password</span>
                <div className={styles.pwWrap}>
                  <input type={pwReveal ? 'text' : 'password'} autoComplete="current-password" value={pwCurrent}
                    onChange={event => setPwCurrent(event.target.value)} />
                  <button type="button" className={styles.pwToggle} onClick={() => setPwReveal(show => !show)}>
                    {pwReveal ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>
              <label className={styles.settingsField}>
                <span>New password</span>
                <div className={styles.pwWrap}>
                  <input type={pwReveal ? 'text' : 'password'} autoComplete="new-password" value={pwNext}
                    onChange={event => setPwNext(event.target.value)} />
                  <button type="button" className={styles.pwToggle} onClick={() => setPwReveal(show => !show)}>
                    {pwReveal ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>
              <label className={styles.settingsField}>
                <span>Repeat new password</span>
                <div className={styles.pwWrap}>
                  <input type={pwReveal ? 'text' : 'password'} autoComplete="new-password" value={pwRepeat}
                    onChange={event => setPwRepeat(event.target.value)} />
                  <button type="button" className={styles.pwToggle} onClick={() => setPwReveal(show => !show)}>
                    {pwReveal ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>
              {pwMsg && (
                <p className={pwMsg.tone === 'ok' ? styles.pwOk : styles.pwBad} role="status">{pwMsg.text}</p>
              )}
              <button
                type="button"
                className={styles.pwSubmit}
                disabled={pwBusy || !pwCurrent || !pwNext || !pwRepeat}
                onClick={changePassword}
              >
                {pwBusy ? 'Changing…' : 'Change password'}
              </button>
            </div>
            <div className={`${styles.settingsField} ${styles.securitySection}`}>
              <span>Alternate email</span>
              <p className={styles.settingsProse}>
                Where password resets and sign-in codes are sent. It has to be an address outside this workspace, and it
                only counts once you confirm it. Without it, a locked account has to be reset by an administrator. Changing it
                asks for your password or a passkey.
              </p>
              <div className={styles.pwWrap}>
                <input
                  type="email"
                  autoComplete="email"
                  className={recoveryBad && !recoveryConfirm ? styles.fieldBad : ''}
                  aria-invalid={recoveryBad && !recoveryConfirm}
                  placeholder="you@somewhere-else.com"
                  value={recoveryEmail}
                  onChange={event => { setRecoveryEmail(event.target.value); setRecoveryBad(false); setRecoveryConfirm(null) }}
                />
                <button type="button" className={styles.pwToggle} disabled={recoveryBusy || Boolean(recoveryConfirm)} onClick={() => void saveRecovery()}>
                  {recoveryBusy ? 'Sending…' : recoverySaved.address === recoveryEmail.trim().toLowerCase() && recoverySaved.address ? 'Resend' : 'Save'}
                </button>
              </div>
              {recoveryConfirm && (
                <IdentityCheck
                  purpose={recoveryEmail.trim() ? `to use ${recoveryEmail.trim()} for password resets` : 'to remove your alternate email'}
                  methods={recoveryConfirm}
                  confirmLabel={recoveryEmail.trim() ? 'Confirm and save' : 'Confirm and remove'}
                  busy={recoveryBusy}
                  onProof={proof => void saveRecovery(proof)}
                  onError={message => { setRecoveryBad(true); setRecoveryMsg(message) }}
                  onCancel={() => { setRecoveryConfirm(null); setRecoveryMsg(''); setRecoveryBad(false) }}
                />
              )}
              {recoverySaved.address && (
                <p className={styles.settingsNote}>
                  {recoverySaved.verified
                    ? `Confirmed — resets go to ${recoverySaved.address}.`
                    : `${recoverySaved.address} is not confirmed yet, so resets cannot be sent there.`}
                </p>
              )}
              {recoveryMsg && (
                <p className={`${styles.settingsNote} ${recoveryBad ? styles.msgBad : ''}`} role={recoveryBad ? 'alert' : undefined}>
                  {recoveryMsg}
                </p>
              )}
            </div>


            <PasskeySettings addRequest={passkeyAddRequest} onCount={rememberPasskeyCount} />

            <div className={styles.securitySection}>
              <p className={styles.pwHeading}>Two-step sign-in</p>
              <p className={styles.settingsProse}>
                Off unless you turn it on. Once on, signing in takes your password and a 6-digit code, so a stolen
                password alone does not open your mailbox. Turning either method off asks for your password.
              </p>

              <div className={styles.factorRow}>
                <div className={styles.factorText}>
                  <span className={styles.factorName}>Authenticator app</span>
                  <span className={styles.settingsNote}>Google Authenticator, Microsoft Authenticator, 1Password or any app that shows 6-digit codes.</span>
                </div>
                <span className={`${styles.factorState} ${security?.authenticator ? styles.factorOn : ''}`}>{security?.authenticator ? 'On' : 'Off'}</span>
              </div>
              {!security?.authenticator && !totpSetup && (
                <button
                  type="button"
                  className={styles.pwSubmit}
                  disabled={securityBusy}
                  onClick={async () => {
                    const data = await securityAction({ action: 'authenticator-start' }, null)
                    if (data) {
                      setFactorCode('')
                      setTotpSetup({ secret: String(data.secret), uri: String(data.uri) })
                    }
                  }}
                >
                  Set up an authenticator app
                </button>
              )}
              {totpSetup && (
                <div className={styles.factorSetup}>
                  <p className={styles.settingsProse}>Scan this with the app, or type the key in by hand. Then enter the code it shows.</p>
                  <div className={styles.qrBox} dangerouslySetInnerHTML={{ __html: totpQr }} aria-label="QR code for your authenticator app" role="img" />
                  <label className={styles.settingsField}>
                    <span>Key</span>
                    <code className={styles.secretKey}>{totpSetup.secret.match(/.{1,4}/g)?.join(' ')}</code>
                  </label>
                  <label className={styles.settingsField}>
                    <span>Code from the app</span>
                    <input
                      className={styles.codeInput}
                      value={factorCode}
                      onChange={event => setFactorCode(event.target.value.replace(/[^\d ]/g, '').slice(0, 7))}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123 456"
                    />
                  </label>
                  <div className={styles.factorActions}>
                    <button
                      type="button"
                      className={styles.pwSubmit}
                      disabled={securityBusy || factorCode.replace(/\s/g, '').length !== 6}
                      onClick={async () => {
                        const data = await securityAction({ action: 'authenticator-confirm', code: factorCode }, 'Authenticator app is on. You will be asked for a code when you sign in.')
                        if (data) {
                          setTotpSetup(null)
                          setFactorCode('')
                          void loadSecurity()
                        }
                      }}
                    >
                      Turn on
                    </button>
                    <button type="button" className={styles.linkBtn} onClick={() => { setTotpSetup(null); setFactorCode('') }}>Cancel</button>
                  </div>
                </div>
              )}

              <div className={styles.factorRow}>
                <div className={styles.factorText}>
                  <span className={styles.factorName}>Code by email</span>
                  <span className={styles.settingsNote}>
                    {security?.recoveryVerified
                      ? `Sent to ${security.recoveryEmail} when you sign in.`
                      : 'Needs a confirmed alternate email first.'}
                  </span>
                </div>
                <span className={`${styles.factorState} ${security?.email ? styles.factorOn : ''}`}>{security?.email ? 'On' : 'Off'}</span>
              </div>
              {!security?.email && !emailEnrol && (
                <button
                  type="button"
                  className={styles.pwSubmit}
                  disabled={securityBusy || !security?.recoveryVerified}
                  onClick={async () => {
                    const data = await securityAction({ action: 'email-start' }, null)
                    if (data) {
                      setFactorCode('')
                      setEmailEnrol({ challenge: String(data.challenge), sentTo: String(data.sentTo) })
                    }
                  }}
                >
                  Turn on email codes
                </button>
              )}
              {emailEnrol && (
                <div className={styles.factorSetup}>
                  <label className={styles.settingsField}>
                    <span>Code sent to {emailEnrol.sentTo}</span>
                    <input
                      className={styles.codeInput}
                      value={factorCode}
                      onChange={event => setFactorCode(event.target.value.replace(/[^\d ]/g, '').slice(0, 7))}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123 456"
                    />
                  </label>
                  <div className={styles.factorActions}>
                    <button
                      type="button"
                      className={styles.pwSubmit}
                      disabled={securityBusy || factorCode.replace(/\s/g, '').length !== 6}
                      onClick={async () => {
                        const data = await securityAction({ action: 'email-confirm', challenge: emailEnrol.challenge, code: factorCode }, 'Email codes are on.')
                        if (data) {
                          setEmailEnrol(null)
                          setFactorCode('')
                          void loadSecurity()
                        }
                      }}
                    >
                      Turn on
                    </button>
                    <button type="button" className={styles.linkBtn} onClick={() => { setEmailEnrol(null); setFactorCode('') }}>Cancel</button>
                  </div>
                </div>
              )}

              {(security?.authenticator || security?.email) && (
                factorOff ? (
                  <div className={styles.factorSetup}>
                    <label className={styles.settingsField}>
                      <span>Your password, to turn off {factorOff.which === 'authenticator' ? 'the authenticator app' : 'email codes'}</span>
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={factorOff.password}
                        onChange={event => setFactorOff(current => (current ? { ...current, password: event.target.value } : current))}
                      />
                    </label>
                    <div className={styles.factorActions}>
                      <button
                        type="button"
                        className={styles.pwSubmit}
                        disabled={securityBusy || !factorOff.password}
                        onClick={async () => {
                          const data = await securityAction(
                            { action: factorOff.which === 'authenticator' ? 'authenticator-off' : 'email-off', password: factorOff.password },
                            factorOff.which === 'authenticator' ? 'Authenticator app is off.' : 'Email codes are off.',
                          )
                          if (data) {
                            setFactorOff(null)
                            void loadSecurity()
                          }
                        }}
                      >
                        Turn off
                      </button>
                      <button type="button" className={styles.linkBtn} onClick={() => setFactorOff(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.factorActions}>
                    {security?.authenticator && (
                      <button type="button" className={styles.linkBtn} onClick={() => setFactorOff({ which: 'authenticator', password: '' })}>
                        Turn off the authenticator app
                      </button>
                    )}
                    {security?.email && (
                      <button type="button" className={styles.linkBtn} onClick={() => setFactorOff({ which: 'email', password: '' })}>
                        Turn off email codes
                      </button>
                    )}
                  </div>
                )
              )}
              {securityMsg && (
                <p className={securityMsg.tone === 'ok' ? styles.pwOk : styles.pwBad} role="status">{securityMsg.text}</p>
              )}
            </div>

            <div className={styles.securitySection}>
              <p className={styles.pwHeading}>Recent sign-ins</p>
              <p className={styles.settingsProse}>Every attempt to open this account, newest first. If one is not yours, change your password.</p>
              {!security ? (
                <p className={styles.settingsNote}>Loading…</p>
              ) : security.signins.length === 0 ? (
                <p className={styles.settingsNote}>No sign-ins recorded yet. They are kept from this update on.</p>
              ) : (
                <ul className={styles.signinList}>
                  {security.signins.map(entry => (
                    <li key={`${entry.at}-${entry.outcome}`} className={styles.signinRow}>
                      <span className={`${styles.signinOutcome} ${entry.outcome.startsWith('wrong') ? styles.signinBad : ''}`}>
                        {SIGNIN_OUTCOMES[entry.outcome] ?? entry.outcome}
                        {entry.method?.startsWith('admin:')
                          ? ` · ${entry.method.slice(6)}`
                          : entry.outcome === 'signed-in' && entry.method && entry.method !== 'password'
                            ? entry.method === 'authenticator' ? ' · app code' : ' · email code'
                            : ''}
                      </span>
                      <span className={styles.signinMeta}>
                        {new Date(entry.at).toLocaleString()} · {entry.device}{entry.location ? ` · ${entry.location}` : ''}{entry.ip ? ` · ${entry.ip}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            </>)}

            {settingsTab === 'signature' && (<>
            {isAdmin && (
              <div className={styles.sigTabRow} role="tablist" aria-label="Whose signature">
                {([['personal', 'Personal'], ['company', 'Workspace']] as Array<['personal' | 'company', string]>).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={signatureTab === key}
                    className={`${styles.themeChip} ${signatureTab === key ? styles.themeChipOn : ''}`}
                    onClick={() => setSignatureTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {signatureTab === 'personal' && (<>
            <div className={styles.settingsField}>
              <span>Signature</span>
              <div className={styles.sigState}>
                <span className={styles.sigStateText}>
                  {ownSignature ? 'Your own signature' : 'The workspace signature, until you change it'}
                </span>
                {ownSignature && (
                  <button type="button" className={styles.sigReset} onClick={resetSignature}>
                    Use the workspace signature
                  </button>
                )}
              </div>
              <div className={styles.sigStack}>
                <div className={styles.sigLogoRow}>
                  <span className={styles.sigLogoLabel}>Logo above the signature</span>
                  {settings.signatureLogo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className={styles.sigLogoThumb} src={settings.signatureLogo} alt="Signature logo" />
                  )}
                  <label className={styles.sigLogoPick}>
                    {logoBusy ? 'Uploading…' : settings.signatureLogo ? 'Replace' : 'Upload image'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                      disabled={logoBusy}
                      onChange={event => {
                        const file = event.target.files?.[0]
                        event.target.value = ''
                        if (file) void uploadSignatureLogo(file)
                      }}
                    />
                  </label>
                  {settings.signatureLogo && (
                    <button
                      type="button"
                      className={styles.sigLogoClear}
                      onClick={() => setMailSettings(current => ({ ...current, signatureLogo: '' }))}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <RichEditor
                  html={asRichHtml(signatureBody)}
                  onChange={next =>
                    setMailSettings(current => ({ ...current, signature: next === '<p></p>' ? '' : dropUnreachableImages(next) }))
                  }
                  placeholder="Signature"
                  uploadImage={uploadInlineImage}
                  fonts={(settings.fonts ?? []).map(font => font.name)}
                  fontFaceCss={fontCss}
                  baseFont={defaultFont}
                  onSetDefault={stageDefaultFont}
                />
              </div>
              {logoMsg && <p className={styles.pwBad} role="status">{logoMsg}</p>}
              {signatureBody.trim() && (
                <div className={`${styles.sigPreview} ${sigPreviewOpen ? styles.sigPreviewOpen : ''}`}>
                  <button
                    type="button"
                    className={styles.sigPreviewLabel}
                    onClick={() => setSigPreviewOpen(open => !open)}
                    aria-expanded={sigPreviewOpen}
                  >
                    {ownSignature ? 'Preview' : 'Preview · the default, until you write your own'}
                    <span className={styles.composeSignatureChevron} aria-hidden>{sigPreviewOpen ? '▾' : '▸'}</span>
                  </button>
                  <div className={styles.sigPreviewFold}>
                    {settings.signatureLogo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className={styles.sigPreviewLogo} src={settings.signatureLogo} alt="" />
                    )}
                    <div
                      className={styles.sigPreviewBody}
                      dangerouslySetInnerHTML={{ __html: asRichHtml(signatureBody) }}
                    />
                  </div>
                  <button
                    type="button"
                    className={styles.composeSignatureMore}
                    onClick={() => setSigPreviewOpen(open => !open)}
                    aria-expanded={sigPreviewOpen}
                  >
                    {sigPreviewOpen ? 'Show less' : 'View full signature'}
                  </button>
                </div>
              )}
            </div>
            </>)}
            {isAdmin && signatureTab === 'company' && (
              <div className={styles.settingsField}>
                <span>The signature everyone sends under</span>
                <div className={styles.sigState}>
                  <span className={styles.sigStateText}>
                    Used by anyone who has not written their own. Write
                    {' '}<code className={styles.sigToken}>{'{{name}}'}</code>,{' '}
                    <code className={styles.sigToken}>{'{{email}}'}</code> or{' '}
                    <code className={styles.sigToken}>{'{{mobile}}'}</code> where the person goes.
                  </span>
                  {companySignature.trim() && (
                    <button
                      type="button"
                      className={styles.sigReset}
                      onClick={() => {
                        setCompanySignature('')
                        setCompanySignatureEdited(true)
                      }}
                    >
                      Back to the built-in one
                    </button>
                  )}
                </div>
                <div className={styles.sigStack}>
                  <div className={styles.sigLogoRow}>
                    <span className={styles.sigLogoLabel}>Logo above the signature</span>
                    {companyLogo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className={styles.sigLogoThumb} src={companyLogo} alt="Workspace signature logo" />
                    )}
                    <label className={styles.sigLogoPick}>
                      {logoBusy ? 'Uploading…' : companyLogo ? 'Replace' : 'Upload image'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                        disabled={logoBusy}
                        onChange={event => {
                          const file = event.target.files?.[0]
                          event.target.value = ''
                          if (file) void uploadCompanyLogo(file)
                        }}
                      />
                    </label>
                    {companyLogo && (
                      <button
                        type="button"
                        className={styles.sigLogoClear}
                        onClick={() => {
                          setCompanyLogo('')
                          setCompanySignatureEdited(true)
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <RichEditor
                    html={asRichHtml(companySignature || houseSignature)}
                    onChange={next => {
                      setCompanySignature(next === '<p></p>' ? '' : dropUnreachableImages(next))
                      setCompanySignatureEdited(true)
                    }}
                    placeholder="The signature everyone sends under"
                    uploadImage={uploadInlineImage}
                    fonts={(settings.fonts ?? []).map(font => font.name)}
                    fontFaceCss={fontCss}
                    baseFont={defaultFont}
                    onSetDefault={stageDefaultFont}
                  />
                </div>
                {logoMsg && <p className={styles.pwBad} role="status">{logoMsg}</p>}
                {(companySignature || houseSignature).trim() && (
                  <div className={`${styles.sigPreview} ${sigPreviewOpen ? styles.sigPreviewOpen : ''}`}>
                    <button
                      type="button"
                      className={styles.sigPreviewLabel}
                      onClick={() => setSigPreviewOpen(open => !open)}
                      aria-expanded={sigPreviewOpen}
                    >
                      Preview · as a colleague receives it
                      <span className={styles.composeSignatureChevron} aria-hidden>{sigPreviewOpen ? '▾' : '▸'}</span>
                    </button>
                    <div className={styles.sigPreviewFold}>
                      {companyLogo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className={styles.sigPreviewLogo} src={companyLogo} alt="" />
                      )}
                      <div
                        className={styles.sigPreviewBody}
                        dangerouslySetInnerHTML={{ __html: asRichHtml(companySignature || houseSignature) }}
                      />
                    </div>
                    <button
                      type="button"
                      className={styles.composeSignatureMore}
                      onClick={() => setSigPreviewOpen(open => !open)}
                      aria-expanded={sigPreviewOpen}
                    >
                      {sigPreviewOpen ? 'Show less' : 'View full signature'}
                    </button>
                  </div>
                )}
              </div>
            )}
            </>)}

            {settingsTab === 'mail' && (<>
            <div className={styles.settingsField}>
              <span>Default font for new mail</span>
              <div className={styles.fontAdd}>
                <MailSelect
                  ariaLabel="Default font"
                  prefix={GLYPH.font}
                  value={settings.defaultFont?.family ?? ''}
                  options={[{ value: '', label: 'Arial (standard)', closed: 'Arial' }, ...[...BUILTIN_FONTS, ...(settings.fonts ?? []).map(font => font.name)].filter((font, index, all) => all.indexOf(font) === index).map(font => ({ value: font, label: font }))]}
                  optionStyle={font => (font ? { fontFamily: `'${font}', Arial, sans-serif` } : {})}
                  onChange={family => setMailSettings(current => ({ ...current, defaultFont: { ...(current.defaultFont ?? EMPTY_FONT), family } }))}
                />
                <MailSelect
                  ariaLabel="Default size"
                  prefix={GLYPH.size}
                  editable
                  placeholder="15"
                  value={settings.defaultFont?.size ?? ''}
                  options={[{ value: '', label: '15 (standard)', closed: '15' }, ...FONT_SIZES.map(size => ({ value: size, label: size.replace('px', '') }))]}
                  onChange={raw => {
                    const size = /^\d+(\.\d+)?$/.test(raw) ? `${raw}px` : raw
                    if (size && !/^\d+(\.\d+)?(px|pt|em|rem|%)$/.test(size)) return
                    setMailSettings(current => ({ ...current, defaultFont: { ...(current.defaultFont ?? EMPTY_FONT), size } }))
                  }}
                />
              </div>
              <p className={styles.settingsNote}>Applied to everything you write; a font or size picked in the editor still wins for that text.</p>
            </div>
            <div className={styles.settingsField}>
              <span>Line spacing</span>
              <div className={styles.fontAdd}>
                <MailSelect
                  ariaLabel="Line spacing"
                  prefix={GLYPH.spacing}
                  editable
                  placeholder={String(DEFAULT_LINE_SPACING)}
                  value={settings.defaultFont?.lineSpacing ? String(settings.defaultFont.lineSpacing) : ''}
                  options={[
                    { value: '', label: `${DEFAULT_LINE_SPACING} (standard)`, closed: String(DEFAULT_LINE_SPACING) },
                    ...LINE_SPACINGS.filter(spacing => spacing !== DEFAULT_LINE_SPACING).map(spacing => ({ value: String(spacing), label: String(spacing) })),
                  ]}
                  onChange={raw => {
                    const spacing = parseFloat(raw)
                    if (raw.trim() === '' || raw.startsWith(`${DEFAULT_LINE_SPACING} (`)) {
                      setMailSettings(current => ({ ...current, defaultFont: { ...(current.defaultFont ?? EMPTY_FONT), lineSpacing: undefined } }))
                      return
                    }
                    if (!(Number.isFinite(spacing) && spacing >= 0.8 && spacing <= 3)) return
                    setMailSettings(current => ({ ...current, defaultFont: { ...(current.defaultFont ?? EMPTY_FONT), lineSpacing: spacing } }))
                  }}
                />
              </div>
              <p className={styles.settingsNote}>The space between lines and paragraphs in everything you write, in the editor and as recipients see it. 1 is single, 2 is double. The Spacing control in the editor overrides it for the paragraphs you pick.</p>
            </div>
            <div className={styles.settingsField}>
              <span>Fonts</span>
              <p className={styles.settingsNote}>
                Fonts added here appear in the composer’s font menu. Recipients see them where their mail app loads web fonts; elsewhere the nearest standard font is used.
              </p>
              {(settings.fonts ?? []).map(font => (
                <div key={font.name} className={styles.fontRow}>
                  <span style={{ fontFamily: `'${font.name}', Arial, sans-serif` }}>{font.name}</span>
                  <span className={styles.fontRowHint}>{font.url ? 'uploaded file' : 'by name'}</span>
                  <button
                    type="button"
                    className={styles.attachTrayClear}
                    onClick={() => setMailSettings(current => ({ ...current, fonts: (current.fonts ?? []).filter(entry => entry.name !== font.name) }))}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className={styles.fontAdd}>
                <input
                  className={styles.fontInput}
                  value={fontName}
                  onChange={event => setFontName(event.target.value)}
                  placeholder="Font name, e.g. Poppins"
                  aria-label="Font name"
                />
                <button type="button" className={styles.sendBtn} disabled={!fontName.trim()} onClick={() => { addFont({ name: fontName.trim(), url: '' }); setFontName('') }}>
                  Add by name
                </button>
                <label className={styles.fontUpload}>
                  {fontBusy ? 'Uploading…' : 'Upload font file'}
                  <input
                    type="file"
                    accept=".woff2,.woff,.ttf,.otf"
                    hidden
                    disabled={fontBusy}
                    onChange={event => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void uploadFont(file)
                    }}
                  />
                </label>
              </div>
              {fontMsg && <p className={styles.pwBad} role="status">{fontMsg}</p>}
            </div>
            <label className={styles.settingsToggle}>
              <input
                type="checkbox"
                checked={settings.replyAllDefault}
                onChange={event => setMailSettings(current => ({ ...current, replyAllDefault: event.target.checked }))}
              />
              <span>Reply to everyone in the conversation by default. With this off, a reply goes to the sender and a separate Reply all sits beside it.</span>
            </label>
            <label className={styles.settingsToggle}>
              <input
                type="checkbox"
                checked={Boolean(settings.subjectPrefixes)}
                onChange={event => setMailSettings(current => ({ ...current, subjectPrefixes: event.target.checked }))}
              />
              <span>Start the subject of a reply with &ldquo;Re:&rdquo; and of a forward with &ldquo;Fwd:&rdquo;. With this off, the subject stays as it was.</span>
            </label>
            <label className={styles.settingsToggle}>
              <input
                type="checkbox"
                checked={Boolean(settings.keyboardShortcuts)}
                onChange={event => setMailSettings(current => ({ ...current, keyboardShortcuts: event.target.checked }))}
              />
              <span>
                Keyboard shortcuts, as in Gmail: c to compose, e to archive, g then i for the Inbox, and more. Press ? to see them
                all. Esc, the arrow keys, ⌘ Enter, ⌘ Z and ⌘ A work either way.
              </span>
            </label>
            <div className={styles.settingsField}>
              <span>People</span>
              <div className={styles.themeRow}>
                {([
                  [true, 'Names'],
                  [false, 'Addresses'],
                ] as Array<[boolean, string]>).map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    className={`${styles.themeChip} ${(settings.showNames?.everywhere ?? false) === value ? styles.themeChipOn : ''}`}
                    onClick={() => setMailSettings(current => ({ ...current, showNames: { everywhere: value } }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className={styles.settingsNote}>
                Whether lists, conversations and a sent message&rsquo;s activity show people by name or by email address. A name is used
                when the mailbox knows one. Details always shows the full address.
              </p>
              <span className={styles.tickerGroupName}>Names in these folders</span>
              <div className={styles.themeRow}>
                {(['inbox', 'starred', 'snoozed', 'sent', 'scheduled', 'drafts', 'archived', 'spam', 'trash'] as Folder[]).map(key => {
                  const shown = namesShownIn(settings.showNames, key)
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={shown}
                      className={`${styles.themeChip} ${shown ? styles.themeChipOn : ''}`}
                      onClick={() =>
                        setMailSettings(current => ({
                          ...current,
                          showNames: {
                            everywhere: current.showNames?.everywhere ?? false,
                            folders: { ...current.showNames?.folders, [key]: !shown },
                          },
                        }))
                      }
                    >
                      {folderTitles[key]}
                    </button>
                  )
                })}
              </div>
            </div>
            <label className={styles.settingsToggle}>
              <input
                type="checkbox"
                checked={settings.confirmSend}
                onChange={event => setMailSettings(current => ({ ...current, confirmSend: event.target.checked }))}
              />
              <span>Ask me to confirm before a message goes out</span>
            </label>
            <label className={styles.settingsToggle}>
              <input
                type="checkbox"
                checked={settings.showRemoteImages}
                onChange={event => setMailSettings(current => ({ ...current, showRemoteImages: event.target.checked }))}
              />
              <span>Load images in messages automatically</span>
            </label>
            <p className={styles.settingsProse}>
              Images are held back by default, because loading one tells the sender you opened the message.
            </p>
            </>)}

            {settingsTab === 'notifications' && (<>
              <label className={styles.settingsToggle}>
                <input
                  type="checkbox"
                  checked={settings.notifications}
                  onChange={event =>
                    setMailSettings(current => ({
                      ...current,
                      notifications: event.target.checked,
                      // Turning it off clears the address rather than leaving a forwarding
                      // target sitting in the settings unused.
                      notifyEmail: event.target.checked ? current.notifyEmail : '',
                    }))
                  }
                />
                <span>Email me when new mail arrives</span>
              </label>
              {settings.notifications && (
                <label className={styles.settingsField}>
                  <span>Send those alerts to</span>
                  <input
                    type="email"
                    value={settings.notifyEmail}
                    placeholder="you@somewhere-else.com"
                    onChange={event => setMailSettings(current => ({ ...current, notifyEmail: event.target.value }))}
                  />
                  <p className={styles.settingsProse}>
                    Use an address you read somewhere else. An alert sent to this mailbox would
                    only arrive once you had already looked.
                  </p>
                  {settings.notifyEmail && !EMAIL_SHAPE.test(settings.notifyEmail) && (
                    <p className={styles.pwBad}>That does not look like an email address.</p>
                  )}
                </label>
              )}
            <label className={styles.settingsToggle}>
              <input
                type="checkbox"
                checked={settings.desktopNotifications}
                disabled={notifyPermission === 'unsupported'}
                onChange={async event => {
                  const wanted = event.target.checked
                  if (wanted && notifyPermission !== 'granted') {
                    const result = await requestNotifyPermission()
                    if (result !== 'granted') return
                  }
                  if (wanted) void subscribePush(apiHeaders())
                  else void unsubscribePush(apiHeaders())
                  setMailSettings(current => ({ ...current, desktopNotifications: wanted }))
                }}
              />
              <span>Show a desktop notification for new mail</span>
            </label>
            <p className={styles.settingsNote}>
              {notifyPermission === 'unsupported'
                ? 'This browser does not support notifications.'
                : notifyPermission === 'denied'
                  ? 'Notifications are blocked for this site — allow them in your browser settings first.'
                  : notifyPermission === 'granted'
                    ? 'Allowed. Notifications appear only while the tab is in the background.'
                    : 'Your browser will ask permission the first time you switch this on.'}
            </p>
            </>)}

            {settingsTab === 'people' && (
            <>
            <p className={styles.settingsNote}>
              Invite colleagues, give them a mailbox on the domain, and choose what they can see.
            </p>

          <div className={styles.accessorInvite}>
            <div className={styles.accessorInviteRow}>
              <input
                className={`${styles.accessorInput} ${accessorsBad ? styles.fieldBad : ''}`}
                type="email"
                aria-invalid={accessorsBad}
                placeholder="name@email.com"
                value={inviteEmail}
                onChange={event => { setInviteEmail(event.target.value); setAccessorsBad(false) }}
              />
              <input
                className={styles.accessorInput}
                placeholder="Name (optional)"
                value={inviteName}
                onChange={event => setInviteName(event.target.value)}
              />
              <MailSelect
                value={inviteRole}
                options={ROLE_OPTIONS}
                ariaLabel="Invite role"
                buttonClassName={styles.accessorRoleBtn}
                onChange={value => setInviteRole(value as 'admin' | 'member')}
              />
            </div>
            <div className={styles.accessorInviteFooter}>
              <div className={styles.mailboxInputWrap}>
                <input
                  type="text"
                  placeholder="Choose a mailbox"
                  aria-label="Mailbox name"
                  value={inviteHandle}
                  onChange={event => setInviteHandle(event.target.value)}
                />
                {addressDomains.length > 1 ? (
                  <MailSelect
                    buttonClassName={styles.mailboxDomainSelect}
                    ariaLabel="Mail domain"
                    value={inviteDomain}
                    onChange={setInviteDomain}
                    options={addressDomains.map(domain => ({ value: domain, label: `@${domain}` }))}
                  />
                ) : (
                  <span className={styles.mailboxDomain}>@{addressDomain}</span>
                )}
              </div>
              <button className={styles.sendBtn} disabled={inviteBusy} onClick={inviteAccessor} type="button">
                {inviteBusy ? 'Sending…' : 'Send invite'}
              </button>
            </div>
            <p className={styles.accessorHint}>
              They&apos;ll get an email to set their password. Members see only their own mail; admins see every mailbox.
              Leave the mailbox blank to derive one from their name.
            </p>
            {accessorsMsg && (
              <p className={`${styles.accessorMsg} ${accessorsBad ? styles.msgBad : ''}`} role={accessorsBad ? 'alert' : undefined}>
                {accessorsMsg}
              </p>
            )}
          </div>

          <PeopleList
            people={accessors}
            me={account?.email ?? null}
            defaultDomain={addressDomain}
            domains={addressDomains}
            rename={{
              target: renameTarget,
              handle: renameHandle,
              domain: renameDomain,
              start: person => {
                setRenameTarget(person.email)
                setRenameHandle((person.address ?? '').split('@')[0])
                setRenameDomain((person.address ?? '').split('@')[1] || addressDomain)
              },
              cancel: () => setRenameTarget(null),
              setHandle: setRenameHandle,
              setDomain: setRenameDomain,
              save: saveMailboxName,
            }}
            password={{
              target: adminPassword,
              toggle: target => setAdminPassword(current => (current?.email === target ? null : { email: target, value: '' })),
              set: (target, value) => setAdminPassword({ email: target, value }),
              save: () => void saveAdminPassword(),
              cancel: () => setAdminPassword(null),
            }}
            onRole={changeAccessorRole}
            onResetLink={mintResetLink}
            onTwoStepOff={turnOffTwoStepFor}
            onRemove={removeAccessor}
            onCopied={address => {
              setAccessorsBad(false)
              setAccessorsMsg(`${address} copied.`)
            }}
          />
            </>
            )}

            {settingsTab === 'blocked' && (<>
            <p className={styles.settingsNote}>
              Mail to these addresses is stopped unless its writer chooses Send anyway for that one email. One lands here by itself when mail to it bounces for good or its
              owner marks our mail as spam, so a dead address cannot hurt how the rest of our mail is delivered.
              {isAdmin ? ' Unblock one once you know it works again.' : ' Ask an admin to unblock one that works again.'}
            </p>
            {isAdmin && (
              <form
                className={styles.accessorInviteRow}
                onSubmit={event => {
                  event.preventDefault()
                  if (blockInput.trim()) void changeBlocked('POST', blockInput)
                }}
              >
                <input
                  className={styles.accessorInput}
                  type="email"
                  placeholder="address@example.com"
                  aria-label="Address to block"
                  value={blockInput}
                  onChange={event => setBlockInput(event.target.value)}
                />
                <button className={styles.sendBtn} type="submit" disabled={!blockInput.trim()}>Block</button>
              </form>
            )}
            {blockMsg && (
              <p className={`${styles.accessorMsg} ${blockMsg.bad ? styles.msgBad : ''}`} role={blockMsg.bad ? 'alert' : undefined}>{blockMsg.text}</p>
            )}
            {blockedList.length === 0 ? (
              <EmptyState compact icon={ICONS.shield} title="Nothing is blocked" body="Addresses that bounce, report our mail as spam or are blocked by an admin are listed here." />
            ) : (
              <ul className={styles.accessorList}>
                {blockedList.map(entry => (
                  <li key={entry.address} className={styles.accessorItem}>
                    <div className={styles.accessorMeta}>
                      <strong>{entry.address}</strong>
                      <span className={styles.accessorSub}>{blockedReason(entry)}</span>
                      {entry.detail && <span className={styles.accessorSub}>{entry.detail}</span>}
                    </div>
                    {isAdmin && (
                      <button className={styles.mailboxTag} type="button" onClick={() => void changeBlocked('DELETE', entry.address)}>
                        Unblock
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            </>)}
            {settingsTab === 'app' && (<>
            <div className={styles.settingsField}>
              <span>Install {CLIENT_BRAND.name} Mail</span>
              <p className={styles.settingsNote}>
                {installed
                  ? 'Installed. Launch it from your dock, home screen or app list.'
                  : canInstall
                    ? 'Install it as an app so it opens in its own window and can show notifications.'
                    : ios
                      ? 'Three taps, and it lives on your Home Screen like any other app.'
                      : 'Your browser handles this from its own menu — look for Install or Add to Home Screen.'}
              </p>
              {!installed && canInstall && (
                <button type="button" className={styles.sendBtn} onClick={install}>
                  {ICONS.install} Install app
                </button>
              )}
              {!installed && !canInstall && ios && <InstallGuide browser={ios} appName={CLIENT_BRAND.name} />}
            </div>
            <div className={styles.settingsField}>
              <span>Signed in as</span>
              <p className={styles.settingsNote}>{account?.address || email || 'Not signed in'}</p>
              <button type="button" className={styles.themeReset} onClick={signOut}>
                Sign out
              </button>
            </div>
            <div className={styles.settingsField}>
              <span>Build</span>
              <p className={styles.settingsNote}>
                Version {APP_VERSION || 'unknown'}{BUILD_NUMBER ? ` · build ${BUILD_NUMBER}` : ''}{BUILD_SHA ? ` · commit ${BUILD_SHA}` : ''} · built {builtAt()}
              </p>
            </div>
            </>)}
              </div>
            </div>

            <div className={styles.settingsFoot}>
              <span className={styles.settingsHint}>Saved per account</span>
              <button
                className={styles.sendBtn}
                onClick={closeSettings}
                type="button"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {filesOpen && (
        <div className={styles.settingsScrim} onClick={() => setFilesOpen(false)}>
          <div className={`${styles.settingsCard} ${styles.filesCard}`} onClick={event => event.stopPropagation()}>
            <div className={styles.settingsHead}>
              <h2>Files</h2>
              <button className={styles.iconBtn} onClick={() => setFilesOpen(false)} aria-label="Close">
                {ICONS.close}
              </button>
            </div>

            {shareDraft ? (
              <div className={styles.shareForm}>
                <div className={styles.settingsField}>
                  <span>Share outside the workspace</span>
                  <p className={styles.settingsNote}>{shareDraft.filename} · {formatSize(shareDraft.size)}</p>
                </div>
                {shareResult ? (
                  <>
                    <div className={styles.settingsField}>
                      <span>Link</span>
                      <div className={styles.shareLinkRow}>
                        <input readOnly value={shareResult} onFocus={event => event.currentTarget.select()} />
                        <button type="button" className={styles.sendBtn} onClick={() => copyText(shareResult)}>Copy</button>
                        <button type="button" className={styles.attachAction} onClick={() => window.open(shareResult, '_blank', 'noopener')}>Test</button>
                      </div>
                    </div>
                    <div className={styles.settingsFoot}>
                      <span className={styles.settingsHint}>{filesMsg || linkTerms(shareLink) || 'Anyone with the link can open it until it expires.'}</span>
                      <button type="button" className={styles.themeReset} onClick={() => setShareDraft(null)}>Done</button>
                    </div>
                  </>
                ) : (
                  <>
                    <LinkSettings filename={shareDraft.filename} value={shareLink} onChange={setShareLink} />
                    {filesMsg && <p className={styles.accessorMsg}>{filesMsg}</p>}
                    <div className={styles.settingsFoot}>
                      <button type="button" className={styles.themeReset} onClick={() => setShareDraft(null)}>Cancel</button>
                      <button type="button" className={styles.sendBtn} disabled={shareBusy} onClick={createShareLink}>
                        {shareBusy ? 'Creating…' : 'Create link'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className={styles.settingsField}>
                  <span>Shared links</span>
                  {sharesLoading && shares.length === 0 ? (
                    <ul className={styles.filesList} aria-busy="true">
                      {[0, 1, 2, 3].map(row => (
                        <li key={row} className={`${styles.filesRow} ${styles.filesRowSkeleton}`}>
                          <span className={styles.filesSkeletonIcon} />
                          <span className={styles.filesSkeletonLines}><span /><span /></span>
                        </li>
                      ))}
                    </ul>
                  ) : shares.length === 0 ? (
                    <EmptyState compact icon={ICONS.copy} title="Nothing shared yet" body="Pick an attachment below and choose Share to make a link." />
                  ) : (
                    <ul className={styles.filesList}>
                      {shares.map(share => {
                        const expired = Boolean(share.expiresAt && new Date(share.expiresAt) < new Date())
                        const gate = shareGate(share)
                        const dead = gate.state === 'gone'
                        const status = share.revoked
                          ? 'revoked'
                          : expired
                            ? 'expired'
                            : dead
                              ? 'limit reached'
                              : [
                                  gate.state === 'pending' && share.availableAt ? `opens ${new Date(share.availableAt).toLocaleString()}` : '',
                                  share.expiresAt ? `expires ${new Date(share.expiresAt).toLocaleDateString()}` : 'never expires',
                                ].filter(Boolean).join(' · ')
                        return (
                          <li key={share.id} className={`${styles.filesRow} ${dead ? styles.filesRowDead : ''}`}>
                            <span className={styles.filesIcon}>{ICONS.file}</span>
                            <span className={styles.filesMeta}>
                              <span className={styles.filesName}>{share.filename}</span>
                              <span className={styles.filesSub}>
                                {formatSize(share.size)}
                                {share.access !== 'view' && <> · {share.downloads}{share.maxDownloads != null ? ` / ${share.maxDownloads}` : ''} download{share.maxDownloads == null && share.downloads === 1 ? '' : 's'}</>}
                                {share.access !== 'download' && <> · {share.views}{share.maxViews != null ? ` / ${share.maxViews}` : ''} view{share.maxViews == null && share.views === 1 ? '' : 's'}</>}
                                {share.access === 'view' ? ' · view only' : ''}
                                {share.hasPassword ? ' · password' : ''} · {status}
                              </span>
                            </span>
                            {!dead && (
                              <span className={styles.filesActions}>
                                <button type="button" className={styles.attachAction} onClick={() => copyText(`${window.location.origin}/share/${share.id}`)}>Copy link</button>
                                <button type="button" className={styles.attachAction} onClick={() => window.open(`${window.location.origin}/share/${share.id}`, '_blank', 'noopener')}>Test</button>
                                <button
                                  type="button"
                                  className={styles.attachAction}
                                  onClick={() =>
                                    setLinkEdit({ kind: 'share', id: share.id, filename: share.filename, value: linkSettingsFromShare(share), busy: false, error: '', note: '' })
                                  }
                                >
                                  Settings
                                </button>
                                <button type="button" className={styles.attachAction} onClick={() => changeSharePassword(share.id)}>
                                  {share.hasPassword ? 'Change password' : 'Add password'}
                                </button>
                                <button type="button" className={styles.attachAction} onClick={() => revokeShareLink(share.id)}>Revoke</button>
                              </span>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>

                <div className={styles.settingsField}>
                  <span>Attachments</span>
                  {libraryLoading && libraryFiles.length === 0 ? (
                    <ul className={styles.filesList} aria-busy="true">
                      {[0, 1, 2, 3].map(row => (
                        <li key={row} className={`${styles.filesRow} ${styles.filesRowSkeleton}`}>
                          <span className={styles.filesSkeletonIcon} />
                          <span className={styles.filesSkeletonLines}><span /><span /></span>
                        </li>
                      ))}
                    </ul>
                  ) : libraryFiles.length === 0 ? (
                    <EmptyState compact icon={ICONS.file} title="No files yet" body="Files arriving on mail, or imported from an archive, appear here." />
                  ) : (
                    <ul className={styles.filesList}>
                      {libraryFiles.map(file => (
                        <li key={`${file.messageId}:${file.filename}`} className={styles.filesRow}>
                          <span className={styles.filesIcon}>{ICONS.file}</span>
                          <span className={styles.filesMeta}>
                            <span className={styles.filesName}>{file.filename}</span>
                            <span className={styles.filesSub}>
                              {formatSize(file.size)} · {file.sent ? 'sent' : `from ${file.from}`} · {file.subject || '(no subject)'}
                            </span>
                          </span>
                          <span className={styles.filesActions}>
                            <a className={styles.attachAction} href={file.url} target="_blank" rel="noopener noreferrer">Download</a>
                            {!file.sent && (
                              <button type="button" className={styles.attachAction} onClick={() => openShareDialog(file)}>Share</button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {filesMsg && <p className={styles.settingsNote}>{filesMsg}</p>}
              </>
            )}
          </div>
        </div>
      )}


      {linkEdit && (
        <div className={styles.confirmScrim} onClick={() => !linkEdit.busy && setLinkEdit(null)}>
          <div
            className={`${styles.confirmCard} ${styles.linkCard}`}
            role="dialog"
            aria-modal="true"
            aria-label="Link settings"
            onClick={event => event.stopPropagation()}
          >
            <p className={styles.confirmTitle}>Link settings</p>
            <div className={styles.confirmBody}>{linkEdit.filename}</div>
            <div className={styles.linkFields}>
              {linkEdit.kind === 'attachment' && !linkEdit.big && (
                <label className={styles.settingsToggle}>
                  <input
                    type="checkbox"
                    checked={linkEdit.asLink}
                    onChange={event => setLinkEdit(current => (current?.kind === 'attachment' ? { ...current, asLink: event.target.checked } : current))}
                  />
                  <span>Send as a protected link instead of an attachment</span>
                </label>
              )}
              {(linkEdit.kind === 'share' || linkEdit.asLink) && (
                <LinkSettings
                  filename={linkEdit.filename}
                  value={linkEdit.value}
                  showPassword={linkEdit.kind === 'attachment'}
                  onChange={value => setLinkEdit(current => (current ? { ...current, value } : current))}
                />
              )}
              {linkEditUrl && (
                <div className={styles.settingsField}>
                  <span>Link</span>
                  <div className={styles.shareLinkRow}>
                    <input readOnly value={linkEditUrl} onFocus={event => event.currentTarget.select()} />
                    <button
                      type="button"
                      className={styles.attachAction}
                      onClick={() =>
                        navigator.clipboard
                          .writeText(linkEditUrl)
                          .then(() => setLinkEdit(current => (current ? { ...current, note: 'Link copied.' } : current)))
                          .catch(() => setLinkEdit(current => (current ? { ...current, note: 'Copy did not work. Select the link and copy it.' } : current)))
                      }
                    >
                      Copy
                    </button>
                    <button type="button" className={styles.attachAction} onClick={() => window.open(linkEditUrl, '_blank', 'noopener')}>
                      Test
                    </button>
                  </div>
                  <p className={styles.settingsNote}>
                    {linkEdit.note || 'Testing opens it as a recipient would, without using up a view or download. Save first to test changed settings.'}
                  </p>
                </div>
              )}
              {linkEdit.error && <p className={styles.accessorMsg} role="alert">{linkEdit.error}</p>}
            </div>
            <div className={styles.confirmActions}>
              <button type="button" className={styles.confirmCancel} disabled={linkEdit.busy} onClick={() => setLinkEdit(null)}>
                Cancel
              </button>
              <button type="button" className={styles.confirmGo} disabled={linkEdit.busy} onClick={saveLinkEdit}>
                {linkEdit.busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {undo && (
        <div className={styles.sendingCard} role="status">
          <div className={styles.sendingHead}>
            {renderSendNow(undo.id, <>Sending <span className={styles.toastCount}>{formatCountdown(undo.sendAt - now)}</span></>, styles.sendingCountdown)}
            <button className={styles.toastUndo} onClick={undoSend} type="button">
              Undo
            </button>
          </div>
          <span className={styles.sendingPreview}>
            {[undo.snapshot.to.map(parseAddress).join(', '), undo.snapshot.subject || '(no subject)'].filter(Boolean).join(' · ')}
          </span>
        </div>
      )}
      {sentFlash && !undo && !lastUndo?.toast && (
        <div className={styles.toast}>
          <span className={sentFlash === 'Sent' ? styles.toastOk : ''}>{sentFlash}</span>
        </div>
      )}
      {lastUndo?.toast && !undo && (
        <div className={styles.toast} role="status">
          <span>{lastUndo.label}</span>
          <button className={styles.toastUndo} onClick={runUndo} type="button">
            Undo
          </button>
        </div>
      )}
      {shortcutsOpen && (
        <div className={styles.shortcutsBackdrop} onClick={() => setShortcutsOpen(false)}>
          <div
            className={styles.shortcutsSheet}
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            onClick={event => event.stopPropagation()}
          >
            <div className={styles.shortcutsHead}>
              <h2>Keyboard shortcuts</h2>
              <button type="button" className={styles.iconBtn} aria-label="Close" onClick={() => setShortcutsOpen(false)}>
                ×
              </button>
            </div>
            {!settings.keyboardShortcuts && (
              <p className={styles.shortcutsOff}>
                Letter shortcuts are off. Turn them on in Settings, Mail. Esc, the arrow keys, {modKey} Enter, {modKey} Z and {modKey} A work either way.
              </p>
            )}
            <div className={styles.shortcutsGroups}>
              {SHORTCUT_SHEET.map(group => (
                <section key={group.title} className={styles.shortcutsGroup}>
                  <h3>{group.title}</h3>
                  <dl>
                    {group.rows.map(row => (
                      <div key={row.label} className={styles.shortcutsRow}>
                        <dt>{row.label}</dt>
                        <dd>
                          {row.keys.map(keys => (
                            <kbd key={keys}>{keys.replaceAll('⌘', modKey)}</kbd>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
