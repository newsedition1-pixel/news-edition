import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { getSetting, setSetting } from '@/lib/settings'
import { addNewest, parseList, NIGHT_BACKUP_KEY, NIGHT_BACKUP_MAX, type NightBackup } from '@/lib/news/nightFix'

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
 * A fix that changes the headline must give the search title and the search and share description too (28 Dec 2026: the avalanche and cyberattacks
 * headlines were corrected while their descriptions kept the old claims). Such a change is refused, not applied, until it does.
 */
function headlineWithoutDescription(change: Partial<Row>): boolean {
  return change.title !== undefined && (change.seoDescription === undefined || change.seoTitle === undefined)
}

/** Each find must be in the text once; null when one is missing, so nothing half-applied is saved. */
function swap(text: string, pairs: [string, string][]): string | null {
  let out = text
  for (const [find, put] of pairs) {
    if (!out.includes(find)) return null
    out = out.split(find).join(put)
  }
  return out
}

/**
 * One-off fix, found by reading the first article that went through the final desks (1 Jan 2027): Mitchell Starc's two seasons
 * for Royal Challengers Bangalore were 2014 and 2015, not 2013 and 2014. The old text is saved first in the night fix's backup
 * list (`night-fix.yml`, restore=<slug>). The fixes of 31 Dec ran once and are done; they are in this file's git history.
 * GitHub OIDC (`article-fixes.yml`, master only). GET ?apply=1 makes the changes.
 */
type Faqs = NonNullable<Row['faqs']>

/** Rewrites or drops FAQs by question text; null when a named question is missing. */
function editFaqs(faqs: Row['faqs'], edits: { q: string; answer?: string; drop?: boolean }[]): Faqs | null {
  const list = [...(faqs ?? [])]
  for (const e of edits) {
    const i = list.findIndex((f) => f.question.includes(e.q))
    if (i < 0) return null
    if (e.drop) list.splice(i, 1)
    else list[i] = { question: list[i].question, answer: e.answer ?? list[i].answer }
  }
  return list
}

function fix(pairs: [string, string][], faqEdits: { q: string; answer?: string; drop?: boolean }[] = [], extra: Partial<Row> = {}, regexDrops: RegExp[] = []): (r: Row) => Promise<Partial<Row> | null> {
  return async (r) => {
    const swapped = swap(r.content, pairs)
    if (swapped === null) return { content: '\u0000' }
    let content: string = swapped
    for (const re of regexDrops) {
      const next = content.replace(re, '')
      if (next === content) return { content: '\u0000' }
      content = next
    }
    const faqs = faqEdits.length ? editFaqs(r.faqs, faqEdits) : undefined
    if (faqs === null) return { content: '\u0000' }
    return { content, ...(faqs ? { faqs } : {}), ...extra }
  }
}

const FIXES: Fix[] = [
  {
    slug: 'mitchell-starc-hints-at-odi-exit-after-2027-world-cup',
    what: 'his seasons for Royal Challengers Bangalore were 2014 and 2015',
    apply: fix([
      ['two seasons for Royal Challengers Bangalore, in 2013 and 2014.', 'two seasons for Royal Challengers Bangalore, in 2014 and 2015.'],
    ]),
  },
]

/** Keeps the old text, FAQs and status in the night fix's backup list (restore with night-fix.yml, restore=<slug>). */
async function saveOld(r: Row): Promise<void> {
  const list = parseList<NightBackup>(await getSetting(NIGHT_BACKUP_KEY), (v) => typeof v === 'object' && v !== null && 'slug' in v)
  const old: NightBackup = { id: r.id, slug: r.slug, at: new Date().toISOString(), status: r.status, content: r.content, faqs: r.faqs ?? null }
  await setSetting(NIGHT_BACKUP_KEY, JSON.stringify(addNewest(list.filter((b) => b.id !== r.id), [old], NIGHT_BACKUP_MAX)))
}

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
      if (change.content === '\u0000') {
        results.push({ slug: f.slug, what: f.what, result: 'not applied: the text to change was not found' })
        continue
      }
      await saveOld(row)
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
