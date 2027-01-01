'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { resetPassword } from '@/lib/auth-client'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import styles from '../login/page.module.scss'

const MIN_LENGTH = 8

/** Where the reset mail's link lands (through /api/auth/reset-password/<token>, which checks it first). */
function ResetPasswordForm() {
  const params = useSearchParams()
  const token = params.get('token')
  const linkError = params.get('error')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  if (!token || linkError) {
    return (
      <>
        <p className={styles.subtitle}>This link has expired or was already used. Reset links work once, for 1 hour.</p>
        <p className={styles.footer}><Link href="/forgot-password">Send a new link</Link></p>
      </>
    )
  }

  if (done) {
    return (
      <>
        <p className={styles.subtitle}>Your password is changed. You were signed out everywhere, so please sign in again.</p>
        <p className={styles.footer}><Link href="/login">Sign in</Link></p>
      </>
    )
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    const fd = new FormData(e.currentTarget)
    const password = String(fd.get('password') || '')
    const confirm = String(fd.get('confirm') || '')
    if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`)
    if (password !== confirm) return setError('The two passwords are not the same.')
    setLoading(true)
    const result = await resetPassword({ newPassword: password, token: token! }).catch(() => null)
    setLoading(false)
    if (!result || result.error) {
      setError(result?.error?.code === 'INVALID_TOKEN' || result?.error?.status === 400
        ? 'This link has expired or was already used. Please ask for a new one.'
        : 'Something went wrong. Please try again.')
      return
    }
    setDone(true)
  }

  return (
    <form onSubmit={handleSubmit} className={styles.form} noValidate>
      <Input name="password" type="password" label="New password" placeholder="••••••••" autoComplete="new-password" required minLength={MIN_LENGTH} />
      <Input name="confirm" type="password" label="New password again" placeholder="••••••••" autoComplete="new-password" required minLength={MIN_LENGTH} />
      {error && <p className={styles.error} role="alert">{error}</p>}
      <Button type="submit" fullWidth size="lg" loading={loading}>Set new password</Button>
    </form>
  )
}

export default function ResetPasswordPage() {
  return (
    <>
      <h1 className={styles.title}>Set a new password</h1>
      <Suspense fallback={<p className={styles.subtitle}>Loading…</p>}>
        <ResetPasswordForm />
      </Suspense>
    </>
  )
}
