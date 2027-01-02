import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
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
 * One-off fixes from the 2 Jan 2027 night quality watch, approved by the owner ("Haan, theek karo", 2 Jan 16:25 UTC). Nothing
 * new is added beyond what the reports carry: the UP pension rises from the ₹1,000 paid until 31 December (₹300 is the older
 * amount the chief minister compared it with); Trump's "50-50, maybe 70-30" remark about Mojtaba Khamenei is added as an
 * unconfirmed claim that Iran rejects; both Gurez articles give the same toll (72 across Gund Gul Sheikh 47, Abdulahan 13 and
 * three Tulail villages 12; 16 of Gund Gul Sheikh's bodies were found on 1 January), and the rescue article moves to State;
 * repeating sections and lines, unrelated "More on this story" links and a bare "Doval" go. The old text, FAQs and status are
 * saved first in the night fix's backup list (`night-fix.yml`, restore=<slug>). The fixes of 1 Jan ran once and are done; they
 * are in this file's git history. Preview builds run only on branches ending in -preview, and only for a commit pushed there
 * first. GitHub OIDC (`article-fixes.yml`, master only). GET ?apply=1 makes the changes.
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

const GUREZ_RESCUE_DESC = 'Officials put the Gurez avalanche toll at 72, including 47 in Gund Gul Sheikh and 13 in Abdulhan. The Army said Tulail\u2019s connectivity returned after 71 hours.'

const FIXES: Fix[] = [
  {
    slug: 'up-pension-increase-takes-monthly-payment-to-1500',
    what: 'the pension rises from the ₹1,000 paid until 31 December; ₹300 is the older amount the chief minister compared it with',
    apply: fix([
      ['The UP pension increase will raise monthly payments from ₹300 to ₹1,500 for recipients', 'The UP pension increase will raise monthly payments from ₹1,000 to ₹1,500 for recipients'],
      ['The chief minister described the monthly rise as a five-fold increase. He said:', 'The ₹1,000 rate was paid until December 31. Comparing the new rate with an older amount, the chief minister described it as a five-fold increase. He said:'],
      ['The revised rate takes the annual pension for beneficiaries in the three schemes from ₹3,600 to ₹18,000. The chief minister\'s comparison puts the monthly payment at five times its earlier amount.',
        'The revised rate is ₹500 a month more than the ₹1,000 paid until December 31, or ₹18,000 a year. The chief minister\'s comparison with the older ₹300 rate puts it at five times that amount.'],
    ]),
  },
  {
    slug: 'iran-supreme-leaders-absence-in-focus-after-strikes',
    what: 'Trump\u2019s remark that Khamenei may have been killed added, as an unconfirmed claim that Iran rejects',
    apply: fix([[
      'closed the Strait of Hormuz.</p>',
      'closed the Strait of Hormuz.</p><p>US President Donald Trump said in an interview on Friday that the chances US forces had killed Mojtaba Khamenei in the new strikes were \u201c50-50, maybe 70-30\u201d, and that it would be known within 24 or 48 hours. The claim has not been confirmed, and Iran has rejected reports of his death.</p>',
    ]]),
  },
  {
    slug: 'gurez-avalanche-rescue-reaches-villages-cut-off-by-snow',
    what: 'the 72 toll added (47 in Gund Gul Sheikh, 16 of them on 1 January); moved from Governance to State',
    apply: async (r) => {
      const text = await fix([
        ['At Gund Gul Sheikh in Tulail Valley, police put the number of bodies recovered at 16 and said eight people remained missing beneath the snow.',
          'At Gund Gul Sheikh in Tulail Valley, police said 16 bodies were recovered on January 1, taking the village\u2019s toll to 47, and eight people remained missing beneath the snow.'],
        ['where one person was missing. The village was cut off by 12 feet of snow, adding to the difficulty of reaching residents in the valley.</p>',
          'where one person was missing. The village was cut off by 12 feet of snow, adding to the difficulty of reaching residents in the valley.</p><p>Officials put the death toll from the Gurez avalanches at 72, with 10 people still missing. Besides Gund Gul Sheikh and Abdulhan, the toll includes deaths in Badogam, Angaikot and Mazgund in Tulail.</p>'],
      ], [], { excerpt: GUREZ_RESCUE_DESC, seoDescription: GUREZ_RESCUE_DESC })(r)
      if (!text || text.content === '\u0000') return text
      const [state] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'state')).limit(1)
      return state && r.categoryId !== state.id ? { ...text, categoryId: state.id } : text
    },
  },
  {
    slug: 'gurez-avalanche-inquiry-ordered-as-police-put-toll-at-72',
    what: 'the 72 toll is the Gurez total across five places, not two villages; Gund Gul Sheikh\u2019s 16 bodies were for 1 January, 47 in all',
    apply: fix([
      ['The toll from avalanches across the region rose to 72 on January 1.', 'The death toll from avalanches in the Gurez sector rose to 72 on January 1.'],
      ['The police figure covered Gund Gul Sheikh and Abdulahan.', 'The toll covers Gund Gul Sheikh, where 47 people died, Abdulahan, where 13 died, and Badogam, Angaikot and Mazgund in Tulail.'],
      ['Police said 16 bodies were recovered from the village on January 1 and eight people', 'Police said 16 bodies were recovered from the village on January 1, taking its toll to 47, and eight people'],
    ]),
  },
  {
    slug: 'up-teacher-exams-face-inquiry-into-ai-paper-allegations',
    what: '"What it means" that repeated the sections above removed; the unrelated drone hub link removed',
    apply: fix([], [], {}, [
      /<h2>What it means for UP teacher exams<\/h2>\s*<ul>[\s\S]*?<\/ul>\s*<p>[^<]*<\/p>\s*/,
      /<li><a href="\/article\/india-opens-500-crore-military-drone-technology-hub-at-iit-kanpur">[^<]*<\/a><\/li>/,
    ]),
  },
  {
    slug: 'iran-attack-naseem-siddiqui-warns-of-wider-war',
    what: 'the repeated "not a claim that a world war had begun" line and the repeating "What it means" removed',
    apply: fix([[' The possibility he described depended on further involvement by other major powers; it was not a claim that a world war had begun.', '']], [], {},
      [/<h2>What it means for the Iran attack<\/h2>\s*(?:<p>[^<]*<\/p>\s*){3}/]),
  },
  {
    slug: 'rozgar-mela-over-71000-get-job-letters-from-modi',
    what: 'unrelated Toronto visit and Carney links removed',
    apply: fix([], [], {}, [
      /<li><a href="\/article\/pm-modi-in-toronto-india-targets-top-3-economies[^"]*">[^<]*<\/a><\/li>/,
      /<li><a href="\/article\/carney-to-skip-modis-toronto-rally-after-sikh-community-objections">[^<]*<\/a><\/li>/,
    ]),
  },
  {
    slug: 'vikram-misri-appointed-additional-nsa-for-two-years',
    what: '"Doval" given his full name and post; the unrelated Doral Declaration link removed',
    apply: fix([['Strategic Affairs under Doval from', 'Strategic Affairs under National Security Advisor Ajit Doval from']], [], {},
      [/<li><a href="\/article\/doral-declaration-affirms-indias-energy-independence[^"]*">[^<]*<\/a><\/li>/]),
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
