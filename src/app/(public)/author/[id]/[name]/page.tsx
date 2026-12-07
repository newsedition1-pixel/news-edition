import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { headers } from 'next/headers'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { eq, and, desc, count } from 'drizzle-orm'
import { fallbackAuthorBio } from '@/lib/authors'
import { auth } from '@/lib/auth'
import { ArticleCard } from '@/components/news/ArticleCard'
import { slugify } from '@/lib/utils'
import {
  siteUrl, SITE_NAME, SITE_LOCALE, TWITTER_HANDLE, DEFAULT_OG_IMAGE, pageAlternates, cleanName, publisherJsonLd, authorRoleLabel,
  profileUrls, pageParam, pagedUrl, authorDescription,
} from '@/lib/seo'
import styles from './page.module.scss'

interface Props {
  params: Promise<{ id: string; name: string }>
  searchParams: Promise<{ page?: string }>
}

// Articles per author page. Until Dec 2026 every article was on one page (Sanjay Kumar: 80 cards, 487 KB of HTML,
// growing by about 20 cards a week per author); later pages are /author/{id}/{name}?page=2, each its own canonical
// like the category pages.
const PAGE_SIZE = 24

async function getAuthor(id: string) {
  const [user] = await db.select({
    id: users.id, name: users.name, image: users.image, role: users.role,
    bio: users.bio, twitterUrl: users.twitterUrl, facebookUrl: users.facebookUrl,
    instagramUrl: users.instagramUrl, linkedinUrl: users.linkedinUrl,
    websiteUrl: users.websiteUrl, createdAt: users.createdAt,
  }).from(users).where(eq(users.id, id)).limit(1)
  return user ?? null
}

function authorArticlesWhere(authorId: string) {
  return and(eq(articles.authorId, authorId), eq(articles.status, 'published'))
}

async function countAuthorArticles(authorId: string) {
  const [row] = await db.select({ n: count() }).from(articles).where(authorArticlesWhere(authorId))
  return Number(row?.n ?? 0)
}

/** Names of the sections an author publishes in most, most first (for the profile written when there is no bio). */
async function getTopCategories(authorId: string) {
  const rows = await db.select({ name: categories.name, n: count() })
    .from(articles)
    .innerJoin(categories, eq(articles.categoryId, categories.id))
    .where(authorArticlesWhere(authorId))
    .groupBy(categories.name)
    .orderBy(desc(count()))
    .limit(3)
  return rows.map((r) => r.name)
}

// The article body is not selected: the cards show title, excerpt and picture only.
async function getAuthorArticles(authorId: string, page: number) {
  return db.select({
    id: articles.id, title: articles.title, slug: articles.slug,
    excerpt: articles.excerpt, coverImage: articles.coverImage,
    coverImageAlt: articles.coverImageAlt, coverImagePublicId: articles.coverImagePublicId,
    status: articles.status,
    isFeatured: articles.isFeatured, isBreaking: articles.isBreaking,
    tags: articles.tags, seoTitle: articles.seoTitle, seoDescription: articles.seoDescription,
    viewCount: articles.viewCount, publishedAt: articles.publishedAt,
    createdAt: articles.createdAt, updatedAt: articles.updatedAt,
    categoryId: categories.id, categoryName: categories.name,
    categorySlug: categories.slug, categoryColor: categories.color,
    authorId: users.id, authorName: users.name, authorImage: users.image,
  })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .leftJoin(users, eq(articles.authorId, users.id))
    .where(authorArticlesWhere(authorId))
    .orderBy(desc(articles.publishedAt), desc(articles.id))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE)
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ id }, { page: pageStr }] = await Promise.all([params, searchParams])
  const author = await getAuthor(id)
  if (!author) return { title: 'Author Not Found' }
  const page = pageParam(pageStr)
  const name = cleanName(author.name)
  const total = await countAuthorArticles(id)
  // Each page is its own canonical (page 2 must not canonicalise to page 1, or the articles that only appear
  // there lose their crawl path).
  const url = pagedUrl(`${siteUrl}/author/${id}/${slugify(author.name)}`, page)
  const description = authorDescription(name, author.bio)
  return {
    title: `${name} – Articles & Profile${page > 1 ? ` – Page ${page}` : ''}`,
    description,
    // An author with no published article is an empty page: keep it out of the index (AdSense "low value" pages).
    ...(total === 0 && { robots: { index: false, follow: true } }),
    alternates: pageAlternates(url),
    // Setting openGraph drops the inherited share image, so it is listed again.
    openGraph: {
      type: 'profile', url, siteName: SITE_NAME, locale: SITE_LOCALE, title: `${name} | ${SITE_NAME}`, description,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: { card: 'summary', site: TWITTER_HANDLE, title: `${name} | ${SITE_NAME}`, description, images: [DEFAULT_OG_IMAGE.url] },
  }
}

