import type { Metadata } from 'next'
import Image from 'next/image'
import { siteUrl, staticPageMetadata } from '@/lib/seo'
import { latestIansShorts } from '@/lib/youtube/channelShorts'
import styles from '../static.module.scss'
import v from './page.module.scss'

/**
 * Videos (30 Dec 2026 growth plan, owner "haan krdo"): the channel's latest Hindi Shorts in which leaders speak in their own words,
 * and the "आमने-सामने" and "आज UP में क्या हुआ" packages, read from YouTube every 15 minutes. Each opens on YouTube, so a view
 * there counts for the channel. No agency credit (owner's rule).
 */
export const revalidate = 900

const DESCRIPTION = 'Short Hindi videos from NewsEdition: Uttar Pradesh and national leaders in their own words, and the day\'s biggest UP stories in under a minute.'
export const metadata: Metadata = staticPageMetadata('Videos', DESCRIPTION, '/videos')

const YT_CHANNEL = 'https://www.youtube.com/@newsedition1'

function when(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

export default async function VideosPage() {
  const shorts = await latestIansShorts(24)
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'NewsEdition videos',
    url: `${siteUrl}/videos`,
    itemListElement: shorts.map((s, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'VideoObject',
        name: s.title,
        description: s.title,
        thumbnailUrl: s.thumb,
        uploadDate: s.publishedAt,
        embedUrl: `https://www.youtube.com/embed/${s.id}`,
        contentUrl: `https://www.youtube.com/shorts/${s.id}`,
        inLanguage: 'hi',
      },
    })),
  }
  return (
    <div className={styles.page}>
      {shorts.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />}
      <header className={styles.hero}>
        <span className={styles.eyebrow}>Videos</span>
        <h1 className={styles.title}>Leaders in their own words</h1>
        <p className={styles.lead}>
          Short Hindi videos from the NewsEdition desk: what Uttar Pradesh and national leaders said today, side by side when they
          disagree, and every evening the day&apos;s biggest UP stories in under a minute. New videos arrive through the day.
        </p>
        <a className={v.subscribe} href={`${YT_CHANNEL}?sub_confirmation=1`} target="_blank" rel="noopener">Subscribe on YouTube</a>
      </header>
      {shorts.length === 0 ? (
        <p className={styles.lead}>
          New videos are on their way. Meanwhile, watch them on <a href={YT_CHANNEL} target="_blank" rel="noopener">our YouTube channel</a>.
        </p>
      ) : (
        <div className={v.grid}>
          {shorts.map((s) => (
            <a key={s.id} className={v.card} href={`https://www.youtube.com/shorts/${s.id}`} target="_blank" rel="noopener" lang="hi">
              <div className={v.thumb}>
                <Image src={s.thumb} alt={s.title} fill sizes="(max-width: 600px) 50vw, 200px" />
                <span className={v.play}>▶ Watch</span>
              </div>
              <div className={v.cardTitle}>{s.title}</div>
              <div className={v.when}>{when(s.publishedAt)}</div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
