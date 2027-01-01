'use client'
import { useState } from 'react'
import Link from 'next/link'
import { requestPasswordReset } from '@/lib/auth-client'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import styles from '../login/page.module.scss'

/**
 * "Forgot?" on the login page (1 Jan 2027, owner "Haan, dono banao"). Asks for the email and always gives the same answer,
 * so nobody can find out which addresses have an account. The mail's link is good for 1 hour and works once.
 */
export default function ForgotPasswordPage() {
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    const email = String(new FormData(e.currentTarget).get('email') || '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Please enter a valid email address.')
      return
    }
    setLoading(true)
    const result = await requestPasswordReset({ email, redirectTo: '/reset-password' }).catch(() => null)
    setLoading(false)
    if (result?.error?.status === 429) {
      setError('Too many tries. Please wait a minute and try again.')
      return
    }
    // Same message whether or not the address has an account.
    setSent(true)
  }

  return (
    <>
      <h1 className={styles.title}>Forgot your password?</h1>
      {sent ? (
        <>
          <p className={styles.subtitle}>
            If an account uses that email, a link to set a new password is on its way. The link works once, for 1 hour. Check your spam folder too.
          </p>
          <p className={styles.footer}><Link href="/login">Back to sign in</Link></p>
        </>
      ) : (
        <>
          <p className={styles.subtitle}>Enter your account&apos;s email and we&apos;ll send you a link to set a new password.</p>
          <form onSubmit={handleSubmit} className={styles.form} noValidate>
            <Input name="email" type="email" label="Email" placeholder="you@example.com" autoComplete="email" required />
            {error && <p className={styles.error} role="alert">{error}</p>}
            <Button type="submit" fullWidth size="lg" loading={loading}>Send reset link</Button>
          </form>
          <p className={styles.footer}>
            Remembered it? <Link href="/login">Sign in</Link>
          </p>
        </>
      )}
    </>
  )
}
