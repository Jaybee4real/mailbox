'use client'

import { useEffect, useRef, useState } from 'react'
import styles from './page.module.css'
import { useOutsideClose } from './useOutsideClose'

function fixedFrame(anchor: HTMLElement): DOMRect {
  for (let node = anchor.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (
      style.transform !== 'none' ||
      style.filter !== 'none' ||
      style.perspective !== 'none' ||
      (style.backdropFilter ?? 'none') !== 'none' ||
      /paint|layout|strict|content/.test(style.contain) ||
      /transform|filter|perspective/.test(style.willChange)
    ) return node.getBoundingClientRect()
  }
  return new DOMRect(0, 0, window.innerWidth, window.innerHeight)
}

export function anchoredMenuStyle(anchor: HTMLElement): React.CSSProperties {
  const rect = anchor.getBoundingClientRect()
  const frame = fixedFrame(anchor)
  const alignRight = rect.left + rect.width / 2 > window.innerWidth / 2
  const base: React.CSSProperties = alignRight
    ? { position: 'fixed', right: frame.right - rect.right, minWidth: rect.width }
    : { position: 'fixed', left: rect.left - frame.left, minWidth: rect.width }
  const openUpward = rect.bottom > window.innerHeight - 260
  return openUpward
    ? { ...base, bottom: frame.bottom - rect.top + 6 }
    : { ...base, top: rect.bottom - frame.top + 6 }
}

export const GLYPH = {
  font: <span className={styles.selectGlyphSerif}>A</span>,
  size: 'tT',
  spacing: (
    <svg viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M3 2v8M1.6 3.6L3 2l1.4 1.6M1.6 8.4L3 10l1.4-1.6M6.5 4.2h4M6.5 7.8h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
}

export const CHEVRON = (
  <svg className={styles.selectChevron} viewBox="0 0 12 8" fill="none" aria-hidden>
    <path d="M1 1l5 5 5-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export default function MailSelect({
  value,
  options,
  onChange,
  ariaLabel,
  buttonClassName,
  placeholder = 'Select',
  editable = false,
  optionStyle,
  prefix,
  label,
  optionAction,
}: {
  value: string
  options: Array<{ value: string; label: string; closed?: string; icon?: React.ReactNode; hint?: string }>
  onChange: (value: string) => void
  ariaLabel: string
  buttonClassName?: string
  placeholder?: string
  /** Typed values are accepted too: committed on Enter or when the field loses focus. */
  editable?: boolean
  optionStyle?: (value: string) => React.CSSProperties
  prefix?: React.ReactNode
  label?: string
  optionAction?: (value: string) => { label: string; onSelect: () => void } | null
}) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({})
  const [typed, setTyped] = useState<string | null>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const anchorRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useOutsideClose(open, () => setOpen(false), [wrapRef])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const current = options.find(option => option.value === value)
  const shown = current?.closed ?? current?.label
  const toggle = () => {
    if (!open && anchorRef.current) setMenuStyle(anchoredMenuStyle(anchorRef.current))
    setOpen(prev => !prev)
  }
  const commitTyped = () => {
    if (typed !== null && typed !== (shown ?? value)) onChange(typed.trim())
    setTyped(null)
  }

  return (
    <span className={styles.select} ref={wrapRef}>
      {editable ? (
        <span
          ref={anchorRef as React.RefObject<HTMLSpanElement>}
          className={`${styles.selectBtn} ${styles.selectEditable} ${buttonClassName ?? ''}`}
          onMouseDown={event => {
            if (event.target === inputRef.current || (event.target as Element).closest('button')) return
            event.preventDefault()
            if (document.activeElement === inputRef.current) toggle()
            else inputRef.current?.focus()
          }}
        >
          {prefix && <span className={styles.selectGlyph} aria-hidden>{prefix}</span>}
          {label && <span className={styles.selectLabel}>{label}</span>}
          <input
            ref={inputRef}
            className={styles.selectInput}
            aria-label={ariaLabel}
            value={typed ?? shown ?? value}
            placeholder={placeholder}
            onFocus={() => { if (!open) toggle() }}
            onClick={() => { if (!open) toggle() }}
            onChange={event => setTyped(event.target.value)}
            onBlur={commitTyped}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commitTyped()
                setOpen(false)
              }
            }}
          />
          <button type="button" className={styles.selectChevronBtn} aria-haspopup="listbox" aria-expanded={open} aria-label={`${ariaLabel} options`} onMouseDown={event => event.preventDefault()} onClick={toggle}>
            {CHEVRON}
          </button>
        </span>
      ) : (
        <button
          ref={anchorRef as React.RefObject<HTMLButtonElement>}
          type="button"
          className={`${styles.selectBtn} ${buttonClassName ?? ''}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel}
          onClick={toggle}
        >
          {prefix && <span className={styles.selectGlyph} aria-hidden>{prefix}</span>}
          {current?.icon && <span className={styles.selectOptionIcon} aria-hidden>{current.icon}</span>}
          {label && <span className={styles.selectLabel}>{label}</span>}
          <span style={optionStyle && current?.value ? optionStyle(current.value) : undefined}>{shown ?? placeholder}</span>
          {CHEVRON}
        </button>
      )}
      {open && (
        <div className={styles.selectMenu} style={menuStyle} role="listbox">
          {options.map(option => {
            const action = optionAction?.(option.value)
            const choice = (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`${styles.selectOption} ${option.value === value ? styles.selectOptionOn : ''}`}
              style={optionStyle ? optionStyle(option.value) : undefined}
              onMouseDown={event => event.preventDefault()}
              onClick={() => {
                setTyped(null)
                onChange(option.value)
                setOpen(false)
              }}
            >
              {option.icon && <span className={styles.selectOptionIcon} aria-hidden>{option.icon}</span>}
              {option.hint ? (
                <span className={styles.selectOptionText}>
                  <span className={styles.selectOptionLabel}>{option.label}</span>
                  <span className={styles.selectOptionHint}>{option.hint}</span>
                </span>
              ) : (
                option.label
              )}
            </button>
            )
            if (!action) return choice
            return (
              <div key={option.value} className={styles.selectOptionRow}>
                {choice}
                <button
                  type="button"
                  className={styles.selectOptionAction}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    action.onSelect()
                    setOpen(false)
                  }}
                >
                  {action.label}
                </button>
              </div>
            )
          })}
        </div>
      )}
    </span>
  )
}
