import { NextResponse } from 'next/server'
import { BRAND } from './brand'
import { DEFAULT_SWITCHES, NOTICE_HEADER, readSwitches, type Switches } from './notice'

const FRESH_MS = 15_000
const STALE_MS = 60_000
const TIMEOUT_MS = 2_000
const RETRY_AFTER_SECONDS = 30

let held: { switches: Switches; at: number } | null = null
let pending: Promise<Switches> | null = null

function switchesUrl(): string | null {
  const direct = process.env.VELA_SWITCHES_URL?.trim()
  if (direct) return direct
  const origin = (process.env.VELA_API_URL ?? '').trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '')
  return origin ? `${origin}/api/platform/vela-mail/switches` : null
}

async function load(): Promise<Switches> {
  const url = switchesUrl()
  if (!url) return DEFAULT_SWITCHES
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } })
    if (!response.ok) return DEFAULT_SWITCHES
    return readSwitches(await response.json(), new URL(BRAND.publicUrl).host) ?? DEFAULT_SWITCHES
  } catch {
    return DEFAULT_SWITCHES
  }
}

function refresh(): Promise<Switches> {
  pending ??= load().then(switches => {
    held = { switches, at: Date.now() }
    pending = null
    return switches
  })
  return pending
}

export async function currentSwitches(): Promise<Switches> {
  const age = held ? Date.now() - held.at : Infinity
  if (!held || age >= STALE_MS) return refresh()
  if (age >= FRESH_MS) void refresh()
  return held.switches
}

export async function maintenanceRefusal(): Promise<NextResponse | null> {
  const { maintenance, support } = await currentSwitches()
  if (!maintenance) return null
  return NextResponse.json(
    { ok: false, code: 'maintenance', error: `${maintenance.title}. ${maintenance.message}`, screen: maintenance, support },
    { status: 503, headers: { [NOTICE_HEADER]: 'maintenance', 'Retry-After': String(RETRY_AFTER_SECONDS), 'Cache-Control': 'no-store' } },
  )
}

export async function noAccessRefusal(): Promise<NextResponse> {
  const { noAccess } = await currentSwitches()
  return NextResponse.json(
    { ok: false, code: 'no_access', error: 'Your access to this mailbox has been removed. Sign in again if it was given back.', screen: noAccess },
    { status: 403, headers: { [NOTICE_HEADER]: 'no-access', 'Cache-Control': 'no-store' } },
  )
}
