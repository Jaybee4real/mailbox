import type { ReactNode } from 'react'
import styles from './page.module.css'

export type EmptyAction = { label: ReactNode; run: () => void; primary?: boolean }

export default function EmptyState({
  icon,
  title,
  body,
  actions = [],
  hint,
  compact = false,
}: {
  icon: ReactNode
  title: ReactNode
  body?: ReactNode
  actions?: EmptyAction[]
  hint?: ReactNode
  compact?: boolean
}) {
  return (
    <div className={`${styles.emptyState} ${compact ? styles.emptyStateCompact : ''}`}>
      <span className={styles.emptyBadge} aria-hidden>
        {icon}
      </span>
      <p className={styles.emptyTitle}>{title}</p>
      {body && <p className={styles.emptySub}>{body}</p>}
      {actions.length > 0 && (
        <div className={styles.emptyActions}>
          {actions.map((action, index) => (
            <button
              key={index}
              type="button"
              className={`${styles.emptyAction} ${action.primary ? styles.emptyActionPrimary : ''}`}
              onClick={action.run}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
      {hint && <p className={styles.emptyHint}>{hint}</p>}
    </div>
  )
}
