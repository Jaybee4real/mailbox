'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import NoticeScreen, { noticeStyles } from '@/app/NoticeScreen'
import { NOTICE_EVENT, type Switches } from '@/lib/notice'

const RECHECK_MS = 10_000
const GIVE_UP_MS = 60_000

async function fetchSwitches(): Promise<Switches | null> {
  try {
    const response = await fetch('/api/switches', { cache: 'no-store' })
    const data = response.ok ? ((await response.json()) as Partial<Switches> & { ok?: boolean }) : null
    return data?.ok && data.noAccess && data.support ? { maintenance: data.maintenance ?? null, noAccess: data.noAccess, support: data.support } : null
  } catch {
    return null
  }
}

export default function NoticeGate({ initial, children }: { initial: Switches; children: ReactNode }) {
  const [switches, setSwitches] = useState(initial)
  const [opened, setOpened] = useState(!initial.maintenance)
  const [refused, setRefused] = useState(false)
  const [leaving, setLeaving] = useState<'busy' | 'failed' | null>(null)
  const closedRef = useRef(Boolean(initial.maintenance))
  const answeredRef = useRef(0)
  const closed = Boolean(switches.maintenance)

  const check = useCallback(async () => {
    const answer = await fetchSwitches()
    if (answer) answeredRef.current = Date.now()
    else if (Date.now() - answeredRef.current < GIVE_UP_MS) return
    const next = answer ?? { ...initial, maintenance: null }
    setSwitches(next)
    if (!next.maintenance) setOpened(true)
    if (closedRef.current && !next.maintenance) window.dispatchEvent(new Event('mailbox:back-online'))
    closedRef.current = Boolean(next.maintenance)
  }, [initial])

  useEffect(() => {
    const onNotice = (event: Event) => {
      if ((event as CustomEvent<string>).detail === 'no-access') setRefused(true)
      else if (!closedRef.current) void check()
    }
    const onReturn = () => {
      if (document.visibilityState === 'visible') void check()
    }
    window.addEventListener(NOTICE_EVENT, onNotice)
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      window.removeEventListener(NOTICE_EVENT, onNotice)
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [check])

  useEffect(() => {
    if (!closed) return
    answeredRef.current = Date.now()
    const timer = window.setInterval(() => void check(), RECHECK_MS)
    return () => window.clearInterval(timer)
  }, [closed, check])

  const leave = async () => {
    setLeaving('busy')
    const signedOut = await fetch('/api/mail/logout', { method: 'POST' }).then(response => response.ok, () => false)
    if (signedOut) window.location.reload()
    else setLeaving('failed')
  }

  const covered = closed || refused
  return (
    <>
      {opened && (
        <div style={{ display: 'contents' }} inert={covered}>
          {children}
        </div>
      )}
      {switches.maintenance ? (
        <NoticeScreen notice={switches.maintenance} support={switches.support} footnote="This page opens again by itself." />
      ) : refused ? (
        <NoticeScreen
          notice={switches.noAccess}
          footnote={leaving === 'failed' ? 'We could not reach the server. Check your connection and try again.' : undefined}
          actions={
            <button type="button" className={noticeStyles.secondary} onClick={() => void leave()} disabled={leaving === 'busy'}>
              {leaving === 'busy' ? 'One moment…' : 'Sign in with another account'}
            </button>
          }
        />
      ) : null}
    </>
  )
}
