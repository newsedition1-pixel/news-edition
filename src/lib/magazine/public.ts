import 'server-only'
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { getSetting, setSetting } from '@/lib/settings'
import { MAGAZINE_ISSUES_KEY, monthWindow, parseIssues, type MagazineIssue } from './issue'
import { cleanWeb, MAGAZINE_WEB_PREFIX, matchStories, parseWeb, type CandidateArticle, type WebIssue } from './web'

/** The public E-Magazine section. MAGAZINE_PUBLIC=off hides the pages, the menu links and the sitemap entries. */
export function magazinePublicOn(): boolean {
  return (process.env.MAGAZINE_PUBLIC || '').toLowerCase() !== 'off'
}

/** Issues the public may see, newest first ([] when the section is off). */
export async function publicIssues(): Promise<MagazineIssue[]> {
  if (!magazinePublicOn()) return []
  return parseIssues(await getSetting(MAGAZINE_ISSUES_KEY).catch(() => null))
}

export async function getWebIssue(month: string): Promise<WebIssue | null> {
  return parseWeb(await getSetting(`${MAGAZINE_WEB_PREFIX}${month}`).catch(() => null))
}

/** Slugs among these that are still published, so a story never links to an article moved to draft. */
export async function livePublishedSlugs(slugs: string[]): Promise<Set<string>> {
  if (!slugs.length) return new Set()
  const rows = await db.select({ slug: articles.slug }).from(articles).where(and(inArray(articles.slug, slugs.slice(0, 60)), eq(articles.status, 'published')))
  return new Set(rows.map((r) => r.slug))
}

/**
 * Saves the web part of an issue (/api/magazine/web): each story is linked to the article it was written from (its source ids), to
 * the article the approved issue file names, or else (December 2026 has no source ids) to the month's published article that matches
 * its words best. Adds the cover to
 * the issue's entry. Sends nothing.
 */
export async function saveWebIssue(month: string, raw: unknown, cover: string | null): Promise<{ stories: number; linked: number } | null> {
  const web = cleanWeb(month, raw)
  if (!web) return null
  const { from, to } = monthWindow(month)
  const ids = [...new Set(web.stories.flatMap((s) => s.sources))]
  const byId = new Map<number, string>()
  if (ids.length) {
    const rows = await db.select({ id: articles.id, slug: articles.slug }).from(articles).where(and(inArray(articles.id, ids), eq(articles.status, 'published')))
    rows.forEach((r) => byId.set(r.id, r.slug))
  }
  const taken = new Set<number>()
  for (const s of web.stories) {
    const id = s.sources.find((x) => byId.has(x))
    if (id) {
      s.slug = byId.get(id)
      taken.add(id)
    }
  }
  const named = [...new Set(web.stories.flatMap((s) => (!s.slug && s.article ? [s.article] : [])))]
  if (named.length) {
    const rows = await db.select({ id: articles.id, slug: articles.slug }).from(articles).where(and(inArray(articles.slug, named), eq(articles.status, 'published')))
    for (const s of web.stories) {
      const row = s.slug ? undefined : rows.find((r) => r.slug === s.article)
      if (!row) continue
      s.slug = row.slug
      taken.add(row.id)
    }
    console.log(`Magazine ${month}: ${rows.length} of ${named.length} named articles are published`)
  }
  const unlinked = web.stories.filter((s) => !s.slug)
  if (unlinked.length) {
    const candidates: CandidateArticle[] = (
      await db
        .select({ id: articles.id, slug: articles.slug, title: articles.title, excerpt: articles.excerpt, views: articles.viewCount })
        .from(articles)
        .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, from), lt(articles.publishedAt, to)))
        .orderBy(desc(articles.viewCount))
        .limit(3000)
    ).map((r) => ({ ...r, excerpt: r.excerpt ?? '' }))
    const hits = matchStories(unlinked, candidates, taken)
    for (const s of unlinked) s.slug = hits.get(s.id)?.slug
  }
  await setSetting(`${MAGAZINE_WEB_PREFIX}${month}`, JSON.stringify(web))
  if (cover) {
    const list = parseIssues(await getSetting(MAGAZINE_ISSUES_KEY).catch(() => null))
    const next = list.map((i) => (i.month === month ? { ...i, cover } : i))
    if (parseIssues(JSON.stringify(next)).length === next.length) await setSetting(MAGAZINE_ISSUES_KEY, JSON.stringify(next))
  }
  return { stories: web.stories.length, linked: web.stories.filter((s) => s.slug).length }
}
