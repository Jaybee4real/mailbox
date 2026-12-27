'use client'

import { useState } from 'react'
import { browserSupportsWebAuthn } from '@simplewebauthn/browser'
import { askForPasskey, cancelled } from './PasskeySignIn'
import styles from './page.module.css'

export type IdentityMethods = { password: boolean; passkey: boolean }
export type IdentityProof = { password: string } | { passkey: Awaited<ReturnType<typeof askForPasskey>> }

type Props = {
  purpose: string
  methods: IdentityMethods
  confirmLabel: string
  busy: boolean
  onProof: (proof: IdentityProof) => void
  onError: (message: string) => void
  onCancel: () => void
}

export default function IdentityCheck({ purpose, methods, confirmLabel, busy, onProof, onError, onCancel }: Props) {
  const [password, setPassword] = useState('')
  const [waiting, setWaiting] = useState(false)
  const passkeyHere = methods.passkey && browserSupportsWebAuthn()

  const confirmWithPasskey = async () => {
    setWaiting(true)
    try {
      onProof({ passkey: await askForPasskey() })
    } catch (error) {
      if (!cancelled(error)) onError(error instanceof Error ? error.message : 'That passkey did not work. Try again.')
    } finally {
      setWaiting(false)
    }
  }

  return (
    <form
      className={styles.factorSetup}
      onSubmit={event => {
        event.preventDefault()
        if (password && !busy) onProof({ password })
      }}
    >
      {methods.password ? (
        <label className={styles.settingsField}>
          <span>Your password, {purpose}</span>
          <input type="password" autoComplete="current-password" autoFocus value={password} onChange={event => setPassword(event.target.value)} />
        </label>
      ) : (
        <p className={styles.settingsProse}>
          {passkeyHere
            ? `Use your passkey ${purpose}.`
            : methods.passkey
              ? `Your passkey is needed ${purpose}. This browser cannot use passkeys, so open this page in one that can.`
              : 'This account has no password or passkey yet. Ask an administrator of your workspace for a link to set a password, then try again.'}
        </p>
      )}
      <div className={styles.factorActions}>
        {methods.password && <button type="submit" className={styles.pwSubmit} disabled={busy || waiting || !password}>{busy ? 'Saving…' : confirmLabel}</button>}
        {passkeyHere && (
          <button type="button" className={methods.password ? styles.linkBtn : styles.pwSubmit} disabled={busy || waiting} onClick={() => void confirmWithPasskey()}>
            {waiting ? 'Waiting for your passkey…' : methods.password ? 'Use a passkey instead' : 'Use a passkey'}
          </button>
        )}
        <button type="button" className={styles.linkBtn} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
