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
 * One-off fixes from the 29 Dec 2026 night quality watch, approved by the owner ("Haan, dono karo", 29 Dec 15:48 UTC). Nothing
 * new is added: headlines and descriptions say only what the body says, allegations stay allegations, unsourced claims go,
 * and the Noida Sports City year-ender (an unnamed Supreme Court order and its main quote from unnamed "officials") goes to
 * draft. The old text, FAQs and status of each are saved first in the night fix's backup list, so `night-fix.yml` with
 * restore=<slug> puts one back. The fixes of 28 Dec ran once and are done (run 52346259020). GitHub OIDC
 * (`article-fixes.yml`, master only). GET ?apply=1 makes the changes; without it, it only reports.
 */
const RAUT_TITLE = "Sanjay Raut Denies Calling Sambhaji Maharaj a 'Gaddar' as BJP Protests Grow"
const RAUT_SEO = "Sanjay Raut denies calling Sambhaji Maharaj a 'gaddar'"
const RAUT_DESC = "Sanjay Raut says his 'gaddar' remark was about those who betrayed Sambhaji Maharaj, as BJP leaders and Maratha activists protest across Maharashtra."
const ASI_TITLE = "Two Held for ASI Joga Singh\u2019s Murder, Police Allege Links to ISI-Backed Network"
const ASI_DESC = "Punjab Police have arrested two men over the murder of ASI Joga Singh and allege they belong to a network backed by Pakistan\u2019s ISI, linked to attacks in Punjab and Madhya Pradesh."
const IPO_TITLE = 'Indian Mainboard IPOs Raised a Record \u20b91.84 Lakh Crore in 2026'
const IPO_DESC = 'Indian mainboard IPOs raised a record \u20b91.84 lakh crore across 128 issues in 2026, and the 10 largest brought in nearly \u20b91 lakh crore.'
const SAHARANPUR_TITLE = 'Allahabad HC Reserves Verdict, Keeps Stay on Damages Recovery in Saharanpur Mosque Case'

function textFix(pairs: [string, string][], extra: Partial<Row> = {}, faqPairs: [string, string][] = []): (r: Row) => Promise<Partial<Row> | null> {
  return async (r) => {
    const content = swap(r.content, pairs)
    if (content === null) return { content: '\u0000' }
    let faqs = r.faqs
    for (const [find, put] of faqPairs) faqs = swapFaqs(faqs, find, put)
    return { content, ...(faqPairs.length > 0 ? { faqs } : {}), ...extra }
  }
}

