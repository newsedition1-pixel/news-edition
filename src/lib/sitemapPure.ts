/**
 * Pure helpers for the sitemaps (src/app/sitemap.ts, src/app/news-sitemap.xml/route.ts), unit-tested in sitemapPure.test.ts.
 */

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'

// How long the CDN may keep a news sitemap built from the database (Google News reads it often; 5 minutes as before).
export const NEWS_SITEMAP_CACHE_SECONDS = 300
// A failed build is not cached, and crawlers are asked to come back in a minute.
export const NEWS_SITEMAP_RETRY_SECONDS = 60

/**
 * Headers of /news-sitemap.xml (27 Dec 2026, the pattern of /feed.xml and /llms.txt). The route used ISR
 * (`revalidate = 300`), so the first request after a quiet stretch got the previous copy, and a database failure answered
 * 200 with an EMPTY urlset that was then cached: Google News would read "no stories". Now the route renders per request,
 * the CDN keeps a good copy for 5 minutes, and a failure is a 503 that nobody caches.
 */
export function newsSitemapHeaders(fromDatabase: boolean): Record<string, string> {
  const base = { 'Content-Type': 'application/xml; charset=utf-8' }
  return fromDatabase
    ? { ...base, 'Cache-Control': `public, s-maxage=${NEWS_SITEMAP_CACHE_SECONDS}` }
    : { ...base, 'Cache-Control': 'no-store', 'Retry-After': String(NEWS_SITEMAP_RETRY_SECONDS) }
}

export interface SitemapCategory {
  id: number
  slug: string
  parentId: number | null
}

/**
 * Category pages for sitemap.xml with their lastmod: a category's own newest article, or its subcategories' (a parent page lists
 * them too). A category with no published article at all is left out (27 Dec 2026): Karnataka, Tamil Nadu and Kerala, created on
 * 24 Dec, were listed with no lastmod while their pages showed no story, which search engines read as empty (soft 404) pages.
 * The page is listed again, with its date, as soon as its first story is published.
 */
export function categorySitemapEntries(
  categories: SitemapCategory[],
  latestByCategory: Map<number, Date>,
): { url: string; lastModified: Date }[] {
  const out: { url: string; lastModified: Date }[] = []
  for (const cat of categories) {
    let d = latestByCategory.get(cat.id)
    for (const child of categories) {
      if (child.parentId !== cat.id) continue
      const c = latestByCategory.get(child.id)
      if (c && (!d || c > d)) d = c
    }
    if (d) out.push({ url: `${siteUrl}/${cat.slug}`, lastModified: d })
  }
  return out
}
