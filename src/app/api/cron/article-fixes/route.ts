import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'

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

// 26 Dec 2026 night check (owner: "Haan, theek karo").
const INCOME_TEXT: [RegExp, string][] = [
  [/according to newly released data from the US Census Bureau/g, 'according to data from the US Census Bureau'],
  [/<li><a href="https:\/\/mpdc\.dc\.gov\/[^"]*"[^>]*>[\s\S]*?<\/a><\/li>/g, ''],
]
// Amit Shah said the year is "set to" end with no CRPF fatality: the headline and the FAQ said it had already happened. The
// centre opened in 2020, so "five years" is wrong for December 2026; the count goes and nothing new is put in.
const CRPF_TITLE = '2026 set to end with no CRPF personnel killed, says Amit Shah'
const CRPF_TEXT: [RegExp, string][] = [
  [/In the five years since its establishment, the centre has trained/g, 'Since its establishment, the centre has trained'],
  [/What it means for no CRPF personnel killed in 2026/g, 'What it means for the CRPF'],
  [/The absence of CRPF casualties this year marks a significant milestone/g, 'A year without CRPF casualties, as Amit Shah described it, would be a significant milestone'],
  [/though 2026 saw no such fatalities/g, 'and he said 2026 is set to end without such a fatality'],
]

function fixText(r: Row, pairs: [RegExp, string][]): Partial<Row> | null {
  const content = replaceAll(r.content, pairs) ?? r.content
  const excerpt = replaceAll(r.excerpt, pairs)
  const seoDescription = replaceAll(r.seoDescription, pairs)
  const faqs = r.faqs?.map((f) => ({ question: f.question, answer: replaceAll(f.answer, pairs) ?? f.answer })) ?? null
  if (content === r.content && excerpt === r.excerpt && seoDescription === r.seoDescription && JSON.stringify(faqs) === JSON.stringify(r.faqs)) return null
  return { content, excerpt, seoDescription, faqs }
}

const NO_COVER: Partial<Row> = { coverImage: null, coverImagePublicId: null, coverImageAlt: null }

/**
 * One-off fixes from the 26 Dec 2026 night quality watch, approved by the owner ("Haan, theek karo"):
 * - Kinshasa floods: the cover was a 2016 photo of a bishops' conference; it is taken off (no other licensed photo of the floods).
 * - US median income: the cover photo (Donald Trump) did not match its caption or the story and is taken off; the unrelated
 *   Washington DC crime link leaves Further reading; "newly released" goes (the data came out on 15 Sept 2026).
 * - CRPF: the headline says what Amit Shah said ("set to end"), not that it already happened; "five years" goes.
 * The fixes of 25 Dec ran once and are done (runs 51747751213, 51810612732). GitHub OIDC (`article-fixes.yml`, master only).
 * GET ?apply=1 makes the changes; without it, it only reports.
 */
const FIXES: Fix[] = [
  {
    slug: 'kinshasa-floods-kill-at-least-115-officials-warn-of-more-storms',
    what: 'removed the 2016 bishops cover photo and its caption',
    apply: async (r) => (r.coverImage || r.coverImageAlt ? NO_COVER : null),
  },
  {
    slug: 'median-household-income-in-us-reaches-87460-in-2025-poverty-hits-record-low',
    what: 'removed the unrelated cover photo, the DC crime link and "newly released"',
    apply: async (r) => {
      const text = fixText(r, INCOME_TEXT)
      const cover = r.coverImage || r.coverImageAlt ? NO_COVER : null
      return text || cover ? { ...(text ?? {}), ...(cover ?? {}) } : null
    },
  },
  {
    slug: 'no-crpf-personnel-killed-in-2026-amit-shah-hails-security-forces-efforts',
    what: 'headline says "set to end", removed "five years"',
    apply: async (r) => {
      const text = fixText(r, CRPF_TEXT) ?? {}
      const titles = r.title === CRPF_TITLE ? {} : { title: CRPF_TITLE, seoTitle: CRPF_TITLE }
      return Object.keys(text).length || Object.keys(titles).length ? { ...text, ...titles } : null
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
