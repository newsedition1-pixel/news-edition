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
 * One-off fixes from the 30 Dec 2026 night quality watch, approved by the owner ("Haan, theek karo", 30 Dec 16:13 UTC). Nothing
 * new is added: a filler line, an impossible "42 crore beneficiaries", an unrelated Nipah link, an honour the material never
 * gave and a headline word the body never uses go, and one "decreased" follows the body's "ceased". The old text, FAQs and
 * status are saved first in the night fix's backup list (`night-fix.yml`, restore=<slug>). The fixes of 29 Dec ran once and
 * are done (run 52559342252). GitHub OIDC (`article-fixes.yml`, master only). GET ?apply=1 makes the changes.
 */
const RIJIJU_TITLE = "Rijiju Says Congress Wants Matters 'Decided on the Streets' After Tribal Debate Walkout"
const RIJIJU_SEO = "Rijiju: Congress wants matters 'decided on the streets'"
const RIJIJU_DESC = 'Kiren Rijiju said Congress does not believe in parliamentary democracy and wants matters decided on the streets, after its MPs left a tribal debate in Parliament.'

function textFix(pairs: [string, string][], extra: Partial<Row> = {}): (r: Row) => Promise<Partial<Row> | null> {
  return async (r) => {
    const content = swap(r.content, pairs)
    return content === null ? { content: '\u0000' } : { content, ...extra }
  }
}

const FIXES: Fix[] = [
  {
    slug: 'aspirants-in-prayagraj-demand-tgt-pgt-re-exam-upessc-insists-process-was-fair',
    what: 'filler line about "the available material" removed',
    apply: textFix([[' No reaction from the state government or police to these political statements was included in the available material.', '']]),
  },
  {
    slug: 'telangana-water-crisis-govt-shifts-focus-to-drinking-supply-alternative-crops',
    what: '"42 crore beneficiaries" (more than the state\u2019s population) and the unrelated Nipah link removed',
    apply: async (r) => {
      const content = swap(r.content, [['providing a buffer for 42 crore beneficiaries that should last until November 2027', 'providing a buffer that should last until November 2027']])
      if (content === null) return { content: '\u0000' }
      const noNipah = content.replace(/<h2>\s*More on this story\s*<\/h2>\s*<ul>\s*<li>\s*<a href="\/article\/khelo-india-venue-shifted-as-telangana-nipah[^"]*">[^<]*<\/a>\s*<\/li>\s*<\/ul>/, '')
      return noNipah === content ? { content: '\u0000' } : { content: noNipah }
    },
  },
  {
    slug: 'india-based-neutrino-observatory-project-ends-after-years-of-delays-and-disputes',
    what: '"Nobel laureate" for Francis Halzen removed (not in the material)',
    apply: textFix([['Francis Halzen, a leading neutrino scientist and Nobel laureate, noted', 'Francis Halzen, a leading neutrino scientist, noted']]),
  },
  {
    slug: 'rijiju-calls-congress-anarchic-after-walkout-during-tribal-debate-in-parliament',
    what: 'headline uses his own words ("decided on the streets"), not "anarchic"',
    apply: async () => ({ title: RIJIJU_TITLE, seoTitle: RIJIJU_SEO, seoDescription: RIJIJU_DESC, excerpt: RIJIJU_DESC }),
  },
  {
    slug: 'ukrainian-drone-strikes-disrupt-russian-military-operations-in-crimea',
    what: '"What it means" follows the body: missile launches ceased, as Brovdi says',
    apply: textFix([[
      'Missile launches and drone operations by Russian forces from Crimea have decreased, as Ukrainian attacks force Russian assets to relocate out of the peninsula.',
      'Brovdi says Russian missile launches from Crimea have ceased and drone launch points have moved back into Russian territory, as Ukrainian attacks push Russian assets off the peninsula.',
    ]]),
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
