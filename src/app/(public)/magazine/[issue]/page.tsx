import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { siteUrl, staticPageMetadata } from '@/lib/seo'
import { issueMeta, SECTIONS } from '@/lib/magazine/issue'
import { getWebIssue, livePublishedSlugs, magazinePublicOn, publicIssues } from '@/lib/magazine/public'
import { issueTitle, monthFromSlug, monthSlug, SECTION_TITLES } from '@/lib/magazine/web'
import styles from '../../static.module.scss'
import m from '../page.module.scss'

/**
 * One issue of the News Edition Magazine (owner 31 Dec 2026): the cover, the editor's note, the month in twelve numbers and every
 * story as its headline and summary, linked to the full article on the site. The magazine's own story text stays in the PDF, so this
 * page repeats no article. No photos but the cover artwork, so no credit lines.
 */
export const revalidate = 600

type Props = { params: Promise<{ issue: string }> }

async function load(slug: string) {
  if (!magazinePublicOn()) return null
  const month = monthFromSlug(slug)
  if (!month) return null
  const entry = (await publicIssues()).find((i) => i.month === month)
  if (!entry) return null
  return { month, entry, web: await getWebIssue(month) }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).issue)
  if (!data) return { title: 'Magazine issue not found', robots: { index: false } }
  const meta = issueMeta(data.month)
  const lead = data.web?.stories[0]
  const description = `${meta.label} issue of the News Edition Monthly Magazine: ${lead ? `${lead.headline}, and ${(data.web?.stories.length ?? 1) - 1} more stories from Uttar Pradesh, India and the world` : 'the month\'s biggest stories'}. Read online or download the PDF.`
  const plain = staticPageMetadata(issueTitle(data.month), description, `/magazine/${monthSlug(data.month)}`)
  const cover = data.entry.cover
  const base: Metadata = cover
    ? { ...plain, openGraph: { ...plain.openGraph, images: [{ url: cover, width: 800, height: 1122, alt: `${meta.label} cover` }] }, twitter: { ...plain.twitter, images: [cover] } }
    : plain
  // Without its stories the page is only a download button: not worth indexing.
  return data.web ? base : { ...base, robots: { index: false, follow: true } }
}

export default async function MagazineIssuePage({ params }: Props) {
  const slug = (await params).issue
  const data = await load(slug)
  if (!data) notFound()
  const { month, entry, web } = data
  const meta = issueMeta(month)
  const live = await livePublishedSlugs((web?.stories ?? []).map((s) => s.slug).filter((s): s is string => !!s))
  const url = `${siteUrl}/magazine/${monthSlug(month)}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'PublicationIssue',
    name: issueTitle(month),
    issueNumber: meta.issue_no,
    url,
    datePublished: entry.createdAt,
    ...(entry.cover ? { image: entry.cover } : {}),
    isPartOf: { '@type': 'Periodical', name: 'News Edition Magazine', url: `${siteUrl}/magazine`, publisher: { '@type': 'Organization', name: 'NewsEdition', url: siteUrl } },
    hasPart: (web?.stories ?? []).filter((s) => s.slug && live.has(s.slug)).map((s) => ({ '@type': 'NewsArticle', headline: s.headline, url: `${siteUrl}/article/${s.slug}` })),
  }
  const mb = entry.bytes ? ` (${(entry.bytes / 1e6).toFixed(0)} MB)` : ''
  return (
    <div className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <div className={m.issueTop}>
        <div className={m.issueCover}>
          {entry.cover ? (
            <Image src={entry.cover} alt={`News Edition Magazine, ${meta.label} cover`} fill priority sizes="260px" />
          ) : (
            <span className={m.coverText}>News Edition<br />{meta.label}</span>
          )}
        </div>
        <header className={styles.hero} style={{ marginBottom: 0 }}>
          <span className={styles.eyebrow}><Link href="/magazine">E-Magazine</Link> · Issue {String(meta.issue_no).padStart(2, '0')}</span>
          <h1 className={styles.title}>{issueTitle(month)}</h1>
          <p className={styles.lead}>The stories that mattered, {meta.period}{entry.pages ? `, in ${entry.pages} print pages` : ''}.</p>
          <div className={m.actions}>
            <a href={entry.url} className={m.button} target="_blank" rel="noopener" download>Download PDF{mb}</a>
            {web && <a href="#stories" className={m.buttonGhost}>Read the stories</a>}
          </div>
          {web && web.editorsNote.length > 0 && (
            <div className={m.note} style={{ marginTop: 24 }}>
              <h2 className={m.sectionTitle}>From the editor</h2>
              {web.editorsNote.map((p, i) => <p key={i}>{p}</p>)}
            </div>
          )}
        </header>
      </div>

      {web && web.numbers.length > 0 && (
        <section aria-label="The month in numbers">
          <h2 className={m.sectionTitle}>The month in numbers</h2>
          <div className={m.numbers}>
            {web.numbers.map((n, i) => (
              <div key={i} className={m.number}>
                <div className={m.numberValue}>{n.value}</div>
                <div className={m.numberLabel}>{n.label}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {web ? (
        <div id="stories">
          {SECTIONS.map((sec) => {
            const list = web.stories.filter((s) => s.section === sec)
            if (!list.length) return null
            return (
              <section key={sec} className={m.section} aria-label={SECTION_TITLES[sec]}>
                <h2 className={m.sectionTitle}>{SECTION_TITLES[sec]}</h2>
                <div className={m.stories}>
                  {list.map((s) => {
                    const href = s.slug && live.has(s.slug) ? `/article/${s.slug}` : null
                    return (
                      <article key={s.id} className={m.story}>
                        {s.kicker && <div className={m.kicker}>{s.kicker}</div>}
                        <h3 className={m.headline}>{href ? <Link href={href}>{s.headline}</Link> : s.headline}</h3>
                        <p className={m.standfirst}>{s.standfirst}</p>
                        {href && <Link href={href} className={m.more}>Read the full story →</Link>}
                      </article>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <p className={styles.lead}>This issue&apos;s stories will be listed here soon. Meanwhile, download the PDF above.</p>
      )}
    </div>
  )
}
