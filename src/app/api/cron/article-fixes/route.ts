import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { getSetting, setSetting } from '@/lib/settings'
import { cleanCaption } from '@/lib/news/contentFix'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Shared with /api/cron/article-drafts, so "restore" there brings this one back too. */
const DRAFTED_KEY = 'weak_articles_drafted'

type Row = typeof articles.$inferSelect

interface Fix {
  slug: string
  what: string
  apply: (r: Row) => Promise<Partial<Row> | null>
}

function unlinkPhrases(html: string, phrases: RegExp): string {
  return html.replace(/<a href="\/article\/[^"]*">([^<]*)<\/a>/g, (full, text: string) => (phrases.test(text) ? text : full))
}

function replaceAll(text: string | null, pairs: [RegExp, string][]): string | null {
  if (text === null) return null
  return pairs.reduce((t, [re, to]) => t.replace(re, to), text)
}

// The 85 lakh hectares figure contradicts the article's own 40 lakh hectares for all of Madhya Pradesh; no official
// figure for the project could be read (the NVDA site did not answer), so the number is taken out, not replaced.
const NARMADA: [RegExp, string][] = [
  [/delivers a long-awaited irrigation source to 85 lakh hectares in the Vindhya region, impacting 24 lakh families/g, 'brings a long-awaited irrigation source to farmland in the Vindhya region, where 24 lakh families stand to benefit'],
  [/will send Narmada water to 85 lakh hectares in the Vindhya region/g, 'will send Narmada water to farmland in the Vindhya region'],
  [/and boost the productivity of 85 lakh hectares\./g, 'and raise farm output across the region.'],
  [/\s*(?:to|across|over)?\s*85 lakh hectares/g, ''],
]

/**
 * One-off fixes from the 24 Dec 2026 night check, approved by the owner ("AI line bhi hatao" in answer to the list):
 * the housing story goes to draft, the Narmada figure that contradicts the article goes, the Uttarakhand story moves
 * out of the Uttar Pradesh section, two wrong links go, and a "(2)" leaves a caption. GitHub OIDC
 * (`article-fixes.yml`, master only). GET ?apply=1 makes the changes; without it, it only reports.
 */
const FIXES: Fix[] = [
  {
    slug: 'delhis-premium-housing-prices-surge-23-in-2026-north-goa-drops-5',
    what: 'moved to draft',
    apply: async (r) => {
      if (r.status !== 'published') return null
      let ids: number[] = []
      try {
        const v = JSON.parse((await getSetting(DRAFTED_KEY)) ?? '[]')
        ids = Array.isArray(v) ? v : []
      } catch { /* empty list */ }
      await setSetting(DRAFTED_KEY, JSON.stringify([...new Set([...ids, r.id])]))
      return { status: 'draft' }
    },
  },
  {
    slug: 'narmada-water-to-irrigate-vindhya-fields-as-bargi-diversion-project-opens',
    what: 'removed the 85 lakh hectares figure',
    apply: async (r) => {
      const content = replaceAll(r.content, NARMADA) ?? r.content
      const excerpt = replaceAll(r.excerpt, NARMADA)
      const seoDescription = replaceAll(r.seoDescription, NARMADA)
      const faqs = r.faqs?.map((f) => ({ question: f.question, answer: replaceAll(f.answer, NARMADA) ?? f.answer })) ?? null
      if (content === r.content && excerpt === r.excerpt && seoDescription === r.seoDescription && JSON.stringify(faqs) === JSON.stringify(r.faqs)) return null
      return { content, excerpt, seoDescription, faqs }
    },
  },
  {
    slug: 'sp-pushes-for-congress-alliance-in-uttarakhand-as-old-wounds-resurface',
    what: 'moved from Uttar Pradesh News to Politics',
    apply: async (r) => {
      const [politics] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'politics')).limit(1)
      if (!politics || r.categoryId === politics.id) return null
      return { categoryId: politics.id }
    },
  },
  {
    slug: 'ed-files-chargesheet-seeks-1170-crore-jauhar-university-asset-seizure',
    what: 'removed the wrong links on "Enforcement Directorate" and "Allahabad High Court"',
    apply: async (r) => {
      const content = unlinkPhrases(r.content, /enforcement directorate|allahabad high court/i)
      return content === r.content ? null : { content }
    },
  },
  {
    slug: 'iran-lifts-missile-cap-shifts-trade-routes-to-counter-us-naval-blockade',
    what: 'removed "(2)" from the cover caption',
    apply: async (r) => {
      const alt = cleanCaption(r.coverImageAlt)
      return alt === (r.coverImageAlt ?? '') ? null : { coverImageAlt: alt || null }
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
