import assert from 'node:assert/strict'
import test from 'node:test'
import type { ErrorEvent } from '@sentry/nextjs'
import type { CaptureResult } from 'posthog-js'
import { analyticsOptions, isLocalHost, scrubAnalyticsEvent, scrubBreadcrumb, scrubEvent } from './monitoring.ts'

test('error reports carry no cookies, bodies, reset tokens or auth headers', () => {
  const event = scrubEvent({
    type: undefined,
    user: { email: 'ada@example.com' },
    request: {
      url: 'https://mail.example.com/mail/reset?token=secret-reset',
      query_string: 'token=secret-reset',
      cookies: { mp_mail_session: 'abc' },
      data: { password: 'hunter2' },
      headers: { authorization: 'Bearer vm_x', cookie: 'mp_mail_session=abc', 'user-agent': 'probe' },
    },
    extra: { otpCode: '123456', folder: 'inbox' },
    breadcrumbs: [
      { category: 'console', message: 'Subject: payroll' },
      { category: 'fetch', data: { url: '/api/mail/reset?token=secret-reset', method: 'POST' } },
    ],
  } as ErrorEvent)

  const sent = JSON.stringify(event)
  for (const secret of ['secret-reset', 'hunter2', 'abc', 'vm_x', '123456', 'ada@example.com', 'payroll']) {
    assert.ok(!sent.includes(secret), `${secret} is scrubbed`)
  }
  assert.equal(event.request?.url, 'https://mail.example.com/mail/reset')
  assert.equal(event.request?.headers?.['user-agent'], 'probe')
  assert.equal(event.extra?.folder, 'inbox')
  assert.equal(event.breadcrumbs?.length, 1)
})

test('navigation breadcrumbs keep the page but drop its query', () => {
  const crumb = scrubBreadcrumb({ category: 'navigation', data: { from: '/mail?x=1', to: '/mail/reset?token=t' } })
  assert.deepEqual(crumb?.data, { from: '/mail', to: '/mail/reset' })
})

test('a mailbox served from this machine reports nothing, a deployed one does', () => {
  for (const hostname of ['localhost', '127.0.0.1', '[::1]', '0.0.0.0', '192.168.100.68', '10.0.2.2', '172.20.1.5', 'mail.localhost', 'macbook.local', 'vela.test']) assert.equal(isLocalHost(hostname), true, hostname)
  for (const hostname of ['mail.novacraft.africa', 'localhost.example.com', 'mail.testing.africa', '172.32.0.1', '46.224.216.142']) assert.equal(isLocalHost(hostname), false, hostname)
})

const RESET_LINK = 'https://mail.example.com/mail/reset?token=secret-reset&email=ada%40example.com#secret-hash'
const SHARE_LINK = 'https://mail.example.com/share/secret-share'
const PRIVATE_WORDS = ['secret-reset', 'secret-hash', 'secret-share', 'ada@example.com', 'ada%40example.com']

const holdsNothingPrivate = (sent: unknown) => {
  for (const word of PRIVATE_WORDS) assert.ok(!JSON.stringify(sent).includes(word), `${word} is removed`)
}

test('usage events carry no link tokens or emails, wherever they sit, and always name the product', () => {
  const event = scrubAnalyticsEvent(
    {
      uuid: 'one',
      event: '$pageview',
      properties: {
        $current_url: RESET_LINK,
        $pathname: '/share/secret-share',
        $session_entry_url: SHARE_LINK,
        $web_vitals_LCP_event: { $current_url: RESET_LINK, value: 12 },
        $elements: [{ $el_text: 'Remove ada@example.com', attr__href: '/mail/reset?token=secret-reset' }],
      },
      $set_once: { $initial_current_url: RESET_LINK },
    } as unknown as CaptureResult,
    'acme',
  )

  holdsNothingPrivate(event)
  assert.equal(event?.properties.$current_url, 'https://mail.example.com/mail/reset')
  assert.equal(event?.properties.$pathname, '/share/[link]')
  assert.equal(event?.properties.$web_vitals_LCP_event.value, 12)
  assert.deepEqual([event?.properties.product, event?.properties.surface, event?.properties.tenant], ['vela-mail', 'web', 'acme'])
})

test('recordings mask addresses and attributes, and the flags request stays off', () => {
  const options = analyticsOptions('acme')
  holdsNothingPrivate(options.session_recording?.maskCapturedNetworkRequestFn?.({ name: RESET_LINK } as never))
  holdsNothingPrivate(options.session_recording?.maskAttributeFn?.('aria-label', 'Remove ada@example.com', {} as never))
  assert.equal(options.advanced_disable_feature_flags, true)
})
