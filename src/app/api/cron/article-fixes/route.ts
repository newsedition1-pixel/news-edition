import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { getSetting, setSetting } from '@/lib/settings'
import { bylineAfterMove, pickAuthorId } from '@/lib/news/desks'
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
 * One-off fixes from the 31 Dec 2026 night quality watch, approved by the owner ("Haan, theek karo", 31 Dec 15:45 UTC). Nothing
 * new is added: each claim the sources do not carry is attributed, narrowed to what they say, or removed. Avalanche: the
 * officials' 23 is for Jammu and Kashmir (PTI, 29 Dec), not both territories, and the boulder deaths are not avalanche deaths.
 * Venezuela: "majority control" is the White House's claim; the US government's own stake is 35% of NABEP's parent; the Cuba
 * section rested on unnamed reports. Jaipur goes to State (byline follows the desk). Gurugram: only DLF sold out; the 575 crore
 * is the project's estimated sales potential. JNU and Greater Noida: what the accused admitted, and what the police say, stay
 * claims. The old text, FAQs and status are saved first in the night fix's backup list (`night-fix.yml`, restore=<slug>); the old
 * headlines and descriptions are in this file's git history. The fixes of 30 Dec ran once and are done (run 52791694224).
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

const AVALANCHE_TITLE = 'Avalanche Toll in J&K Rises to 23; Seven Dead at Ladakh\u2019s Minamarg, Three Missing'
const AVALANCHE_DESC = 'Officials put the avalanche death toll in Jammu and Kashmir at 23, seven people have died at Minamarg in Ladakh, and three people are still missing in Kashmir.'
const VENEZUELA_TITLE = 'Trump Touts Venezuela Oil Deal as US Takes 35% Stake in Firm Holding Key Fields'
const VENEZUELA_DESC = 'The White House says the deal gives the US majority control of Venezuelan oil reserves; the US government takes a 35% stake in the parent of NABEP, which holds 17 fields.'
const GURUGRAM_DESC = 'DLF\u2019s Aureva in Gurugram sold all 172 senior living homes for \u20b91,985 crore in 2026, as NRIs and wealthy retirees drive demand and more developers enter the segment.'
const JNU_EXCERPT = 'Delhi Police say a JNU engineering student was killed by his roommate after repeated disputes. Police say the accused admitted to the attack; the students\u2019 union says it has never heard of such a killing on campus.'

