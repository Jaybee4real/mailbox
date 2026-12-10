'use client'

import { useEffect } from 'react'
import { CLIENT_BRAND } from '@/lib/brand.client'
import { reportError } from '@/lib/monitoring.client'
import StatusScene, { statusStyles } from './StatusScene'

export default function StatusError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    void reportError(error)
  }, [error])
  const digest = error instanceof Error && 'digest' in error && typeof error.digest === 'string' ? error.digest : null
  return (
    <StatusScene
      page
      kind="jammed"
      eyebrow="Something went wrong"
      title="Stuck in the slot."
      accent={CLIENT_BRAND.accent}
      actions={
        <>
          <button type="button" className={statusStyles.primary} onClick={() => retry()}>
            Try again
          </button>
          <a className={statusStyles.secondary} href="/mail">
            Go to your inbox
          </a>
        </>
      }
      footnote={digest ? `Reference ${digest}` : null}
    >
      <p>This page hit a problem while loading. Your mail is safe on the server, and trying again usually frees it.</p>
    </StatusScene>
  )
}
