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

/**
 * A fix that changes the headline must give the search and share description too (28 Dec 2026: the avalanche and cyberattacks
 * headlines were corrected while their descriptions kept the old claims). Such a change is refused, not applied, until it does.
 */
function headlineWithoutDescription(change: Partial<Row>): boolean {
  return change.title !== undefined && change.seoDescription === undefined
}

/**
 * One-off fixes from the 27 Dec 2026 night quality watch (the text fixes ran once and are done, run 52222952746; the list now holds
 * only the two search descriptions found on 28 Dec), approved by the owner ("Haan, theek karo"). The Pune story's unrelated
 * Read next links are fixed on the page itself (lib/readNext.ts), so it needs nothing here. The fixes of 26 Dec ran once and
 * are done (run 52047465267). GitHub OIDC (`article-fixes.yml`, master only). GET ?apply=1 makes the changes; without it, it
 * only reports.
 */
// 28 Dec 2026 live check: the search and share description (seoDescription) of two of these still said what the old headline said.
const AVALANCHE_DESC = 'Kashmir and Ladakh avalanches and a rockfall kill seven, with a girl still missing, as deep snow blocks travel and slows rescue.'
const CYBER_DESC = 'Cyberattacks hit Indian banks, firms and public data in 2026 as officials warned of AI threats, leading to stricter rules for digital platforms.'

const FIXES: Fix[] = [
  {
    slug: 'eight-dead-as-kashmir-ladakh-avalanches-rockfall-disrupt-rescue-and-travel',
    what: 'search description: seven dead, a girl missing',
    apply: async (r) => (r.seoDescription === AVALANCHE_DESC ? null : { seoDescription: AVALANCHE_DESC }),
  },
  {
    slug: 'ai-driven-cyberattacks-hit-indian-banks-industry-and-public-data-in-2026',
    what: 'search description no longer says the attacks used AI',
    apply: async (r) => (r.seoDescription === CYBER_DESC ? null : { seoDescription: CYBER_DESC }),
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
      if (headlineWithoutDescription(change)) {
        results.push({ slug: f.slug, what: f.what, result: 'not applied: the headline changes but the description does not' })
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
