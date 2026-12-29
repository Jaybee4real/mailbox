import { BRAND } from '@/lib/brand'
import { accentRampCss } from '@/lib/accent-ramp'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { currentSwitches } from '@/lib/switches'
import { ConfirmProvider } from './ConfirmDialog'
import NoticeGate from './NoticeGate'
import StatusBar from './StatusBar'
import FastTooltips from './FastTooltips'

export const metadata: Metadata = {
  title: `${BRAND.name} Mail`,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
}

export default async function MailLayout({ children }: { children: ReactNode }) {
  const switches = await currentSwitches()
  const ramp = accentRampCss(BRAND.accentHex)
  return (
    <>
      {ramp ? <style>{`:root{${ramp}}`}</style> : null}
      <ConfirmProvider>
        <StatusBar />
        <NoticeGate initial={switches}>
          {children}
          <FastTooltips />
        </NoticeGate>
      </ConfirmProvider>
    </>
  )
}
