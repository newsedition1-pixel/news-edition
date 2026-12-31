/**
 * NewsEdition Magazine (owner 29 Dec 2026): on the 1st of every month at 9 AM IST a 40-page print PDF of the month just ended,
 * laid out like the November 2026 issue he approved, with real licensed photos. Pure helpers, shared by the site routes and tests.
 */

export const MAGAZINE_ISSUES_KEY = 'magazineIssues'
/** The November 2026 issue was Vol. 01, issue 1; issues count on from there. */
const FIRST_ISSUE = { year: 2026, month: 11 }
export const STORY_COUNT = 31

export type Section = 'up' | 'india' | 'world' | 'economy' | 'sport' | 'technology' | 'culture'
export const SECTIONS: Section[] = ['up', 'india', 'world', 'economy', 'sport', 'technology', 'culture']
/** How many of the 31 story pages each section gets (UP first: his readers). The planner may move one page between sections. */
export const SECTION_PAGES: Record<Section, number> = { up: 6, india: 7, world: 5, economy: 4, sport: 5, technology: 3, culture: 1 }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const IST_MS = 5.5 * 60 * 60 * 1000

/** "2026-12" or null. */
export function parseMonth(s: unknown): { year: number; month: number } | null {
  const m = typeof s === 'string' ? /^(\d{4})-(\d{2})$/.exec(s) : null
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  return year >= 2026 && year <= 2100 && month >= 1 && month <= 12 ? { year, month } : null
}

/** The month the issue is about: on 1 January 2027 that is "2026-12". `now` is a real instant; months are counted in IST. */
export function previousMonth(now: Date): string {
  const ist = new Date(now.getTime() + IST_MS)
  let y = ist.getUTCFullYear()
  let m = ist.getUTCMonth() // 0-based current month = 1-based previous month
  if (m === 0) {
    y -= 1
    m = 12
  }
  return `${y}-${String(m).padStart(2, '0')}`
}

/** Start (inclusive) and end (exclusive) of the month, as UTC instants of IST midnights. */
export function monthWindow(month: string): { from: Date; to: Date } {
  const p = parseMonth(month)
  if (!p) throw new Error(`bad month ${month}`)
  const from = new Date(Date.UTC(p.year, p.month - 1, 1) - IST_MS)
  const to = new Date(Date.UTC(p.month === 12 ? p.year + 1 : p.year, p.month % 12, 1) - IST_MS)
  return { from, to }
}

export function issueMeta(month: string) {
  const p = parseMonth(month)
  if (!p) throw new Error(`bad month ${month}`)
  const name = MONTHS[p.month - 1]
  const days = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate()
  const issueNo = (p.year - FIRST_ISSUE.year) * 12 + (p.month - FIRST_ISSUE.month) + 1
  return {
    month,
    label: `${name} ${p.year}`,
    volume: 'Vol. 01',
    issue_no: issueNo,
    period: `1–${days} ${name} ${p.year}`,
    next_label: MONTHS[p.month % 12],
    days,
    fileName: `newsedition-magazine-${name.toLowerCase()}-${p.year}.pdf`,
  }
}

export const isMagazinePath = (p: string) => /^magazine\/\d{4}-\d{2}\/newsedition-magazine-[a-z]+-\d{4}(-[a-z0-9]{6})?\.pdf$/.test(p)
/** The small web copy of the issue's cover (owner's artwork), shown on the public E-Magazine pages. */
export const isMagazineCoverPath = (p: string) => /^magazine\/\d{4}-\d{2}\/cover-[a-z]+-\d{4}\.jpg$/.test(p)
const BLOB_MAGAZINE_URL = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/magazine\//

export interface MagazineIssue {
  month: string
  label: string
  url: string
  bytes: number
  pages: number
  createdAt: string
  /** Web copy of the cover, set by /api/magazine/web. */
  cover?: string
}

export function parseIssues(raw: string | null): MagazineIssue[] {
  try {
    const v = JSON.parse(raw ?? '[]')
    return Array.isArray(v)
      ? v
          .filter((x) => x && typeof x.month === 'string' && typeof x.url === 'string' && BLOB_MAGAZINE_URL.test(x.url))
          .map((x) => (x.cover === undefined || (typeof x.cover === 'string' && BLOB_MAGAZINE_URL.test(x.cover)) ? x : { ...x, cover: undefined }))
      : []
  } catch {
    return []
  }
}

/** Newest first, one entry per month (a re-run replaces the month's old entry, keeping its web cover). */
export function addIssue(list: MagazineIssue[], issue: MagazineIssue): MagazineIssue[] {
  const old = list.find((x) => x.month === issue.month)
  const next = old?.cover && !issue.cover ? { ...issue, cover: old.cover } : issue
  return [next, ...list.filter((x) => x.month !== issue.month)].sort((a, b) => b.month.localeCompare(a.month)).slice(0, 60)
}

// ─── Checking what the writer returns ────────────────────────────────────────

/** Quotes, dashes and spaces made the same, so a quote can be found in its source article. */
export function normalise(s: string): string {
  return s
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim()
}

