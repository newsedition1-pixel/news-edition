import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, gt } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { articleHealth } from '@/lib/news/contentFix'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * Read-only list of weak published articles (owner request 24 Dec 2026, after AdSense said "Low-value content"),
 * run in pages by the `article-health.yml` workflow (GitHub OIDC; or the CRON_SECRET). Nothing is changed: the list
 * is for the owner to decide which articles to rewrite, hide from search or take down.
 *
 * GET ?after=<article id>&limit=<n> checks the next published articles by id and answers with the weak ones
 * (score 0-5, reasons) and the id to continue from (null at the end).
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'article-health.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const params = request.nextUrl.searchParams
  const after = Math.max(0, Number(params.get('after') ?? 0) || 0)
  const limit = Math.min(500, Math.max(1, Number(params.get('limit') ?? 200) || 200))
  try {
    const rows = await db
      .select({ id: articles.id, slug: articles.slug, title: articles.title, content: articles.content, faqs: articles.faqs, ai: articles.isAiGenerated, publishedAt: articles.publishedAt })
      .from(articles)
      .where(and(eq(articles.status, 'published'), gt(articles.id, after)))
      .orderBy(asc(articles.id))
      .limit(limit)
    const weak = rows.flatMap((r) => {
      const h = articleHealth({ title: r.title, content: r.content, faqs: r.faqs })
      return h.weak ? [{ id: r.id, slug: r.slug, ai: r.ai, publishedAt: r.publishedAt, score: h.score, reasons: h.reasons }] : []
    })
    return NextResponse.json({ checked: rows.length, weak, next: rows.length === limit ? rows[rows.length - 1].id : null })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }, { status: 500 })
  }
}
