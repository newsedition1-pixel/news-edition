import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { deskForSlug, pickAuthorId } from '@/lib/news/desks'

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

// 25 Dec 2026 night check. The toll of "at least 42" is given with no one's name, and reports of those days give other counts
// (33, 34, 36 bodies recovered), so the number goes and nothing new is put in its place.
const KOLKATA_TOLL: [RegExp, string][] = [
  [/the Chinakuri coal mine accident that killed at least 42 miners/g, 'the deadly Chinakuri coal mine accident'],
  [/to mourn the loss of at least 42 miners in the Chinakuri coal mine tragedy/g, 'to mourn the miners killed in the Chinakuri coal mine tragedy'],
  [/,?\s*(?:that|which)?\s*killed at least 42 miners/g, ''],
]
// The source says the name was deleted in 2023; "a year" contradicts it, so only the duration goes.
const SHAMI_YEAR: [RegExp, string][] = [[/after a year of being registered in West Bengal/g, 'after being registered in West Bengal']]

function fixText(r: Row, pairs: [RegExp, string][]): Partial<Row> | null {
  const content = replaceAll(r.content, pairs) ?? r.content
  const excerpt = replaceAll(r.excerpt, pairs)
  const seoDescription = replaceAll(r.seoDescription, pairs)
  const faqs = r.faqs?.map((f) => ({ question: f.question, answer: replaceAll(f.answer, pairs) ?? f.answer })) ?? null
  if (content === r.content && excerpt === r.excerpt && seoDescription === r.seoDescription && JSON.stringify(faqs) === JSON.stringify(r.faqs)) return null
  return { content, excerpt, seoDescription, faqs }
}

/**
 * One-off fixes from the 25 Dec 2026 night quality watch. The owner answered it: "Jab bhi issue dikhe Automatic fix kr diya kro ..
 * mujhe poochne ki jaroorat nhi hai .. me allow krta hu".
 * - Retail 2027: the "What it means" section (an Arabic word in its heading, a "Ravi Kapoor" found nowhere else, law points the
 *   article never makes) is taken out whole; the article moves from Technology to Business, with the Business byline.
 * - Kolkata Christmas: the two links on "Suvendu Adhikari" go, and the unattributed "at least 42" toll goes.
 * - Mohammed Shami: "after a year" goes, since the name was deleted in 2023.
 * The fixes of the 25 Dec morning check ran once and are done (run 51747751213). GitHub OIDC (`article-fixes.yml`, master only).
 * GET ?apply=1 makes the changes; without it, it only reports.
 */
const FIXES: Fix[] = [
  {
    slug: 'retail-sector-targets-10-growth-in-2027-as-smaller-cities-and-ai-reshape-market',
    what: 'removed the "What it means" section (Arabic word, Ravi Kapoor, law points)',
    apply: async (r) => {
      const content = r.content.replace(/<h2[^>]*>[^<]*قانون[^<]*<\/h2>[\s\S]*?(?=<h2)/g, '')
      return content === r.content ? null : { content }
    },
  },
  {
    slug: 'retail-sector-targets-10-growth-in-2027-as-smaller-cities-and-ai-reshape-market',
    what: 'moved from Technology to Business, byline Amit Gautam',
    apply: async (r) => {
      const [business] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'business')).limit(1)
      if (!business) return null
      const people = await db.select({ id: users.id, name: users.name, role: users.role, banned: users.banned, createdAt: users.createdAt }).from(users).limit(2000)
      const authorId = pickAuthorId(people, deskForSlug('business')?.authorName ?? 'Amit Gautam')
      const change: Partial<Row> = {}
      if (r.categoryId !== business.id) change.categoryId = business.id
      if (authorId && r.authorId !== authorId) change.authorId = authorId
      return Object.keys(change).length > 0 ? change : null
    },
  },
  {
    slug: 'muted-christmas-celebrations-in-kolkata-after-chinakuri-mine-tragedy',
    what: 'removed the two links on "Suvendu Adhikari" and the unattributed "at least 42" toll',
    apply: async (r) => {
      const unlinked = r.content.replace(/<a href="\/article\/[^"]*">(Suvendu Adhikari)<\/a>/g, '$1')
      const fixed = fixText({ ...r, content: unlinked }, KOLKATA_TOLL)
      if (!fixed && unlinked === r.content) return null
      return fixed ?? { content: unlinked }
    },
  },
  {
    slug: 'mohammed-shami-begins-process-to-shift-voter-registration-from-kolkata-to-up',
    what: 'removed "a year" that contradicts the 2023 deletion',
    apply: async (r) => fixText(r, SHAMI_YEAR),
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