/** A direct quote is kept only when its words are in the source text (punctuation at the ends aside). */
export function quoteInSource(quote: string, source: string): boolean {
  const q = normalise(quote).replace(/^["'\s.,…]+|["'\s.,…!?]+$/g, '')
  return q.length >= 8 && normalise(source).includes(q)
}

export type BodyBlock = string | { h: string }

export interface Story {
  id: string
  section: Section
  kicker: string
  headline: string
  standfirst: string
  toc?: string
  body: BodyBlock[]
  caption?: string
  photo?: string
  factbox?: { title: string; rows: [string, string][] }
  quote?: { text: string; by: string }
  chart?: { title: string; bars: [string, number][] }
  /** Ids of the published articles the story was written from, so the web page can link to them. */
  sources?: number[]
}

export interface PhotoSlot {
  id: string
  person?: string
  categories?: string[]
  search?: string[]
  must?: string
  landscape?: boolean
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const words = (s: string) => (s.match(/\S+/g) ?? []).length
/** Outlet names never appear in the text (owner 15 Dec 2026); people and their quotes stay. */
const OUTLET_RE = /\b(according to|reported by|told|said in an interview with)\s+(PTI|ANI|IANS|Reuters|AP|AFP|NDTV|BBC|CNN|the Hindu|Hindustan Times|Times of India|Indian Express|India Today|News18|Zee News|Aaj Tak|Dainik Jagran|Amar Ujala|Bloomberg|Moneycontrol|Mint|Economic Times)\b[^.]*\.?/gi

/**
 * The checked story, or null with the reason. Keeps only what the layout can hold: 2 to 12 paragraphs of 300-560 words in all,
 * at most 6 fact rows and a quote that is really in the source. Text that credits a news outlet is taken out.
 */
export function checkStory(raw: unknown, id: string, section: Section, source: string): { story: Story | null; issues: string[] } {
  const issues: string[] = []
  const r = (raw ?? {}) as Record<string, unknown>
  const clean = (s: string) => s.replace(OUTLET_RE, '').replace(/\s+/g, ' ').trim()
  const body: BodyBlock[] = []
  for (const b of Array.isArray(r.body) ? r.body : []) {
    if (typeof b === 'string' && b.trim()) body.push(clean(str(b, 1400)))
    else if (b && typeof b === 'object' && typeof (b as { h?: unknown }).h === 'string') body.push({ h: str((b as { h: string }).h, 40) })
  }
  while (body.length && typeof body[body.length - 1] !== 'string') body.pop()
  const paras = body.filter((b): b is string => typeof b === 'string')
  const total = paras.reduce((n, p) => n + words(p), 0)
  if (paras.length < 2) issues.push('fewer than 2 paragraphs')
  if (total < 260) issues.push(`body too short (${total} words)`)
  const headline = clean(str(r.headline, 110))
  const standfirst = clean(str(r.standfirst, 260))
  const kicker = str(r.kicker, 60)
  if (!headline || !standfirst || !kicker) issues.push('missing kicker, headline or standfirst')
  let quote: Story['quote']
  const q = r.quote as { text?: unknown; by?: unknown } | undefined
  if (q && typeof q.text === 'string' && typeof q.by === 'string') {
    if (quoteInSource(q.text, source)) quote = { text: str(q.text, 220).replace(/^["“]|["”]$/g, ''), by: str(q.by, 80) }
    else issues.push('quote not found in the source, dropped')
  }
  // Direct quotes in the body must be in the source too: a paragraph with an invented quote is dropped.
  const kept: BodyBlock[] = []
  for (const b of body) {
    if (typeof b === 'string') {
      const quoted = [...b.matchAll(/“([^”]{8,})”|"([^"]{8,})"/g)].map((m) => m[1] ?? m[2])
      if (quoted.some((t) => !quoteInSource(t, source))) {
        issues.push('paragraph with a quote not in the source, dropped')
        continue
      }
    }
    kept.push(b)
  }
  let factbox: Story['factbox']
  const f = r.factbox as { title?: unknown; rows?: unknown } | undefined
  if (f && Array.isArray(f.rows)) {
    const rows = f.rows
      .filter((x): x is [string, string] => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && typeof x[1] === 'string')
      .map(([a, b]) => [str(a, 48), str(b, 28)] as [string, string])
      .filter(([a, b]) => a && b && normalise(source).includes(normalise(b).replace(/^[₹$]/, '').split(/[ /→]/)[0]))
      .slice(0, 6)
    if (rows.length >= 2) factbox = { title: str(f.title, 40) || 'At a glance', rows }
  }
  const keptParas = kept.filter((b) => typeof b === 'string').length
  if (keptParas < 2) issues.push('too little left after the checks')
  const story: Story = {
    id, section, kicker, headline, standfirst, toc: str(r.toc, 70) || undefined, body: kept,
    caption: str(r.caption, 140) || undefined, factbox, quote,
  }
  const fatal = issues.some((i) => /fewer than|too short|missing|too little/.test(i))
  return { story: fatal ? null : story, issues }
}

/** A photo request from the writer, kept to what the photo finder understands. People and places only, no free text search of events. */
export function checkPhotoSlot(raw: unknown, id: string): PhotoSlot | null {
  const r = (raw ?? {}) as Record<string, unknown>
  const person = str(r.person, 60)
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => str(x, 80)).filter(Boolean).slice(0, n) : [])
  const categories = list(r.categories, 4)
  const search = list(r.search, 3)
  const mustWords = list(r.must, 4).map((w) => w.toLowerCase().replace(/[^a-z0-9 ]/g, '')).filter((w) => w.length >= 3)
  if (person) return { id, person, landscape: false }
  if (!categories.length && !search.length) return null
  return { id, categories, search, must: mustWords.length ? mustWords.join('|') : undefined, landscape: true }
}
