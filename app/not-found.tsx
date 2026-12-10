import Link from 'next/link'
import { BRAND } from '@/lib/brand'
import StatusScene, { statusStyles } from './StatusScene'

export default function NotFound() {
  return (
    <StatusScene
      page
      kind="lost"
      eyebrow="404 · Address unknown"
      title="Return to sender."
      accent={BRAND.colors.accent}
      actions={
        <Link className={statusStyles.primary} href="/mail">
          Go to your inbox
        </Link>
      }
    >
      <p>Nothing lives at this address. The link may be mistyped, or what it pointed to has moved.</p>
    </StatusScene>
  )
}
