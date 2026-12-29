'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { CLIENT_BRAND } from '@/lib/brand.client'
import { backAtText, contactRows, type Notice, type SupportContacts } from '@/lib/notice'
import pictures from '@/lib/notice-pictures.json'
import styles from './notice.module.css'

const never = () => () => {}

const paint = (svg: string) => svg.replace(/\{(\w+)\}/g, (_, token: string) => `var(--notice-${token})`)

function BackAt({ backAt }: { backAt: string }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false)
  const text = inBrowser ? backAtText(backAt, new Date()) : null
  return text ? <p className={styles.backAt}>{text}</p> : null
}

export default function NoticeScreen({
  notice,
  support,
  actions,
  footnote,
}: {
  notice: Notice
  support?: SupportContacts
  actions?: ReactNode
  footnote?: string
}) {
  const [failedImage, setFailedImage] = useState('')
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => titleRef.current?.focus(), [])
  const rows = support ? contactRows(support) : []
  const image = notice.image && notice.image.url !== failedImage ? notice.image : null
  const opensOutside = notice.button?.url.startsWith('https:')

  return (
    <div className={styles.page} style={{ '--notice-brand': CLIENT_BRAND.accent } as CSSProperties}>
      <main className={styles.scene}>
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={node => {
              if (node?.complete && !node.naturalWidth) setFailedImage(image.url)
            }}
            className={styles.image}
            src={image.url}
            alt={image.alt}
            referrerPolicy="no-referrer"
            onError={() => setFailedImage(image.url)}
          />
        ) : (
          <div className={styles.picture} aria-hidden dangerouslySetInnerHTML={{ __html: paint(pictures[notice.picture]) }} />
        )}
        <div className={styles.copy}>
          <p className={styles.brand}>{CLIENT_BRAND.name} Mail</p>
          <h1 className={styles.title} ref={titleRef} tabIndex={-1}>
            {notice.title}
          </h1>
          <p className={styles.message}>{notice.message}</p>
          {notice.backAt && <BackAt backAt={notice.backAt} />}
          {(notice.button || actions) && (
            <div className={styles.actions}>
              {notice.button && (
                <a className={styles.primary} href={notice.button.url} {...(opensOutside ? { target: '_blank', rel: 'noreferrer' } : {})}>
                  {notice.button.label}
                </a>
              )}
              {actions}
            </div>
          )}
          {rows.length > 0 && (
            <dl className={styles.contacts}>
              {rows.map(row => (
                <div key={row.kind}>
                  <dt>{row.label}</dt>
                  <dd>
                    <a href={row.url} {...(row.kind === 'whatsapp' ? { target: '_blank', rel: 'noreferrer' } : {})}>
                      {row.value}
                    </a>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {footnote && <p className={styles.footnote}>{footnote}</p>}
        </div>
      </main>
    </div>
  )
}

export { styles as noticeStyles }
