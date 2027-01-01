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
 * One-off fixes from the 1 Jan 2027 night quality watch, approved by the owner ("Haan, theek karo", 1 Jan 17:12 UTC). Nothing
 * new is added beyond what the reports carry: Reporter TV gets the ministry order's stated reasons and the High Court's refusal of
 * interim relief; the Mahanadi deal waits for the tribunal's order, so it is no longer "resolved"; an unsourced "another version"
 * line on the UPI cap goes (the cap dates from November 2020); the Israeli intelligence was about Iran's alleged links to Cuba's
 * drone programme, and a file name stops showing as the Cuba photo's caption; unrelated "More on this story" links, a link inside a
 * quote, an unnamed "experts have indicated" line, a broken heading and repeating sections and FAQs go. The old text, FAQs and
 * status are saved first in the night fix's backup list (`night-fix.yml`, restore=<slug>); old headlines and descriptions are in
 * this file's git history. Preview builds run only on branches ending in -preview, and only for a commit pushed there first. The Starc seasons fix of 1 Jan (PR 244) ran once and is done; its text is not touched here.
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

const WATER_TITLE = 'Amit Shah Brokered Five Inter-State Water Agreements in 2026; Mahanadi Deal Awaits Tribunal'
const WATER_DESC = 'Amit Shah brokered water agreements on the Yamuna, Narmada, Sone and Tons rivers in 2026, and Odisha and Chhattisgarh agreed on the Mahanadi; the tribunal\u2019s order on that is still awaited.'

const FIXES: Fix[] = [
  {
    slug: 'kerala-journalists-union-seeks-restoration-of-reporter-tv-licence',
    what: 'the ministry order\u2019s reasons and the High Court\u2019s refusal of interim relief added',
    apply: fix([[
      'The Union Ministry of Information and Broadcasting revoked the channel\u2019s licence.',
      'The Union Ministry of Information and Broadcasting cancelled the channel\u2019s satellite broadcasting permission in an order on December 31, citing changes in ownership, management or control without its prior approval and the company\u2019s failure to furnish required information and documents despite repeated notices. The Ministry of Home Affairs had earlier denied the company security clearance. The channel has challenged the order, and the Kerala High Court declined to grant interim relief for the immediate restoration of its satellite transmission, placing the petition before a regular bench.',
    ]]),
  },
  {
    slug: 'amit-shah-leads-historic-settlements-in-five-water-disputes-across-india',
    what: 'the Mahanadi agreement is no longer called resolved: the tribunal\u2019s order is still awaited',
    apply: fix([
      ['bring resolution to issues that have remained unresolved for years and involve rivers', 'address issues that had remained unresolved for years, though the Mahanadi agreement still awaits the tribunal\u2019s order, and involve rivers'],
      ['resolves a disagreement that had lasted for years and sets a new standard for central mediation in such matters.',
        'is a step towards ending a dispute that has lasted for years; both states have told the tribunal they are seriously considering the technical committee\u2019s report, and its order is still awaited.'],
    ], [], { title: WATER_TITLE, seoTitle: 'Amit Shah brokered five water agreements; Mahanadi awaits tribunal', seoDescription: WATER_DESC, excerpt: WATER_DESC }),
  },
  {
    slug: 'upi-market-share-cap-delay-draws-congress-sovereignty-warning',
    what: 'unsourced "another version" line (2024) removed; the cap dates from November 2020',
    apply: fix([], [], {}, [/<p>Another version dates the NPCI\u2019s first proposal for the 30% cap to 2024[^<]*<\/p>/]),
  },
  {
    slug: 'trump-says-us-aims-to-evacuate-stranded-americans-after-cuba-strike',
    what: 'the Israeli intelligence was about Iran\u2019s alleged links to Cuba\u2019s drones, not yet corroborated; file name no longer shown as the photo caption',
    apply: fix([[
      'President Trump said he had received information based on Israeli intelligence that suggested Cuban drones might target his Mar-a-Lago property in Florida.',
      'President Trump said he had been briefed on Israeli intelligence about Iran\u2019s alleged links to Cuba\u2019s drone programme, including a possible threat to his Mar-a-Lago property in Florida. US intelligence has not corroborated that report.',
    ]], [], { coverImageAlt: '' }),
  },
  {
    slug: 'fcc-clears-starclouds-88000-satellite-space-data-centre-project',
    what: 'unrelated "More on this story" links (Nvidia pay, chip case, cyberattacks) removed',
    apply: fix([], [], {}, [/<h2>More on this story<\/h2>\s*<ul>\s*<li><a href="\/article\/jensen-huang-to-receive[\s\S]*?<\/ul>/]),
  },
  {
    slug: 'up-polls-about-protecting-sanatan-dharma-says-west-bengal-cm-adhikari',
    what: 'broken heading fixed; the FAQ that repeats the headline removed',
    apply: fix([['<h2>What it means for UP polls Sanatan Dharma discussion</h2>', '<h2>What it means for the UP election</h2>']],
      [{ q: 'Who said the UP polls are about protecting Sanatan Dharma', drop: true }]),
  },
  {
    slug: 'ustr-greer-calls-india-trade-deal-a-key-win-for-us-in-2026',
    what: 'unnamed "experts have indicated" line and the unrelated Carney rally link removed',
    apply: fix([[' However, experts have indicated that Indian exports are not expected to be significantly affected by the expanded copper tariffs.', '']],
      [], {}, [/<li><a href="\/article\/carney-to-skip-modis-toronto-rally-after-sikh-community-objections">[^<]*<\/a><\/li>/]),
  },
  {
    slug: 'mitchell-starc-hints-at-odi-exit-after-2027-world-cup',
    what: 'link removed from inside his quote; the unrelated women\u2019s Test link removed (IPL seasons correction kept)',
    apply: fix([['[<a href="/article/nicholls-125-puts-new-zealand-ahead-by-four-runs-against-australia-in-1st-test">Test cricket</a>]', '[Test cricket]']],
      [], {}, [/<h2>More on this story<\/h2>\s*<ul>\s*<li><a href="\/article\/ind-w-vs-sa-w-test[^"]*">[^<]*<\/a><\/li>\s*<\/ul>/]),
  },
  {
    slug: 'delimitation-commission-seeks-associate-member-names',
    what: '"What it means" and the two FAQs that repeated the sections above them removed',
    apply: fix([], [{ q: 'Can associate members vote', drop: true }, { q: 'Who chairs the commission', drop: true }], {},
      [/<h2>What it means for the delimitation commission<\/h2>\s*(?:<p>[^<]*<\/p>\s*){3}/]),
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
