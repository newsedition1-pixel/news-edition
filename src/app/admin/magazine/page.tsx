import type { Metadata } from 'next'
import { requireAdmin } from '@/lib/dal'
import { listIssues } from '@/lib/magazine/run'
import { monthSlug } from '@/lib/magazine/web'
import { MailTest } from './MailTest'
import styles from './page.module.scss'

export const metadata: Metadata = { title: 'Magazine' }
export const dynamic = 'force-dynamic'

/** Every monthly print issue (made on the 1st at about 9 AM IST by the magazine workflow), newest first, ready to download. */
export default async function MagazinePage() {
  await requireAdmin()
  const issues = await listIssues()
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Magazine</h1>
        <p className={styles.subtitle}>
          The News Edition Monthly E-Magazine: 40 pages, A4 with 3 mm bleed, ready for the printer. Every issue also has its own public page under E-Magazine (/magazine), with each story linked to its article (MAGAZINE_PUBLIC=off hides it). A new issue about the month just ended is made on the 1st of every month at about 9 AM IST and the link is also sent by email.
        </p>
      </div>
      <MailTest />
      <div className={styles.list}>
        {issues.length === 0 && <p className={styles.empty}>No issue yet. The first one is made on the 1st of next month.</p>}
        {issues.map((i) => (
          <div key={i.month} className={styles.row}>
            <div>
              <div className={styles.name}>{i.label}</div>
              <div className={styles.meta}>{i.pages} pages · {(i.bytes / 1e6).toFixed(1)} MB · made {new Date(i.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <a className={styles.button} href={`/magazine/${monthSlug(i.month)}`} target="_blank" rel="noopener">Public page</a>
              <a className={styles.button} href={i.url} target="_blank" rel="noopener" download>Download PDF</a>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
