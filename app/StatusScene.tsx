import type { CSSProperties, ReactNode } from 'react'
import styles from './status.module.css'

export { styles as statusStyles }

export type SceneKind = 'lost' | 'jammed' | 'expired'

const STAMP_TEXT: Record<SceneKind, string> = {
  lost: 'Return to sender',
  jammed: 'Delayed',
  expired: 'Expired',
}

function Envelope({ kind }: { kind: SceneKind }) {
  return (
    <div className={styles.envelope}>
      <svg className={styles.envelopeArt} viewBox="0 0 240 150" aria-hidden>
        <rect x="1" y="1" width="238" height="148" rx="10" className={styles.paper} />
        <rect x="8" y="8" width="224" height="134" rx="5" className={styles.airmail} />
        <g className={styles.postmark}>
          <circle cx="58" cy="40" r="17" />
          <path d="M84 32 q8 -6 16 0 t16 0 t16 0 t16 0 M84 40 q8 -6 16 0 t16 0 t16 0 t16 0 M84 48 q8 -6 16 0 t16 0 t16 0 t16 0" />
        </g>
        <g className={styles.address}>
          <rect x="70" y="84" width="104" height="7" rx="3.5" />
          <rect x="70" y="98" width="128" height="7" rx="3.5" />
          <rect x="70" y="112" width="80" height="7" rx="3.5" />
        </g>
        {kind === 'lost' && <path d="M62 89 C 100 83, 150 93, 188 85" className={styles.strike} />}
      </svg>
      <span className={styles.stamp} aria-hidden>
        <span className={styles.stampMark} />
      </span>
    </div>
  )
}

export default function StatusScene({
  kind,
  eyebrow,
  title,
  children,
  actions,
  footnote,
  accent,
  compact = false,
  page = false,
}: {
  kind: SceneKind
  eyebrow?: string
  title: string
  children: ReactNode
  actions?: ReactNode
  footnote?: ReactNode
  accent?: string
  compact?: boolean
  page?: boolean
}) {
  const accentStyle = accent ? ({ '--status-accent': accent } as CSSProperties) : undefined
  const scene = (
    <section className={`${styles.scene} ${compact ? styles.sceneCompact : ''}`} style={accentStyle}>
      <div className={`${styles.art} ${styles[`art_${kind}`]}`}>
        {kind === 'jammed' && <span className={styles.slot} aria-hidden />}
        <Envelope kind={kind} />
        <span className={styles.rubber} aria-hidden>
          <span>{STAMP_TEXT[kind]}</span>
        </span>
      </div>
      <div className={styles.copy}>
        {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
        <h1 className={styles.title}>{title}</h1>
        <div className={styles.body}>{children}</div>
        {actions && <div className={styles.actions}>{actions}</div>}
        {footnote && <p className={styles.footnote}>{footnote}</p>}
      </div>
    </section>
  )
  if (!page) return scene
  return (
    <main className={styles.page} style={accentStyle}>
      {scene}
    </main>
  )
}
