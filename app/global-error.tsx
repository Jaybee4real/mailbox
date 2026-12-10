'use client'

import StatusError from './StatusError'
import './globals.css'

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong</title>
        <StatusError error={error} retry={retry} />
      </body>
    </html>
  )
}
