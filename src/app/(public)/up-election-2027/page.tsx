import type { Metadata } from 'next'
import Link from 'next/link'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { and, desc, eq, gte } from 'drizzle-orm'
import { ArticleCard } from '@/components/news/ArticleCard'
import { GoogleFavorite } from '@/components/news/GoogleFavorite'
import { breadcrumbJsonLd, siteUrl, staticPageMetadata } from '@/lib/seo'
import { formatDate } from '@/lib/utils'
import {
  FIXED_FACTS, MIN_STORIES_TO_INDEX, MOVING_FACTS, STATUS_CHECKED_ON, UP_ELECTION_PATH, VOTER_STEPS, isUpElectionStory, statusFresh,
} from '@/lib/upElection'
import styles from './page.module.scss'

/** Uttar Pradesh election 2027: every story of ours, the dated facts and how to check the voter list (lib/upElection.ts). */
export const revalidate = 600

const TITLE = 'UP Election 2027: News, Dates, Voter List'
const DESCRIPTION = 'Uttar Pradesh assembly election 2027: the latest news, what is announced and what is not, and how to check your name on the voter list on the official site.'
const WINDOW_DAYS = 90
const MAX_STORIES = 24

async function stories() {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000)
  const rows = await db.select({
    id: articles.id, title: articles.title, slug: articles.slug,
    excerpt: articles.excerpt, coverImage: articles.coverImage,
    coverImageAlt: articles.coverImageAlt, coverImagePublicId: articles.coverImagePublicId,
    content: articles.content, status: articles.status, isFeatured: articles.isFeatured,
    isBreaking: articles.isBreaking, tags: articles.tags, seoTitle: articles.seoTitle,
    seoDescription: articles.seoDescription, viewCount: articles.viewCount,
    publishedAt: articles.publishedAt, createdAt: articles.createdAt, updatedAt: articles.updatedAt,
    categoryId: categories.id, categoryName: categories.name, categorySlug: categories.slug, categoryColor: categories.color,
    authorId: users.id, authorName: users.name, authorImage: users.image,
  })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .leftJoin(users, eq(articles.authorId, users.id))
    .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, since)))
    .orderBy(desc(articles.publishedAt))
    .limit(600)
  return rows.filter(isUpElectionStory).slice(0, MAX_STORIES)
}

export async function generateMetadata(): Promise<Metadata> {
  const list = await stories()
  return {
    ...staticPageMetadata(TITLE, DESCRIPTION, UP_ELECTION_PATH),
    ...(list.length < MIN_STORIES_TO_INDEX && { robots: { index: false, follow: true } }),
  }
}

export default async function UpElectionPage() {
  const list = await stories()
  const fresh = statusFresh()
  const facts = [...(fresh ? MOVING_FACTS : []), ...FIXED_FACTS]
  const url = `${siteUrl}${UP_ELECTION_PATH}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: TITLE,
    description: DESCRIPTION,
    url,
    inLanguage: 'en-IN',
    ...(list.length > 0 && {
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: list.slice(0, 10).map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: `${siteUrl}/article/${a.slug}`, name: a.title })),
      },
    }),
  }
  const crumbs = breadcrumbJsonLd([{ name: 'Home', url: siteUrl }, { name: 'UP Election 2027', url }])

  return (
    <div className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs).replace(/</g, '\\u003c') }} />

      <header className={styles.header}>
        <h1 className={styles.title}>Uttar Pradesh election 2027</h1>
        <p className={styles.lead}>
          All our reports on the Uttar Pradesh assembly election in one place, with what has been announced so far and how to check
          your name on the voter list.
        </p>
        <GoogleFavorite />
      </header>

      <section className={styles.facts} aria-label="Key facts">
        <h2 className={styles.heading}>At a glance</h2>
        <dl className={styles.factList}>
          {facts.map((f) => (
            <div key={f.label} className={styles.fact}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
        {fresh && <p className={styles.checked}>Checked on {formatDate(`${STATUS_CHECKED_ON}T12:00:00+05:30`, { timeZone: 'Asia/Kolkata' })}</p>}
      </section>

      <section aria-label="Latest stories">
        <h2 className={styles.heading}>Latest stories</h2>
        {list.length > 0 ? (
          <div className={styles.grid}>
            {list.map((r, i) => (
              <ArticleCard key={r.id} priority={i < 3} article={{
                ...r,
                status: r.status as 'published',
                category: r.categoryId ? { id: r.categoryId, name: r.categoryName!, slug: r.categorySlug!, color: r.categoryColor! } : null,
                author: r.authorId ? { id: r.authorId, name: r.authorName!, image: r.authorImage } : null,
              }} />
            ))}
          </div>
        ) : (
          <p className={styles.lead}>No election stories yet. See all <Link href="/uttar-pradesh-news">Uttar Pradesh news</Link>.</p>
        )}
      </section>

      <section className={styles.steps} aria-label="How to check the voter list">
        <h2 className={styles.heading}>How to check your name on the UP voter list</h2>
        <ol className={styles.stepList}>
          {VOTER_STEPS.map((s) => (
            <li key={s.title}>
              <strong>{s.title}.</strong> {s.text}
              {s.link && <> <a href={s.link.href} target="_blank" rel="noopener noreferrer">{s.link.label}</a></>}
            </li>
          ))}
        </ol>
      </section>

      <p className={styles.more}>
        More: <Link href="/uttar-pradesh-news">Uttar Pradesh news</Link> · <Link href="/politics">Politics</Link> · <Link href="/corrections">Report a correction</Link>
      </p>
    </div>
  )
}
