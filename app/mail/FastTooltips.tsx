'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import styles from './page.module.css'

const SHOW_AFTER_MS = 300
const WARM_FOR_MS = 600
const EDGE_GAP = 8
const TIP_TARGETS = '[title], [data-tip], button[aria-label], a[aria-label], [role="button"][aria-label]'

type Tip = { text: string; anchorX: number; anchorY: number; below: boolean }

export default function FastTooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer = 0
    let current: Element | null = null
    let hiddenAt = 0

    const hide = () => {
      window.clearTimeout(timer)
      if (current) hiddenAt = Date.now()
      current = null
      setTip(null)
    }

    const show = (element: Element) => {
      const text = element.getAttribute('data-tip')
      if (!text || !element.isConnected) return
      const rect = element.getBoundingClientRect()
      const below = rect.top < 44
      setTip({ text, anchorX: rect.left + rect.width / 2, anchorY: below ? rect.bottom + 6 : rect.top - 6, below })
    }

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const element = (event.target as Element | null)?.closest?.(TIP_TARGETS)
      if (!element || element === current) return
      const title = element.getAttribute('title')
      const hasText = Boolean(element.textContent?.trim())
      if (title) {
        element.setAttribute('data-tip', title)
        element.removeAttribute('title')
        if (!element.hasAttribute('aria-label') && !hasText) element.setAttribute('aria-label', title)
      } else if (!element.hasAttribute('data-tip')) {
        const label = element.getAttribute('aria-label')
        if (!label || hasText) return
        element.setAttribute('data-tip', label)
      }
      const warm = Boolean(current) || Date.now() - hiddenAt < WARM_FOR_MS
      hide()
      current = element
      timer = window.setTimeout(() => show(element), warm ? 0 : SHOW_AFTER_MS)
    }

    const onOut = (event: PointerEvent) => {
      if (!current) return
      const next = event.relatedTarget as Node | null
      if (next && current.contains(next)) return
      hide()
    }

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  useLayoutEffect(() => {
    const bubble = bubbleRef.current
    if (!bubble || !tip) return
    const width = bubble.offsetWidth
    const left = Math.min(Math.max(tip.anchorX - width / 2, EDGE_GAP), window.innerWidth - width - EDGE_GAP)
    bubble.style.left = `${left}px`
    bubble.style.top = tip.below ? `${tip.anchorY}px` : `${tip.anchorY - bubble.offsetHeight}px`
  }, [tip])

  if (!tip) return null
  return (
    <div ref={bubbleRef} className={styles.fastTip} role="tooltip">
      {tip.text}
    </div>
  )
}
