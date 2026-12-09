'use client'

import { useState, type ReactNode } from 'react'
import styles from './page.module.css'

export type Tip = {
  id: string
  topic: string
  body: ReactNode
  action?: { label: string; run: () => void }
}

const TIP_MS = 5000

export default function TipCarousel({ tips }: { tips: Tip[] }) {
  const [index, setIndex] = useState(0)
  const [held, setHeld] = useState(false)
  if (!tips.length) return null
  const current = tips[index % tips.length]
  const step = (direction: 1 | -1) => setIndex(position => (position + direction + tips.length) % tips.length)

  return (
    <section
      className={`${styles.tipCard} ${held ? styles.tipCardHeld : ''}`}
      aria-label="Did you know?"
      aria-live="polite"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div className={styles.tipHead}>
        <span className={styles.tipEyebrow}>Did you know?</span>
        <span className={styles.tipTopic}>{current.topic}</span>
        <span className={styles.tipCount}>
          {(index % tips.length) + 1} / {tips.length}
        </span>
      </div>
      <p key={current.id} className={styles.tipBody}>
        {current.body}
      </p>
      <div className={styles.tipFoot}>
        <div className={styles.tipNav}>
          <button type="button" className={styles.tipNavBtn} aria-label="Previous tip" onClick={() => step(-1)}>
            ‹
          </button>
          <button type="button" className={styles.tipNavBtn} aria-label="Next tip" onClick={() => step(1)}>
            ›
          </button>
        </div>
        {current.action && (
          <button type="button" className={styles.tipAction} onClick={current.action.run}>
            {current.action.label}
          </button>
        )}
        <span className={styles.tipHeldHint}>{held ? 'Paused while you read' : ''}</span>
      </div>
      <div className={styles.tipTrack} aria-hidden>
        <span
          key={`${current.id}-${index}`}
          className={styles.tipProgress}
          style={{ animationDuration: `${TIP_MS}ms`, animationPlayState: held ? 'paused' : 'running' }}
          onAnimationEnd={() => step(1)}
        />
      </div>
    </section>
  )
}
