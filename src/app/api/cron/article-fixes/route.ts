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

// 27 Dec 2026 night check (owner: "Haan, theek karo", 28 Dec). Every change below takes something out or rewords what the
// article already says; no new figure is added.
// Avalanche: the text counts three dead in Bandipora and four from Odisha (seven), and a missing girl; the headline said eight.
const AVALANCHE_TITLE = 'Seven dead as Kashmir, Ladakh avalanches and rockfall disrupt rescue and travel'
const AVALANCHE: [RegExp, string][] = [
  [/leaving eight people dead/g, 'leaving seven people dead'],
  [/Avalanches and a rockfall killed eight in Kashmir and Ladakh/g, 'Avalanches and a rockfall killed seven in Kashmir and Ladakh'],
  [/Eight people died: three in Bandipora due to an avalanche, one child is missing, and four tourists from Odisha died in a rockfall incident\./g,
    'Seven people died: three in Bandipora in an avalanche and four tourists from Odisha in a rockfall. A seven-year-old girl is still missing in Bandipora.'],
]
// Owner rule: no news outlet's name in the text, even as part of an event's name.
const SAIFAI: [RegExp, string][] = [[/at the Hindustan Times Digital Streams Millennial Awards in Lucknow/g, 'at an awards event in Lucknow']]
// A national commerce story filed under UP; "completed negotiations" with Canada sat beside a quote calling the deal "soon-to-be-signed".
const FTA: [RegExp, string][] = [[/Recent agreements have also been reached with the European Union, as well as completed negotiations with the US and Canada\./g, 'Recent agreements have also been reached with the European Union.']]
// 27 crore is more than the whole UP voter list; the statement's figure could not be confirmed, so the number goes.
const AKHILESH: [RegExp, string][] = [
  [/He also alleged that a large number of Hindu names, specifically 27 crore, had been omitted from the electoral rolls and questioned/g,
    'He also raised the removal of Hindu names from the electoral rolls and questioned'],
  [/\s*,?\s*specifically 27 crore,?/g, ''],
]
// The 50 bps hike in the site's own earlier story does not add up to "75 bps in 2026"; the total goes, the 6 per cent stays.
const RBI: [RegExp, string][] = [
  [/The RBI raised the repo rate by a total of 75 basis points during 2026, bringing it to 6 per cent/g, 'The RBI raised the repo rate during 2026, bringing it to 6 per cent'],
  [/The RBI increased the repo rate by a total of 75 basis points to reach 6 per cent in 2026\./g, 'The RBI’s increases in 2026 took the repo rate to 6 per cent.'],
]
const RBI_FAQ_Q: [RegExp, string][] = [[/How much did the RBI raise the repo rate in 2026\?/g, 'Where did the RBI take the repo rate in 2026?']]
// None of the incidents in the text is said to have used AI; officials warned of AI-powered threats. The headline says that.
const CYBER_TITLE = 'Cyberattacks hit Indian banks, industry and public data in 2026 as officials warn of AI threats'
const CYBER: [RegExp, string][] = [
  [/AI-driven cyberattacks affected Indian banks, companies and public agencies in 2026, according to government officials and regulators, triggering/g,
    'Cyberattacks affected Indian banks, companies and public agencies in 2026, and government officials and regulators warned that attackers are increasingly using artificial intelligence, triggering'],
  [/A surge in AI-driven cyberattacks hit Indian banks, industry and government in 2026/g, 'Cyberattacks hit Indian banks, industry and government in 2026 as officials warned of AI-powered threats'],
]
const CYBER_FAQ_Q: [RegExp, string][] = [[/Which Indian sectors were targeted by AI-driven attacks in 2026\?/g, 'Which Indian sectors were hit by cyberattacks in 2026?']]

function fixText(r: Row, pairs: [RegExp, string][], questions: [RegExp, string][] = []): Partial<Row> | null {
  const content = replaceAll(r.content, pairs) ?? r.content
  const excerpt = replaceAll(r.excerpt, pairs)
  const seoDescription = replaceAll(r.seoDescription, pairs)
  const faqs = r.faqs?.map((f) => ({ question: replaceAll(f.question, questions) ?? f.question, answer: replaceAll(f.answer, pairs) ?? f.answer })) ?? null
  if (content === r.content && excerpt === r.excerpt && seoDescription === r.seoDescription && JSON.stringify(faqs) === JSON.stringify(r.faqs)) return null
  return { content, excerpt, seoDescription, faqs }
}

function withTitle(r: Row, text: Partial<Row> | null, title: string): Partial<Row> | null {
  const titles = r.title === title ? {} : { title, seoTitle: title }
  return text || Object.keys(titles).length ? { ...(text ?? {}), ...titles } : null
}

/**
 * One-off fixes from the 27 Dec 2026 night quality watch, approved by the owner ("Haan, theek karo"). The Pune story's unrelated
 * Read next links are fixed on the page itself (lib/readNext.ts), so it needs nothing here. The fixes of 26 Dec ran once and
 * are done (run 52047465267). GitHub OIDC (`article-fixes.yml`, master only). GET ?apply=1 makes the changes; without it, it
 * only reports.
 */
const FIXES: Fix[] = [
  {
    slug: 'eight-dead-as-kashmir-ladakh-avalanches-rockfall-disrupt-rescue-and-travel',
    what: 'seven dead, not eight (headline, text, FAQ); the missing girl is not counted as dead',
    apply: async (r) => withTitle(r, fixText(r, AVALANCHE), AVALANCHE_TITLE),
  },
  {
    slug: 'up-deputy-cm-claims-samajwadi-party-will-shrink-to-saifai-after-2027-polls',
    what: 'removed the news outlet name from the event name',
    apply: async (r) => fixText(r, SAIFAI),
  },
  {
    slug: 'govt-to-start-fta-utilisation-outreach-for-exporters-from-january-5',
    what: 'moved from Uttar Pradesh to Business; removed "completed negotiations with the US and Canada"',
    apply: async (r) => {
      const [business] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'business')).limit(1)
      const text = fixText(r, FTA)
      const move = business && r.categoryId !== business.id ? { categoryId: business.id } : null
      return text || move ? { ...(text ?? {}), ...(move ?? {}) } : null
    },
  },
  {
    slug: 'akhilesh-yadav-claims-firms-linked-to-bjp-also-handle-up-election-office-pr',
    what: 'removed the unconfirmed "27 crore" figure',
    apply: async (r) => fixText(r, AKHILESH),
  },
  {
    slug: 'rbi-faces-2027-test-inflation-forex-reserve-rebuilding-and-regulatory',
    what: 'removed the "75 basis points in 2026" total (text and FAQ)',
    apply: async (r) => fixText(r, RBI, RBI_FAQ_Q),
  },
  {
    slug: 'ai-driven-cyberattacks-hit-indian-banks-industry-and-public-data-in-2026',
    what: 'headline and opening no longer say the attacks used AI',
    apply: async (r) => withTitle(r, fixText(r, CYBER, CYBER_FAQ_Q), CYBER_TITLE),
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
