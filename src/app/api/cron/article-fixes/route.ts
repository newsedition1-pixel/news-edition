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

/** Shared with /api/cron/article-drafts, so "restore" there brings a drafted article back too. */
const DRAFTED_KEY = 'weak_articles_drafted'

/** Each find must be in the text once; null when one is missing, so nothing half-applied is saved. */
function swap(text: string, pairs: [string, string][]): string | null {
  let out = text
  for (const [find, put] of pairs) {
    if (!out.includes(find)) return null
    out = out.split(find).join(put)
  }
  return out
}

function swapFaqs(faqs: Row['faqs'], find: string, put: string): Row['faqs'] {
  return (faqs ?? []).map((f) => ({ question: f.question.split(find).join(put), answer: f.answer.split(find).join(put) }))
}

/**
 * One-off fixes from the 28 Dec 2026 night quality watch, approved by the owner ("Haan, theek karo", 28 Dec 17:00 UTC). Nothing
 * new is added: unsourced figures and claims go, headlines and descriptions say what the body says, and the gymnastics feature
 * (coaches' views only, no official material) goes to draft. The old text, FAQs and status of each are saved first in the night
 * fix's backup list, so `night-fix.yml` with restore=<slug> puts one back. The fixes of 27 Dec ran once and are done (run
 * 52222952746). GitHub OIDC (`article-fixes.yml`, master only). GET ?apply=1 makes the changes; without it, it only reports.
 */
const MEGHALAYA_DESC = 'Three men arrested over the Meghalaya coal mine blast in East Jaintia Hills as rescue teams search the mines; no bodies have been recovered so far.'
const JAIPUR_TITLE = 'American Couple Arrested in Jaipur Over Secretly Filming Children'
const JAIPUR_DESC = 'Jaipur Police have arrested an American couple after finding about 40 GB of explicit videos of children, including boys from Jaipur.'
const FTA_TITLE = 'India Eyes FTA Partners With $85 Trillion Combined GDP as 8-9 Deals Near in 2027'
const FTA_SEO_TITLE = "India's FTA markets could reach $85 trillion GDP in 2027"
const FTA_DESC = 'India expects 8-9 new FTAs in 2027, taking the combined GDP of its FTA markets to about $85 trillion, as the Commerce Ministry plans a 1,000-person outreach for exporters.'
const GOA_DESC = 'Congress, Goa Forward Party and Revolutionary Goans Party agree to fight the February 2027 Goa Assembly elections together after talks led by DK Shivakumar.'
const CUBA_TITLE = "Trump warns Cuba of 'force like never seen' after US airstrikes on Havana military facility and shipyard"
const CUBA_SEO_TITLE = 'Trump warns Cuba after US strikes on Havana military facility'
const CUBA_DESC = 'Trump warns Cuba of overwhelming force if it retaliates after US strikes on a military facility and naval shipyard in Havana; Cuba says one person was injured.'
const CUBA_EXCERPT = 'President Trump warned Cuba of overwhelming force if it retaliates after US airstrikes on a military facility and naval shipyard in Havana. Cuba denies developing offensive weapons.'

function textFix(pairs: [string, string][], extra: Partial<Row> = {}, faq?: [string, string]): (r: Row) => Promise<Partial<Row> | null> {
  return async (r) => {
    const content = swap(r.content, pairs)
    if (content === null) return { content: '\u0000' }
    return { content, ...(faq ? { faqs: swapFaqs(r.faqs, faq[0], faq[1]) } : {}), ...extra }
  }
}

