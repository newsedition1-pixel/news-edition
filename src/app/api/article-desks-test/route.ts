import { NextRequest, NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { getSetting } from '@/lib/settings'
import { isNightBackup, NIGHT_BACKUP_KEY, parseList, type NightBackup } from '@/lib/news/nightFix'
import { fetchTrustedArticle } from '@/lib/news/feeds'
import { reviewArticle } from '@/lib/ai/finalDesks'
import { dateInIndia, deskArticleOf, deskSections } from '@/lib/news/finalDeskRun'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Test only, never merged: the final desks read an already published article. Writes nothing and publishes nothing.
 * ?list=1 names the last articles and which have a saved version from before a fix (no model call).
 * ?material=<slug> only reads the source report (no model call). ?slug=<slug>[&old=1][&title=][&desc=] asks the desks (costs money).
 */
export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview') return new NextResponse(null, { status: 404 })
  const q = request.nextUrl.searchParams
  const backups = parseList<NightBackup>(await getSetting(NIGHT_BACKUP_KEY), isNightBackup)
  if (q.get('list')) {
    const rows = await db.select({ slug: articles.slug, title: articles.title, at: articles.publishedAt, status: articles.status }).from(articles).where(eq(articles.isAiGenerated, true)).orderBy(desc(articles.publishedAt)).limit(70)
    return NextResponse.json({ rows, backups: backups.map((b) => ({ slug: b.slug, at: b.at })) })
  }
  const slug = q.get('slug') ?? q.get('material') ?? ''
  const [r] = await db.select().from(articles).where(eq(articles.slug, slug)).limit(1)
  if (!r || !r.sourceUrl) return NextResponse.json({ error: 'no such article' }, { status: 404 })
  const why: { reason?: string } = {}
  const report = await fetchTrustedArticle(r.sourceUrl, why)
  if (!report) return NextResponse.json({ slug, error: `source not readable: ${why.reason ?? '?'}` }, { status: 502 })
  const grep = q.get('grep')
  if (q.get('material')) return NextResponse.json({ slug, words: report.wordCount, paywalled: report.paywalled, ...(grep ? { found: [...report.text.matchAll(new RegExp(`.{0,40}${grep.replace(/[^\w ,.]/g, '.')}.{0,40}`, 'gi'))].slice(0, 5).map((m) => m[0]) } : {}) })
  if (process.env.DESK_TEST_OFF === '1' || q.get('go') !== 'approved') return NextResponse.json({ error: 'paid test: needs the owner\'s yes' }, { status: 403 })
  const old = q.get('old') ? backups.find((b) => b.slug === slug) : undefined
  const [cat] = r.categoryId ? await db.select({ slug: categories.slug }).from(categories).where(eq(categories.id, r.categoryId)).limit(1) : []
  const section = q.get('section') ?? cat?.slug ?? ''
  const row = { ...r, title: q.get('title') ?? r.title, seoTitle: q.get('seo') ?? r.seoTitle, seoDescription: q.get('desc') ?? r.seoDescription, excerpt: q.get('excerpt') ?? r.excerpt, ...(old ? { content: old.content, faqs: old.faqs } : {}) }
  const sections = (await deskSections(section)).map((c) => ({ slug: c.slug, name: c.name }))
  const started = Date.now()
  const day = dateInIndia(r.publishedAt ?? new Date())
  const review = await reviewArticle(deskArticleOf(row, section), { material: `${day}\n\n${report.text}\n\n${report.description ?? ''}`, sections, today: day }, { deadline: started + 280_000, model: q.get('model') ?? undefined, lightModel: q.get('light') ?? undefined, effort: q.get('effort') ?? undefined })
  return NextResponse.json({ slug, old: !!old, title: row.title, ms: Date.now() - started, outcome: review.outcome, reasons: review.reasons, changes: review.changes, verdicts: review.verdicts, tokens: review.tokens, usd: Object.entries(review.tokens).reduce((n, [m, [i, c, o]]) => n + (/luna/.test(m) ? (i - c) * 0.1 + c * 0.01 + o * 0.5 : (i - c) * 1 + c * 0.05 + o * 5) / 1e6, 0) })
}
