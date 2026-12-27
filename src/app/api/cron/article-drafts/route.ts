import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { and, asc, eq, gt, inArray, lt } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { articleHealth } from '@/lib/news/contentFix'
import { getSetting, setSetting } from '@/lib/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Ids moved to draft by this route, so they can be put back with one run. */
const KEY = 'weak_articles_drafted'
/** Score 2 or lower in lib/news/contentFix.ts articleHealth: the 318 weakest of the 24 Dec 2026 check. */
const MAX_SCORE = 2
/** Only articles that were in that check (published before it ran); newer ones are not touched. */
const CHECKED_BEFORE = new Date('2026-12-24T11:38:00Z')

async function drafted(): Promise<number[]> {
  try {
    const v = JSON.parse((await getSetting(KEY)) ?? '[]')
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : []
  } catch {
    return []
  }
}

/**
 * Owner decision 24 Dec 2026 ("Draft me hatao"): the weakest published articles of the article-health check (score 2
 * or lower) go back to draft, so readers and AdSense no longer see them. Nothing is deleted and the publish date is
 * kept. Run by `article-drafts.yml` (GitHub OIDC, master only) in pages.
 *
 * GET ?mode=check|draft|restore&after=<id>&limit=<n>
 *   check   : counts what `draft` would move, changes nothing
 *   draft   : moves this page's weak articles to draft and records their ids
 *   restore : publishes again every id recorded by `draft` (one call)
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'article-drafts.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const params = request.nextUrl.searchParams
  const mode = params.get('mode') ?? 'check'
  try {
    if (mode === 'restore') {
      const ids = await drafted()
      if (ids.length === 0) return NextResponse.json({ restored: 0, next: null })
      const rows = await db.update(articles).set({ status: 'published' }).where(and(inArray(articles.id, ids), eq(articles.status, 'draft'))).returning({ slug: articles.slug })
      rows.forEach((r) => revalidatePath(`/article/${r.slug}`))
      revalidatePath('/')
      await setSetting(KEY, '[]')
      return NextResponse.json({ restored: rows.length, next: null })
    }
    if (mode !== 'check' && mode !== 'draft') return NextResponse.json({ error: 'mode must be check, draft or restore' }, { status: 400 })
    const after = Math.max(0, Number(params.get('after') ?? 0) || 0)
    const limit = Math.min(500, Math.max(1, Number(params.get('limit') ?? 200) || 200))
    const rows = await db
      .select({ id: articles.id, slug: articles.slug, title: articles.title, content: articles.content, faqs: articles.faqs })
      .from(articles)
      .where(and(eq(articles.status, 'published'), gt(articles.id, after), lt(articles.publishedAt, CHECKED_BEFORE)))
      .orderBy(asc(articles.id))
      .limit(limit)
    const weak = rows.filter((r) => articleHealth({ title: r.title, content: r.content, faqs: r.faqs }).score <= MAX_SCORE)
    let moved = 0
    if (mode === 'draft' && weak.length > 0) {
      const ids = weak.map((r) => r.id)
      // Record first, so a failure half-way never leaves a drafted article that restore does not know about.
      await setSetting(KEY, JSON.stringify([...new Set([...(await drafted()), ...ids])]))
      const updated = await db.update(articles).set({ status: 'draft' }).where(and(inArray(articles.id, ids), eq(articles.status, 'published'))).returning({ slug: articles.slug })
      moved = updated.length
      updated.forEach((r) => revalidatePath(`/article/${r.slug}`))
      revalidatePath('/')
    }
    return NextResponse.json({ checked: rows.length, weak: weak.length, moved, slugs: weak.map((r) => r.slug), next: rows.length === limit ? rows[rows.length - 1].id : null })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }, { status: 500 })
  }
}
