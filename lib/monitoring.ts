import type { Breadcrumb, ErrorEvent, NodeOptions } from '@sentry/nextjs'
import type { CaptureResult, PostHogConfig } from 'posthog-js'

export const TRACES_SAMPLE_RATE = 0.05

export const DATA_COLLECTION: NodeOptions['dataCollection'] = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
}

export const MONITORING_ENV_KEYS = ['SENTRY_DSN', 'POSTHOG_KEY'] as const
export type MonitoringKey = (typeof MONITORING_ENV_KEYS)[number]

const SECRET_NAME = /authorization|cookie|token|password|passcode|secret|otp|code|pin|session|signature|key/i

export const withoutQuery = (url: string) => url.split(/[?#]/)[0]

const LOCAL_HOST = /^(localhost|\[::1\]|0\.0\.0\.0|(127|10)(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$|\.(localhost|local|test)$/i

export const isLocalHost = (hostname: string): boolean => LOCAL_HOST.test(hostname)

function scrubRecord(record: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!record) return record
  return Object.fromEntries(Object.entries(record).map(([name, value]) => [name, SECRET_NAME.test(name) ? '[scrubbed]' : value]))
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.user
  if (event.request) {
    delete event.request.cookies
    delete event.request.data
    delete event.request.query_string
    if (event.request.url) event.request.url = withoutQuery(event.request.url)
    event.request.headers = scrubRecord(event.request.headers) as Record<string, string> | undefined
  }
  event.extra = scrubRecord(event.extra)
  event.breadcrumbs = event.breadcrumbs?.map(scrubBreadcrumb).filter((crumb): crumb is Breadcrumb => crumb !== null)
  return event
}

export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === 'console') return null
  if (!breadcrumb.data) return breadcrumb
  const data = scrubRecord({ ...breadcrumb.data }) ?? {}
  for (const field of ['url', 'from', 'to']) {
    if (typeof data[field] === 'string') data[field] = withoutQuery(data[field] as string)
  }
  return { ...breadcrumb, data }
}

const POSTHOG_HOST = 'https://us.i.posthog.com'
const FULL_LINK = /https?:\/\/[^\s"'<>]+/g
const EMAIL = /[\w.+-]{1,64}(@|%40)[\w-]{1,63}(\.[\w-]{1,63})+/g
const SHARE_PATH = /(\/share\/)[^/\s?#"'<>]+/g

export function scrubText(text: string): string {
  const linkless = /^\/\S*$/.test(text) ? withoutQuery(text) : text.replace(FULL_LINK, withoutQuery)
  return linkless.replace(SHARE_PATH, '$1[link]').replace(EMAIL, '[email]')
}

function scrubValue(value: unknown): unknown {
  if (typeof value === 'string') return scrubText(value)
  if (Array.isArray(value)) return value.map(scrubValue)
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, scrubValue(entry)]))
  }
  return value
}

export function scrubAnalyticsEvent(event: CaptureResult | null, tenant: string): CaptureResult | null {
  if (!event) return null
  const labels = { product: 'vela-mail', surface: 'web', tenant }
  if (event.event === '$snapshot') return { ...event, properties: { ...event.properties, ...labels } }
  const scrubbed = scrubValue({ properties: event.properties, $set: event.$set, $set_once: event.$set_once }) as Partial<CaptureResult>
  return { ...event, ...scrubbed, properties: { ...scrubbed.properties, ...labels } }
}

export const analyticsOptions = (tenant: string): Partial<PostHogConfig> => ({
  api_host: POSTHOG_HOST,
  person_profiles: 'identified_only',
  persistence: 'localStorage',
  autocapture: false,
  capture_pageview: true,
  disable_surveys: true,
  advanced_disable_feature_flags: true,
  before_send: event => scrubAnalyticsEvent(event, tenant),
  session_recording: {
    maskAllInputs: true,
    maskTextSelector: '*',
    blockSelector: 'img, iframe, video, canvas, svg image',
    maskAttributeFn: (_name, value) => (typeof value === 'string' ? scrubText(value) : value),
    maskCapturedNetworkRequestFn: request => ({ ...request, name: request.name && scrubText(request.name) }),
  },
})
