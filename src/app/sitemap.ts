import type { MetadataRoute } from 'next'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { and, eq } from 'drizzle-orm'
import { notThinSql } from '@/lib/thinSql'
import { slugify } from '@/lib/utils'
import { categorySitemapEntries } from '@/lib/sitemapPure'
import { getWebIssue, publicIssues } from '@/lib/magazine/public'
import { monthSlug } from '@/lib/magazine/web'
import { MIN_STORIES_TO_INDEX, UP_ELECTION_PATH, isUpElectionStory } from '@/lib/upElection'

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'

export const revalidate = 3600
export const dynamic = 'force-dynamic'

// Static, evergreen pages. Dates are intentionally omitted: a fake "modified now"
// teaches Google to ignore lastmod for the whole sitemap.
const STATIC_PAGES = ['about', 'team', 'editorial-policy', 'corrections', 'grievance', 'contact', 'advertise', 'careers', 'privacy', 'terms', 'cookies', 'videos']

function latest(a: Date | undefined, b: Date | null | undefined): Date | undefined {
  if (!b) return a
  return !a || b > a ? b : a
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  try {
    // Check if database URL is available
    if (!process.env.DATABASE_URL) {
      console.error('DATABASE_URL not found')
      return getFallbackSitemap()
    }

    const [publishedArticles, activeCategories] = await Promise.all([
      db.select({
        slug: articles.slug,
        title: articles.title,
        tags: articles.tags,
        updatedAt: articles.updatedAt,
        publishedAt: articles.publishedAt,
        categoryId: articles.categoryId,
        authorId: articles.authorId,
      })
        .from(articles)
        // Thin articles are noindex (lib/thin.ts), so they are not listed either.
        .where(and(eq(articles.status, 'published'), notThinSql())),
      db.select({ id: categories.id, slug: categories.slug, parentId: categories.parentId })
        .from(categories)
        .where(eq(categories.isActive, true)),
    ])

    const activeAuthors = await db.selectDistinct({ id: users.id, name: users.name })
      .from(users)
      .innerJoin(articles, eq(articles.authorId, users.id))
      .where(eq(articles.status, 'published'))

    // lastmod must reflect real content changes: latest article activity per category / author / site.
    const latestByCategory = new Map<number, Date>()
    const latestByAuthor = new Map<string, Date>()
    let latestOverall: Date | undefined
    for (const a of publishedArticles) {
      const when = latest(a.publishedAt ?? undefined, a.updatedAt)
      if (!when) continue
      latestOverall = latest(latestOverall, when)
      if (a.categoryId != null) latestByCategory.set(a.categoryId, latest(latestByCategory.get(a.categoryId), when)!)
      if (a.authorId) latestByAuthor.set(a.authorId, latest(latestByAuthor.get(a.authorId), when)!)
    }

    const staticRoutes: MetadataRoute.Sitemap = [
      { url: siteUrl, lastModified: latestOverall, changeFrequency: 'hourly', priority: 1.0 },
      ...STATIC_PAGES.map((p) => ({ url: `${siteUrl}/${p}`, changeFrequency: 'yearly' as const, priority: 0.3 })),
    ]

    // The UP election page (lib/upElection.ts), once it has enough stories of the last 90 days to be indexed.
    const electionSince = Date.now() - 90 * 86_400_000
    const election = publishedArticles.filter((a) => (a.publishedAt?.getTime() ?? 0) >= electionSince && isUpElectionStory(a))
    const topicRoutes: MetadataRoute.Sitemap = election.length >= MIN_STORIES_TO_INDEX
      ? [{ url: `${siteUrl}${UP_ELECTION_PATH}`, lastModified: election.reduce<Date | undefined>((d, a) => latest(d, a.publishedAt), undefined), changeFrequency: 'hourly', priority: 0.9 }]
      : []

    // A parent category page also lists its subcategories' articles; a category with no published story is left out
    // (lib/sitemapPure.ts).
    const categoryRoutes: MetadataRoute.Sitemap = categorySitemapEntries(activeCategories, latestByCategory).map((c) => ({
      ...c,
      changeFrequency: 'hourly',
      priority: 0.8,
    }))

    const articleRoutes: MetadataRoute.Sitemap = publishedArticles.map((a) => ({
      url: `${siteUrl}/article/${a.slug}`,
      lastModified: a.updatedAt,
      changeFrequency: 'weekly',
      priority: 0.9,
    }))

    const authorRoutes: MetadataRoute.Sitemap = activeAuthors.map((a) => ({
      url: `${siteUrl}/author/${a.id}/${slugify(a.name)}`,
      lastModified: latestByAuthor.get(a.id),
      changeFrequency: 'weekly',
      priority: 0.5,
    }))

    // E-Magazine (31 Dec 2026): the list and each issue whose stories are on its page (an issue page with only the PDF is noindex).
    const issues = await publicIssues()
    const withStories = (await Promise.all(issues.map(async (i) => ((await getWebIssue(i.month)) ? i : null)))).filter((i) => i !== null)
    const magazineRoutes: MetadataRoute.Sitemap = withStories.length
      ? [
          { url: `${siteUrl}/magazine`, lastModified: new Date(withStories[0].createdAt), changeFrequency: 'monthly', priority: 0.6 },
          ...withStories.map((i) => ({ url: `${siteUrl}/magazine/${monthSlug(i.month)}`, lastModified: new Date(i.createdAt), changeFrequency: 'yearly' as const, priority: 0.6 })),
        ]
      : []

    return [...staticRoutes, ...topicRoutes, ...categoryRoutes, ...magazineRoutes, ...articleRoutes, ...authorRoutes]
  } catch (error) {
    console.error('Sitemap generation error:', error)
    return getFallbackSitemap()
  }
}

function getFallbackSitemap(): MetadataRoute.Sitemap {
  return [
    { url: siteUrl, lastModified: new Date(), changeFrequency: 'hourly', priority: 1.0 },
  ]
}