const FIXES: Fix[] = [
  {
    slug: 'three-held-in-meghalaya-coal-mine-blast-as-rescue-teams-search-for-victims',
    what: 'no death toll that nobody has confirmed (no bodies found)',
    apply: textFix([
      ['where at least 12 miners lost their lives and the toll could rise to 18', 'where rescue teams are searching for trapped miners'],
      [' Reports from Assam indicate that some of the dead may be migrant workers from Cachar district, and the total casualties could be as high as 18.', ''],
    ], { seoDescription: MEGHALAYA_DESC }),
  },
  {
    slug: 'american-couple-in-jaipur-accused-of-filming-minors-in-us-and-india',
    what: 'headline without US minors; "What it means" only what police said',
    apply: textFix([
      ['and involving minors from multiple countries', 'and involving children from Jaipur and other countries'],
      ['Police have identified several children from Jaipur in the explicit videos, raising immediate safety concerns', 'Police say the videos include boys from Jaipur, which raises immediate safety concerns'],
      ['With only part of the seized electronic devices examined so far, authorities expect more victims or evidence could emerge. This means local agencies must prepare for further outreach and assistance.', 'Police have searched only two or three of the five or six seized devices, so the review of the evidence is not finished.'],
      ["International cooperation, including involvement from the US Embassy and cybercrime bodies, is expected to play a key role as the investigation expands across borders and into the couple's US connections.", 'Jaipur police have contacted the US Embassy and the Indian Cybercrime Coordination Centre, as the case crosses borders.'],
    ], { title: JAIPUR_TITLE, seoTitle: JAIPUR_TITLE, seoDescription: JAIPUR_DESC, excerpt: JAIPUR_DESC }),
  },
  {
    slug: 'india-targets-85-trillion-market-access-as-8-9-ftas-set-for-2027-rollout',
    what: '$85 trillion is the partners\u2019 combined GDP, not market access',
    apply: textFix([
      ['India is poised to secure preferential market access worth $85 trillion through the expected conclusion of 8-9 new free trade agreements (FTAs) in 2027, according to the Commerce and Industry Ministry.', 'India expects to conclude 8-9 new free trade agreements (FTAs) in 2027, which would take the combined GDP of the markets covered by its FTAs to about $85 trillion, according to the Commerce and Industry Ministry.'],
    ], { title: FTA_TITLE, seoTitle: FTA_SEO_TITLE, seoDescription: FTA_DESC, excerpt: FTA_DESC }),
  },
  {
    slug: 'up-police-seize-22-trucks-in-major-illegal-sand-mining-bust-near-bihar',
    what: '"What it means" no longer puts words in the SP\u2019s and ADG\u2019s mouths',
    apply: textFix([
      ['With the seizure of 22 trucks and the registration of a case against 52 people, police have taken one of the largest recent actions against sand smuggling along the Bihar border, according to Superintendent of Police Iraj Raja.', 'Police have seized 22 trucks and named 52 people in the FIR, including the drivers of the seized trucks and a mining official\u2019s driver.'],
      ['Truck drivers moving sand without the required digital permit now face increased checks and the possibility of arrest, as border posts are being watched more closely and technology is being used to spot violations, as explained by ADG Naveen Arora.', 'Sand trucks crossing the Bharouli bridge need an Inter-State Transit Pass, and all 22 stopped on Sunday were moving without one.'],
      ['The scope of the investigation now includes not only drivers but also intermediaries and government officials, expanding the focus beyond simple vehicle seizures to the entire network, as outlined in police statements and the FIR.', 'The case now covers the middlemen who took ₹500 to ₹1,000 a truck and the handover of that money, not only the drivers.'],
    ]),
  },
  {
    slug: 'congress-gfp-rgp-form-alliance-for-2027-goa-elections-after-shivakumar-visit',
    what: 'DK Shivakumar link to an unrelated Karnataka story removed; "What it means" without the 2012 and 2022 claims',
    apply: async (r) => {
      const unlinked = r.content.replace(/<a\s+href="\/article\/karnataka-passes-cow-protection-bill[^"]*"[^>]*>([^<]*)<\/a>/g, '$1')
      const content = swap(unlinked, [
        ['The congress goa alliance creates a single bloc of opposition parties to challenge the BJP, which has held power in Goa since 2012. The coalition could help consolidate votes against the ruling party in the upcoming election.', 'Congress, GFP and RGP will face the BJP, which has governed Goa for more than a decade, as one bloc in the February 2027 election.'],
        ['DK Shivakumar\u2019s involvement in the talks shows the national leadership\u2019s commitment to securing a united front in Goa, especially after defections weakened Congress\u2019s position in the state legislature in 2022.', 'DK Shivakumar, Karnataka\u2019s Chief Minister, led the Panaji talks that ended weeks of uncertainty among the three parties.'],
      ])
      return content === null ? { content: '\u0000' } : { content, seoDescription: GOA_DESC }
    },
  },
  {
    slug: 'trump-warns-cuba-of-force-like-never-seen-after-us-airstrikes-on-havana-drone',
    what: 'headline says what Trump said was hit (military facility and naval shipyard)',
    apply: textFix([
      ["targeted Cuba's missile and drone programme", 'targeted a Cuban weapons programme involving aerial drones'],
    ], { title: CUBA_TITLE, seoTitle: CUBA_SEO_TITLE, seoDescription: CUBA_DESC, excerpt: CUBA_EXCERPT }, ["focusing on Cuba's missile and drone programme", 'which Trump linked to a weapons programme involving aerial drones']),
  },
  {
    slug: 'calcutta-hc-declines-second-autopsy-in-bengal-police-encounter-death',
    what: 'unsourced "seventh police shooting under the BJP government" removed',
    apply: textFix([
      ['This is the seventh instance of an accused being shot dead by police in West Bengal since the BJP formed the state government. ', ''],
    ]),
  },
  {
    slug: 'indian-gymnastics-coaching-stuck-decades-behind-global-standards',
    what: 'moved to draft (coaches\u2019 views only, no official material)',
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
