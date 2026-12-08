'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import styles from './page.module.css'

export type MenuAction = {
  key: string
  label: string
  icon?: ReactNode
  danger?: boolean
  onSelect: () => void
}

const KEBAB = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <circle cx="12" cy="5" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="12" cy="19" r="1.7" />
  </svg>
)

export default function ActionMenu({
  actions,
  label,
  buttonClassName,
}: {
  actions: MenuAction[]
  label: string
  buttonClassName: string
}) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<{ top: number; right: number; host: Element } | null>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // Floated into the app root: a message card clips its overflow, and the theme's colours
  // are defined on the app root, not on the document.
  useLayoutEffect(() => {
    if (!open || !wrapRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    const host = wrapRef.current.closest(`.${styles.app}`) ?? document.body
    setPlace({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right), host })
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (!wrapRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onScroll = () => setOpen(false)
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onScroll)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onScroll)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  if (!actions.length) return null
  return (
    <span className={styles.snoozeWrap} ref={wrapRef} onClick={event => event.stopPropagation()}>
      <button
        type="button"
        className={`${buttonClassName} ${open ? styles.iconBtnOn : ''}`}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
      >
        {KEBAB}
      </button>
      {open && place && createPortal(
        <div
          ref={menuRef}
          className={`${styles.snoozeMenu} ${styles.floatingMenu}`}
          style={{ top: place.top, right: place.right }}
          role="menu"
          onClick={event => event.stopPropagation()}
        >
          {actions.map(action => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              className={`${styles.snoozeItem} ${styles.menuItemIcon} ${action.danger ? styles.menuItemDanger : ''}`}
              onClick={() => {
                setOpen(false)
                action.onSelect()
              }}
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          ))}
        </div>,
        place.host,
      )}
    </span>
  )
}
