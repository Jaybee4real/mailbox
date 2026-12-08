'use client'

import { useEffect, useRef, type RefObject } from 'react'

export function useOutsideClose(
  open: boolean,
  close: () => void,
  inside: Array<RefObject<Element | null>>,
  keep?: string,
): void {
  const latest = useRef({ close, inside, keep })
  useEffect(() => {
    latest.current = { close, inside, keep }
  })

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target?.isConnected) return
      const { close: dismiss, inside: zones, keep: keepSelector } = latest.current
      if (zones.some(zone => zone.current?.contains(target))) return
      if (keepSelector && target.closest(keepSelector)) return
      dismiss()
    }
    // A click inside a message body lands in its iframe, which the document never hears about;
    // the window losing focus to that iframe is the only sign of it.
    const onBlur = () => {
      window.setTimeout(() => {
        if (document.activeElement instanceof HTMLIFrameElement) latest.current.close()
      })
    }
    document.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [open])
}