export default async function AuthorPage({ params, searchParams }: Props) {
  const [{ id, name }, { page: pageStr }] = await Promise.all([params, searchParams])
  const page = pageParam(pageStr)
  const [author, authorArticles, total, topCategories, session] = await Promise.all([
    getAuthor(id),
    getAuthorArticles(id, page),
    countAuthorArticles(id),
    getTopCategories(id),
    auth.api.getSession({ headers: await headers() }),
  ])
  if (!author) notFound()

  const canonical = slugify(author.name)
  if (name !== canonical) redirect(pagedUrl(`/author/${id}/${canonical}`, page))
  // A page past the last one is not a page.
  if (page > 1 && authorArticles.length === 0) notFound()
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const listPath = `/author/${id}/${canonical}`

  const isOwnProfile = session?.user?.id === author.id
  const initial = author.name.charAt(0).toUpperCase()
  const roleLabel = authorRoleLabel(author.role, author.name)
  const authorUrl = `${siteUrl}/author/${author.id}/${canonical}`
  // No bio written yet: a short factual profile from the database (role, article count, main sections).
  const bio = author.bio?.trim() || fallbackAuthorBio({ name: cleanName(author.name), roleLabel, total, topCategories })

  // Profile links only: share-tracking parameters removed, invite/share links left out (see profileUrls).
  const sameAs = profileUrls([author.twitterUrl, author.facebookUrl, author.instagramUrl, author.linkedinUrl, author.websiteUrl])

  const personLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': `${authorUrl}#person`,
    name: cleanName(author.name),
    url: authorUrl,
    ...(author.image && { image: { '@type': 'ImageObject', url: author.image } }),
    description: bio,
    jobTitle: roleLabel,
    ...(topCategories.length > 0 && { knowsAbout: topCategories }),
    worksFor: publisherJsonLd(),
    ...(sameAs.length > 0 && { sameAs }),
  }

  const socialLinks = [
    { url: author.twitterUrl, label: 'X (Twitter)', icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.737-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
    )},
    { url: author.facebookUrl, label: 'Facebook', icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
    )},
    { url: author.instagramUrl, label: 'Instagram', icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/></svg>
    )},
    { url: author.linkedinUrl, label: 'LinkedIn', icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>
    )},
    { url: author.websiteUrl, label: 'Website', icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
    )},
  ].filter((s) => s.url)

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(personLd) }} />
    <div className={styles.page}>
      {/* Hero */}
      <div className={styles.hero}>
        <div className={styles.avatar}>
          {author.image ? (
            <Image src={author.image} alt={cleanName(author.name)} width={100} height={100} />
          ) : <span>{initial}</span>}
        </div>

        <div className={styles.heroInfo}>
          <div className={styles.nameRow}>
            <h1 className={styles.name}>{cleanName(author.name)}</h1>
            {isOwnProfile && (
              <Link href="/settings/profile" className={styles.editBtn}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                </svg>
                Edit Profile
              </Link>
            )}
          </div>

          <span className={styles.roleBadge}>{roleLabel}</span>

          <p className={styles.bio}>{bio}</p>

          <div className={styles.stats}>
            <span className={styles.statItem}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
              {total} {total === 1 ? 'article' : 'articles'}
            </span>
          </div>

          {socialLinks.length > 0 && (
            <div className={styles.social}>
              {socialLinks.map((s) => (
                <a
                  key={s.label}
                  href={s.url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.socialLink}
                  title={s.label}
                  aria-label={s.label}
                >
                  {s.icon}
                </a>
              ))}
            </div>
          )}

          {!author.bio && !socialLinks.length && isOwnProfile && (
            <p className={styles.emptyHint}>
              <Link href="/settings/profile">Complete your profile</Link> to add a bio and social links.
            </p>
          )}
        </div>
      </div>

      <div className={styles.divider} />

      <h2 className={styles.sectionTitle}>
        Articles by {cleanName(author.name)}{page > 1 ? ` – page ${page}` : ''}
      </h2>

      {authorArticles.length === 0 ? (
        <div className={styles.empty}>
          <p>No published articles yet.</p>
          <Link href="/" className={styles.backLink}>← Back to Home</Link>
        </div>
      ) : (
        <>
        <div className={styles.grid}>
          {authorArticles.map((a) => (
            <ArticleCard
              key={a.id}
              article={{
                ...a,
                content: '',
                status: a.status as 'published',
                category: a.categoryId ? { id: a.categoryId, name: a.categoryName!, slug: a.categorySlug!, color: a.categoryColor! } : null,
                author: a.authorId ? { id: a.authorId, name: a.authorName!, image: a.authorImage } : null,
              }}
            />
          ))}
        </div>
        {lastPage > 1 && (
          <nav className={styles.pagination} aria-label={`More articles by ${cleanName(author.name)}`}>
            {page > 1 && (
              <Link href={pagedUrl(listPath, page - 1)} className={styles.pageBtn}>← Newer</Link>
            )}
            <span className={styles.pageInfo}>Page {page} of {lastPage}</span>
            {page < lastPage && (
              <Link href={pagedUrl(listPath, page + 1)} className={styles.pageBtn}>Older →</Link>
            )}
          </nav>
        )}
        </>
      )}
    </div>
    </>
  )
}