const FIXES: Fix[] = [
  {
    slug: 'sanjay-raut-apologises-after-gaddar-remark-on-sambhaji-maharaj-sparks-protests',
    what: 'headline no longer says he apologised; the body only has his denial',
    apply: textFix([
      ["Shiv Sena (UBT) MP Sanjay Raut has apologised after his remarks about 'gaddar' (traitor) in the context of Maratha history set off a political storm in Maharashtra. The Sanjay Raut apology follows heated protests", "Shiv Sena (UBT) MP Sanjay Raut has said he never called Chhatrapati Sambhaji Maharaj a traitor, after his remarks about 'gaddar' (traitor) in the context of Maratha history set off a political storm in Maharashtra. His clarification follows heated protests"],
      ["Sanjay Raut's apology comes after days of demonstrations in Mumbai and Thane, showing", "Sanjay Raut's remarks led to demonstrations in Mumbai and Thane, showing"],
      ['What happens next after the Sanjay Raut apology?', 'What happens next in the Sanjay Raut row?'],
      ['With Sanjay Raut having apologised, attention turns to whether this will de-escalate the protests', "Attention now turns to whether Raut's clarification will de-escalate the protests"],
    ], { title: RAUT_TITLE, seoTitle: RAUT_SEO, seoDescription: RAUT_DESC, excerpt: RAUT_DESC }, [
      ['Why did Sanjay Raut apologise?', 'Why are BJP leaders protesting against Sanjay Raut?'],
      ['Sanjay Raut apologised after his remarks about betrayal in Maratha history, which referenced Sambhaji Maharaj, led to protests by BJP leaders and Maratha activists.', 'BJP leaders and Maratha activists protested after his remarks about betrayal in Maratha history, which referenced Sambhaji Maharaj.'],
    ]),
  },
  {
    slug: 'two-held-for-asi-joga-singhs-murder-linked-to-isi-backed-terror-network',
    what: 'the ISI link is what police allege, not a fact',
    apply: textFix([
      ['What the investigation revealed about the ISI-backed terror network', 'What police allege about the ISI-backed network'],
      ['What it means for efforts against the ISI-backed terror network', 'What the arrests mean for the Joga Singh case'],
      ['With the arrests of Amritpal Singh and Gurpreet Singh, police have disrupted a group suspected of carrying out deadly attacks on security personnel in Punjab and Madhya Pradesh, making a significant dent in the network\u2019s operations.', 'Police have arrested Amritpal Singh and Gurpreet Singh, whom they suspect of attacks on police in Punjab and Madhya Pradesh, and say Amritpal Singh confessed to the shooting of ASI Joga Singh.'],
      ['The seizure of firearms and grenades highlights the level of planning and resources available to the suspects, and points to ongoing attempts by cross-border handlers to arm local operatives.', 'Police seized two hand grenades and two .30-bore pistols from the two men, who they say were handing the arms to another group in Amritsar.'],
    ], { title: ASI_TITLE, seoTitle: ASI_TITLE, seoDescription: ASI_DESC, excerpt: ASI_DESC }),
  },
  {
    slug: 'azam-khan-attacks-mohammed-shami-over-rld-post-shami-and-party-push-back',
    what: 'unattributed RLD criticism and guessing "What it means" points removed; Amroha link removed',
    apply: async (r) => {
      const unlinked = r.content
        .replace(/<a\s+href="\/article\/mohammed-shami-begins-process[^"]*"[^>]*>([^<]*)<\/a>/g, '$1')
        .replace(/<a\s+href="\/article\/up-deputy-cm-claims-samajwadi-party[^"]*"[^>]*>([^<]*)<\/a>/g, '$1')
      const cut = unlinked.replace(/\s*The RLD, responding to the attack, criticised Khan's stance[^<]*?approach\./, '')
      if (cut === unlinked) return { content: '\u0000' }
      const content = swap(cut, [
        ["Shami's direct response, supported by RLD leaders, signals the party's intention to defend its new appointee and stay united as it prepares for the 2027 Uttar Pradesh Assembly elections.", 'Shami answered Azam Khan himself, and RLD national general secretary Malook Nagar challenged the tone of Khan\u2019s remarks.'],
        ['With Shami now in a senior position, the RLD aims to leverage his public profile as part of its electoral strategy while navigating increased attention from both allies and opponents.', 'Shami takes up the RLD national general secretary post as a member of a party in the BJP-led NDA, ahead of the 2027 Uttar Pradesh Assembly elections.'],
        ["As the Uttar Pradesh Assembly election draws closer, Shami is expected to play a more visible role within the RLD and the broader NDA alliance. The party's campaign will likely highlight his appointment as it seeks to broaden its appeal among voters in the state.", 'The 2027 Uttar Pradesh Assembly elections are the next test for Shami in his new RLD post.'],
      ])
      return content === null ? { content: '\u0000' } : { content }
    },
  },
  {
    slug: 'supreme-court-order-revives-noida-sports-city-projects-metro-expansion-gets',
    what: 'moved to draft (the Supreme Court order is not identified and the main quote is from unnamed officials)',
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
    slug: 'top-10-ipo-stories-of-2026-record-184-lakh-crore-raised-in-india',
    what: 'no "Top 10" headline over five IPOs; the unsourced 336-IPO figures removed',
    apply: async (r) => {
      const cut = r.content.replace(/<h2>How did smaller IPOs and the broader market fare\?<\/h2>\s*<p>Looking beyond the headline IPOs[\s\S]*?<\/p>/, '')
      if (cut === r.content) return { content: '\u0000' }
      const content = swap(cut, [
        ['The top 10 IPO stories of 2026 reflect a record-breaking year for Indian capital markets, with mainboard', '2026 was a record-breaking year for Indian capital markets, with mainboard'],
        ['With \u20b91.84 lakh crore raised through mainboard IPOs, the top 10 IPO stories of 2026 underscore a record year that signals robust investor participation and greater opportunities for companies to raise capital.', 'Mainboard IPOs raised \u20b91.84 lakh crore across 128 issues up to December 21, a record for Indian companies raising capital.'],
      ])
      return content === null ? { content: '\u0000' } : { content, title: IPO_TITLE, seoTitle: IPO_TITLE, seoDescription: IPO_DESC, excerpt: IPO_DESC }
    },
  },
  {
    slug: 'jalalabad-doctor-suicide-husband-faces-abetment-case-after-familys-complaint',
    what: 'FAQ no longer accuses the mother-in-law of physical abuse (not in the article)',
    apply: async (r) => {
      const find = 'threats, and physical mistreatment by her husband and mother-in-law.'
      if (!(r.faqs ?? []).some((f) => f.answer.includes(find))) return { content: '\u0000' }
      return { faqs: swapFaqs(r.faqs, find, 'threats and physical abuse.') }
    },
  },
  {
    slug: 'allahabad-hc-holds-order-stops-damages-recovery-in-saharanpur-mosque-demolition',
    what: 'headline says the verdict is reserved and the stay continues',
    apply: textFix([
      ['The Allahabad High Court has put its decision on hold regarding a petition that disputes', 'The Allahabad High Court has reserved its verdict on a petition that disputes'],
      ['The court also blocked authorities from recovering \u20b96.41 crore in damages', 'The court also kept in place the stay on recovering \u20b96.41 crore in damages'],
      ['The Saharanpur administration and district authorities cannot enforce the financial penalty or take further steps based on the eviction order until the High Court gives its ruling.', 'The Saharanpur administration cannot recover the \u20b96.41 crore penalty until the High Court gives its ruling.'],
      ['<li>The outcome of this case will influence how disputes over long-used religious sites on government land are handled in Uttar Pradesh, especially in cases where historical claims conflict with official land records.</li>', ''],
    ], { title: SAHARANPUR_TITLE, seoTitle: SAHARANPUR_TITLE, seoDescription: 'The Allahabad High Court has reserved its verdict on the Saharanpur mosque demolition and continued the stay on recovering \u20b96.41 crore in damages from the management.' }),
  },
  {
    slug: 'three-killed-in-zaporizhzhia-as-russia-and-ukraine-confirm-major-prisoner-swap',
    what: 'subheadings match their sections; Russia\u2019s claim stays Russia\u2019s in the FAQ',
    apply: textFix([
      ['How Ukrainian and Russian officials described the recent Zaporizhzhia attacks', 'How Ukrainian and Russian officials described the latest strikes and the swap'],
      ['Who was affected by the Zaporizhzhia attacks?', 'Who was affected by the latest strikes?'],
      ["President Zelenskyy's warning signals that attacks on key infrastructure may intensify before the truce, leaving many Ukrainians bracing for further disruptions to electricity, heating, and water supplies.", 'President Zelenskyy has warned that Russia is planning a large-scale strike on energy, water and transport before the second phase of the ceasefire.'],
    ], {}, [
      ['Russian officials said their drones struck port facilities in Kiliia, Odesa region, where military cargo is kept, and a tugboat southwest of Odesa.', 'Russia\u2019s Ministry of Defence said its drones targeted port facilities in Kiliia, Odesa region, which it said hold military cargo, and a tugboat south-west of Odesa.'],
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
