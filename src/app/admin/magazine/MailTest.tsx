'use client'
import { useEffect, useState } from 'react'
import styles from './page.module.scss'

interface Result { at: number; ok: boolean; to: string; detail: string }

/** "Send test mail": one mail to the owner's own address, to check the site's mail login. See /api/admin/mail-test. */
export function MailTest() {
  const [last, setLast] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    fetch('/api/admin/mail-test').then((r) => r.json()).then((d) => setLast(d.last ?? null)).catch(() => {})
  }, [])

  async function send() {
    setBusy(true)
    setNote('')
    try {
      const res = await fetch('/api/admin/mail-test', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (res.status === 429) setNote(`Please wait about ${Math.ceil((d.waitMs ?? 60000) / 60000)} min before the next test.`)
      else if (d.result) setLast(d.result)
      else setNote(d.error || 'The test could not run.')
    } catch {
      setNote('The test could not run.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.row}>
      <div>
        <div className={styles.name}>Mail check</div>
        <div className={styles.meta}>Sends one short mail to the owner&apos;s own address through the site&apos;s mail login (the same one the magazine and account mails use).</div>
        {last && (
          <div className={styles.meta} style={{ marginTop: 6, color: last.ok ? '#16a34a' : '#dc2626' }} role="status">
            {last.ok ? 'Sent' : 'Failed'} · {new Date(last.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} · to {last.to} · {last.detail}
          </div>
        )}
        {note && <div className={styles.meta} style={{ marginTop: 6 }} role="status">{note}</div>}
      </div>
      <button type="button" className={styles.button} onClick={send} disabled={busy} style={{ border: 0, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.7 : 1 }}>
        {busy ? 'Sending…' : 'Send test mail'}
      </button>
    </div>
  )
}
