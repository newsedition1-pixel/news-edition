import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { fetchTrustedArticle } from '@/lib/news/feeds'
import { rewriteVerified } from '@/lib/news/pipeline'
import { writePackage } from '@/lib/newsroom/packageRun'
import { writeXDraft } from '@/lib/social/xwriter'
import { checkImageForBrandLogo } from '@/lib/ai/logoCheck'
import { translateClip } from '@/lib/ai/clipStatement'
import { getNewsWordLength } from '@/lib/settings'
import { buildGraphicSystemPrompt, buildGraphicUserText, graphicHints, parseGraphicVerdict } from '@/lib/reel/graphicPure'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Test only, never merged: the new text models do the site's jobs once, for an article that is already published. Writes and publishes
 * nothing. ?job=article|package|tweet|logo|clip&slug=<published slug>&go=approved. Without go=approved nothing is asked of a model.
 */
export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview') return new NextResponse(null, { status: 404 })
  const q = request.nextUrl.searchParams
  const [r] = await db.select().from(articles).where(eq(articles.slug, q.get('slug') ?? '')).limit(1)
  if (!r) return NextResponse.json({ error: 'no such article' }, { status: 404 })
  const job = q.get('job') ?? 'article'
  const report = job === 'article' && r.sourceUrl ? await fetchTrustedArticle(r.sourceUrl) : null
  if (job === 'article' && !report) return NextResponse.json({ error: 'source not readable' }, { status: 502 })
  if (q.get('go') !== 'approved') return NextResponse.json({ free: true, job, sourceWords: report?.wordCount ?? null })

  // Tokens of every model call this request makes.
  const usage: { model: string; in: number; cached: number; out: number; ms: number; status: number; error?: string }[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const started = Date.now()
    const res = await real(input, init)
    if (url.includes('api.openai.com/v1/chat')) {
      const d = await res.clone().json().catch(() => null)
      usage.push({ model: d?.model ?? '?', in: d?.usage?.prompt_tokens ?? 0, cached: d?.usage?.prompt_tokens_details?.cached_tokens ?? 0, out: d?.usage?.completion_tokens ?? 0, ms: Date.now() - started, status: res.status, ...(res.ok ? {} : { error: String(d?.error?.message ?? '').slice(0, 200) }) })
    }
    return res
  }) as typeof fetch
  const started = Date.now()
  let out: unknown
  try {
    const cats = await db.select({ id: categories.id, slug: categories.slug, name: categories.name }).from(categories).where(eq(categories.isActive, true))
    const cat = cats.find((c) => c.id === r.categoryId)
    if (job === 'article' && report) {
      const v = await rewriteVerified({ title: r.title, sources: [{ name: report.publisher.name, url: report.finalUrl, title: r.title }] }, [report], [], 'statement',
        { categories: cats, wordLength: await getNewsWordLength(), faqCount: 3, imageMode: 'licensed_first', uploadedBy: 'test' }, 'enforce')
      out = { article: v.article, content: v.content, faqs: v.faqs, attempts: v.attempts, quality: v.report, audit: v.audit }
    } else if (job === 'package') {
      out = await writePackage({ ...r, categoryName: cat?.name ?? null, categorySlug: cat?.slug ?? null } as never, started + 200_000)
    } else if (job === 'tweet') {
      out = await writeXDraft({ title: r.title, excerpt: r.excerpt, url: `https://newsedition.in/article/${r.slug}`, tags: [], categorySlug: cat?.slug ?? null, categoryName: cat?.name ?? null, imageUrl: r.coverImage, content: r.content }, false)
    } else if (job === 'logo' && r.coverImage) {
      out = await checkImageForBrandLogo(r.coverImage)
    } else if (job === 'graphic' && r.coverImage) {
      // The same request as /api/reel-post/graphic-check makes, on the article's cover twice.
      const img = Buffer.from(await (await real(r.coverImage)).arrayBuffer()).toString('base64')
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model: 'gpt-6.1-terra',
          messages: [
            { role: 'system', content: buildGraphicSystemPrompt() },
            { role: 'user', content: [{ type: 'text', text: buildGraphicUserText(r.title, graphicHints(r.title), 2) }, ...[img, img].map((f) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${f}`, detail: 'low' } }))] },
          ],
          response_format: { type: 'json_object' },
          max_completion_tokens: 3000,
          reasoning_effort: 'low',
        }),
      })
      const d = await res.json()
      out = { verdict: parseGraphicVerdict(d.choices?.[0]?.message?.content) }
    } else if (job === 'clip') {
      out = await translateClip({ title: q.get('title') ?? r.title, text: q.get('text') ?? r.excerpt ?? '' })
    }
  } catch (e) {
    out = { error: e instanceof Error ? e.message.slice(0, 1500) : String(e) }
  } finally {
    globalThis.fetch = real
  }
  const price: Record<string, [number, number, number]> = { terra: [1, 0.05, 5], luna: [0.1, 0.01, 0.5] }
  const usd = usage.reduce((s, u) => {
    const p = price[u.model.includes('luna') ? 'luna' : 'terra']
    return s + ((u.in - u.cached) * p[0] + u.cached * p[1] + u.out * p[2]) / 1e6
  }, 0)
  return NextResponse.json({ job, slug: r.slug, ms: Date.now() - started, usd: Number(usd.toFixed(5)), usage, out })
}
