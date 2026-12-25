import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Row = typeof articles.$inferSelect

interface Fix {
  slug: string
  what: string
  apply: (r: Row) => Promise<Partial<Row> | null>
}

function replaceAll(text: string | null, pairs: [RegExp, string][]): string | null {
  if (text === null) return null
  return pairs.reduce((t, [re, to]) => t.replace(re, to), text)
}

// 25 Dec 2026 check: the 70 to 80 per cent share comes only from what traders told reporters, and no official figure could
// be found. The article's own opening already says construction materials fill most of a vessel's cargo, so the sentence
// keeps that and the number goes; nothing new is added.
const LAKSHADWEEP: [RegExp, string][] = [
  [/construction supplies usually make up 70% to 80% of a ship(['’])s cargo/g, 'construction supplies usually make up most of a ship$1s cargo'],
  [/\s*\(?\b70\s*(?:%|per cent|percent)?\s*(?:to|-|–)\s*80\s*(?:%|per cent|percent)\)?/g, ' most'],
]

/**
 * One-off fixes from the 25 Dec 2026 morning check, approved by the owner ("Haan, fix karo"): the unsourced cargo share
 * leaves the Lakshadweep article, and the Delhi court case filed under Uttar Pradesh (the complainant grew up in Ambedkar
 * Nagar) moves to the Delhi section, whose byline is the same Amit Gautam. The wrong "Uttar Pradesh" links are taken out
 * on every article by the article page itself (contentFix.ts unlinkBroadAnchors), so they need no fix here. The fixes
 * of 24 Dec 2026 ran once and are done (run 51619863017). GitHub OIDC (`article-fixes.yml`, master only).
 * GET ?apply=1 makes the changes; without it, it only reports.
 */
const FIXES: Fix[] = [
  {
    slug: 'lakshadweeps-new-construction-rules-disrupt-supply-chains-prices-rise',
    what: 'removed the unsourced "70% to 80% of a ship\'s cargo" figure',
    apply: async (r) => {
      const content = replaceAll(r.content, LAKSHADWEEP) ?? r.content
      const excerpt = replaceAll(r.excerpt, LAKSHADWEEP)
      const seoDescription = replaceAll(r.seoDescription, LAKSHADWEEP)
      const faqs = r.faqs?.map((f) => ({ question: f.question, answer: replaceAll(f.answer, LAKSHADWEEP) ?? f.answer })) ?? null
      if (content === r.content && excerpt === r.excerpt && seoDescription === r.seoDescription && JSON.stringify(faqs) === JSON.stringify(r.faqs)) return null
      return { content, excerpt, seoDescription, faqs }
    },
  },
  {
    slug: 'ambedkar-nagar-lawyers-complaint-sparks-sonia-gandhi-voter-list-fir',
    what: 'moved from Uttar Pradesh to Delhi',
    apply: async (r) => {
      const [delhi] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'delhi-news')).limit(1)
      if (!delhi || r.categoryId === delhi.id) return null
      return { categoryId: delhi.id }
    },
  },
]

export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'article-fixes.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const apply = request.nextUrl.searchParams.get('apply') === '1'
  const results: { slug: string; what: string; result: string }[] = []
  for (const f of FIXES) {
    try {
      const [row] = await db.select().from(articles).where(eq(articles.slug, f.slug)).limit(1)
      if (!row) {
        results.push({ slug: f.slug, what: f.what, result: 'not found' })
        continue
      }
      if (!apply) {
        results.push({ slug: f.slug, what: f.what, result: `would check (status ${row.status})` })
        continue
      }
      const change = await f.apply(row)
      if (!change) {
        results.push({ slug: f.slug, what: f.what, result: 'nothing to change' })
        continue
      }
      await db.update(articles).set({ ...change, updatedAt: row.updatedAt }).where(eq(articles.id, row.id))
      revalidatePath(`/article/${row.slug}`)
      results.push({ slug: f.slug, what: f.what, result: 'done' })
    } catch (e) {
      results.push({ slug: f.slug, what: f.what, result: `failed: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}` })
    }
  }
  revalidatePath('/')
  return NextResponse.json({ apply, results })
}