const FIXES: Fix[] = [
  {
    slug: 'avalanche-toll-rises-to-23-in-jk-ladakh-three-still-missing',
    what: 'toll as the sources give it: 23 in J&K, seven at Minamarg in Ladakh; boulder deaths no longer listed as avalanche deaths',
    apply: fix([
      ['The avalanche toll in J&K and Ladakh has reached 23 after recent recoveries in snow-bound regions, while three people remain missing as search efforts continue.',
        'Officials have put the avalanche death toll in Jammu and Kashmir at 23, and seven people have died at Minamarg in Ladakh, while three people remain missing as search efforts continue.'],
      [' Across both Union Territories, officials confirmed that the death toll from avalanches had reached 23 by Wednesday.', ' In Jammu and Kashmir, officials put the death toll from avalanches at 23.'],
      ['making a total of 12 deaths in Kashmir linked to the avalanches. Among those who died were Army personnel, tourists from Odisha who lost their lives in a boulder slip, a businessman from Meerut who succumbed to the harsh conditions, and local villagers in high-altitude areas.',
        'making 12 avalanche deaths in Bandipora district. Among those who died in the avalanches were Army personnel and local villagers in high-altitude areas.'],
      ['With 23 deaths confirmed and three people unaccounted for,', 'With 23 deaths in Jammu and Kashmir, seven at Minamarg and three people unaccounted for,'],
    ], [], { title: AVALANCHE_TITLE, seoTitle: 'Avalanche toll in J&K rises to 23; seven dead at Minamarg', seoDescription: AVALANCHE_DESC, excerpt: AVALANCHE_DESC }),
  },
  {
    slug: 'trump-touts-venezuela-oil-deal-as-us-gains-control-of-key-reserves',
    what: '"majority control" attributed to the White House, the 35% stake stated as the fact sheet gives it, the unsourced Cuba section removed',
    apply: fix([
      ['has announced a sweeping agreement granting the United States majority control over a vast portion of Venezuela',
        'has announced an agreement that it says gives the United States majority control over a vast portion of Venezuela'],
      ['The official statement from the White House details that the US now holds a majority stake in over 65 billion barrels',
        'The White House fact sheet says the US has secured majority control of more than 65 billion barrels'],
      ['the US government acquires a 35 percent share in NABEP', 'a US government office acquires a 35 percent equity stake in NABEP\u2019s corporate parent'],
      ['The US government now controls a majority stake in Venezuela\u2019s oil reserves and can purchase a significant share of the output at cost,',
        'The US government gets a 35 percent stake in the parent of the company holding the fields and can buy 20 percent of the output at production cost,'],
      [' In Cuba, ongoing negotiations and pressure from Washington could lead to further actions aimed at opening the economy to US interests if Havana agrees to the terms.', ''],
    ], [
      { q: 'How much of Venezuela', answer: 'The White House says the US has secured majority control of more than 65 billion barrels of proven reserves. The US government\u2019s own holding is a 35 percent stake in the parent of NABEP, which holds the fields.' },
      { q: 'What resources in Cuba', drop: true },
    ], { title: VENEZUELA_TITLE, seoTitle: 'Venezuela oil deal: US takes 35% stake in NABEP parent', seoDescription: VENEZUELA_DESC, excerpt: VENEZUELA_DESC },
    [/<h2>What is the US seeking in Cuba\?<\/h2>\s*<p>[\s\S]*?<\/p>\s*<p>There are also reports[\s\S]*?<\/p>\s*/]),
  },
  {
    slug: 'jaipur-police-call-american-accused-extremely-cunning-extend-custody',
    what: 'moved from World to State (byline follows the State desk)',
    apply: async (r) => {
      const [state] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'state')).limit(1)
      if (!state || r.categoryId === state.id) return null
      const [from] = r.categoryId ? await db.select({ slug: categories.slug }).from(categories).where(eq(categories.id, r.categoryId)).limit(1) : []
      const [author] = r.authorId ? await db.select({ name: users.name }).from(users).where(eq(users.id, r.authorId)).limit(1) : []
      const deskName = bylineAfterMove(author?.name, from?.slug, 'state')
      const authorId = deskName ? pickAuthorId(await db.select({ id: users.id, name: users.name, role: users.role, banned: users.banned, createdAt: users.createdAt }).from(users), deskName) : null
      return { categoryId: state.id, ...(authorId ? { authorId } : {}) }
    },
  },
  {
    slug: 'senior-living-gurugram-sees-surge-as-dlfs-1985-crore-project-sells-out',
    what: 'only DLF is reported sold out; the 575 crore is the estimated sales potential, as reported',
    apply: fix([
      ['Senior living Gurugram projects saw unprecedented success in 2026, with leading developers selling out premium retirement homes and drawing a new generation of affluent buyers, including non-resident Indians.',
        'Senior living in Gurugram drew strong demand in 2026, with DLF selling out its premium retirement homes and more developers launching projects for affluent buyers, including non-resident Indians.'],
      ['The remarkable sales figures and rapid expansion of luxury senior housing options', 'The sales and new launches of luxury senior housing'],
      ['and is projected to yield \u20b9575 crore in sales.', 'and has an estimated sales potential of \u20b9575 crore.'],
      ['with a 164-home project valued at \u20b9575 crore,', 'with a 164-home project,'],
    ], [
      { q: 'What is the value of Signature Global', answer: 'The Manasum Varishta project by Signature Global and Manasum in Gurugram has an estimated sales potential of \u20b9575 crore.' },
    ], { seoDescription: GURUGRAM_DESC }),
  },
  {
    slug: 'jnu-student-killed-by-roommate-in-hostel-room-delhi-police-say',
    what: '"confessed" and "first murder on campus" reworded to what police and the students\u2019 union said',
    apply: fix([
      ['The killing is the first of its kind at Jawaharlal Nehru University, according to the student union,',
        'The students\u2019 union says it has never heard of such a killing at Jawaharlal Nehru University,'],
    ], [
      { q: 'Who is accused of killing', answer: 'Amgothu Narendra, a 20-year-old third-year engineering student from Telangana and the victim\u2019s roommate, is accused. Police say he admitted to the attack.' },
    ], { excerpt: JNU_EXCERPT }),
  },
  {
    slug: 'eight-held-in-greater-noida-honey-trap-case-two-injured-in-police-shootout',
    what: '"gang dismantled" and "among the first BNS cases" removed; the three-year pattern is the police\u2019s claim',
    apply: fix([
      ['The arrests bring to light a three-year-long pattern of extortion targeting men in the Delhi-NCR region.', 'Police say the group had been targeting men in the Delhi-NCR region this way for three years.'],
      ['<li>With this arrest, a gang accused of targeting men through dating apps and robbing them in Greater Noida and nearby areas has been dismantled, according to Bisrakh police.</li>',
        '<li>Bisrakh police say the eight arrested are accused of targeting men through dating apps and robbing them in Greater Noida and nearby areas; the investigation is still going on.</li>'],
    ], [], {}, [/\s*<li>This investigation is among the first in the region to use multiple sections of the Bharatiya Nyaya Sanhita[^<]*<\/li>/]),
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
