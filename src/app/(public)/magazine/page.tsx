import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { siteUrl, staticPageMetadata } from '@/lib/seo'
import { issueMeta } from '@/lib/magazine/issue'
import { magazinePublicOn, publicIssues } from '@/lib/magazine/public'
import { monthSlug } from '@/lib/magazine/web'
import styles from '../static.module.scss'
import m from './page.module.scss'

/**
 * E-Magazine (owner 31 Dec 2026): every monthly issue of the News Edition Magazine, newest first, each with its own page and its
 * print PDF. Issues are made on the 1st of the month at about 9 AM IST by the magazine workflow.
 */
export const revalidate = 600

const DESCRIPTION = 'The News Edition Monthly Magazine: the month\'s biggest stories from Uttar Pradesh, India and the world, with context, numbers and a look ahead. Read each issue online or download the PDF.'

export async function generateMetadata(): Promise<Metadata> {
  const base = staticPageMetadata('E-Magazine', DESCRIPTION, '/magazine')
  const issues = await publicIssues()
  // An empty list is not worth indexing.
  return issues.length ? base : { ...base, robots: { index: false, follow: true } }
}

export default async function MagazineIndexPage() {
  if (!magazinePublicOn()) notFound()
  const issues = await publicIssues()
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Periodical',
    name: 'News Edition Magazine',
    url: `${siteUrl}/magazine`,
    publisher: { '@type': 'Organization', name: 'NewsEdition', url: siteUrl },
    inLanguage: 'en-IN',
    hasPart: issues.map((i) => ({ '@type': 'PublicationIssue', issueNumber: issueMeta(i.month).issue_no, name: i.label, url: `${siteUrl}/magazine/${monthSlug(i.month)}` })),
  }
  return (
    <div className={styles.page}>
      {issues.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />}
      <header className={styles.hero}>
        <span className={styles.eyebrow}>E-Magazine</span>
        <h1 className={styles.title}>News Edition Monthly Magazine</h1>
        <p className={styles.lead}>
          Once a month, the stories that mattered: Uttar Pradesh first, then India and the world, with the numbers behind them, the
          month at a glance and what to watch next. A new issue arrives on the 1st of every month. Read it here, or download the
          print edition as a PDF.
        </p>
      </header>
      {issues.length === 0 ? (
        <p className={styles.lead}>The first issue, about December 2026, arrives on 1 January 2027.</p>
      ) : (
        <div className={m.grid}>
          {issues.map((i) => {
            const meta = issueMeta(i.month)
            const href = `/magazine/${monthSlug(i.month)}`
            return (
              <div key={i.month} className={m.card}>
                <Link href={href} className={m.cover} aria-label={`${i.label} issue`}>
                  {i.cover ? (
                    <Image src={i.cover} alt={`News Edition Magazine, ${i.label} cover`} fill sizes="(max-width: 600px) 50vw, 240px" />
                  ) : (
                    <span className={m.coverText}>News Edition<br />{i.label}</span>
                  )}
                </Link>
                <Link href={href} className={m.cardName}>{i.label}</Link>
                <div className={m.cardMeta}>Issue {String(meta.issue_no).padStart(2, '0')} · {meta.period}</div>
                <div className={m.actions}>
                  <Link href={href} className={m.button}>Read issue</Link>
                  <a href={i.url} className={m.buttonGhost} target="_blank" rel="noopener" download>PDF</a>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
