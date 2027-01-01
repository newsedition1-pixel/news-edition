/**
 * The AI newsroom: three anchored news videos a day (one English, two Hindi) made from the site's own
 * published stories. The `newsroom.yml` workflow on GitHub asks /api/newsroom/story for the next story and
 * its script, makes the voice, the AI anchor and the graphics, renders a 16:9 video and a vertical Short,
 * and uploads them. This file holds the pure parts: which story, the script prompt and its checks, and the
 * words that go with each upload (title, description, captions, with the AI disclosure).
 */
import { htmlToText } from '../news/quality'
import { isSensitive } from '../social/xcopy'
import { publisherOf } from '../social/xvideo'

export type NewsroomLang = 'hi' | 'en'

/** Stories older than this are not made into videos. */
export const NEWSROOM_MAX_AGE_MS = 48 * 60 * 60 * 1000
/** A story that already had a video in the last few days is not used again (in either language). */
export const NEWSROOM_REUSE_MS = 4 * 24 * 60 * 60 * 1000
/** How many stories one request may try before it gives up for this slot. */
export const NEWSROOM_TRIES = 3
export const NEWSROOM_LOG_MAX = 60

// ── which story ─────────────────────────────────────────────────────────────

export interface NewsroomRow {
  id: number
  slug: string
  title: string
  excerpt: string | null
  content: string
  isBreaking: boolean
  isFeatured: boolean
  publishedAt: Date | null
  categorySlug: string | null
  categoryName: string | null
}

export interface NewsroomLogEntry {
  articleId: number
  slug: string
  lang: NewsroomLang
  at: string
  title: string
  /** Made for a Haryana slot (haryanaDesk.ts). */
  desk?: 'haryana'
  /** Where each upload went: a platform's post id, or why it was not posted. */
  results?: Record<string, { ok: boolean; ref?: string; error?: string; skipped?: string }>
}

export function parseNewsroomLog(raw: string | null): NewsroomLogEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    return v.filter((e): e is NewsroomLogEntry => !!e && typeof e === 'object' && typeof (e as NewsroomLogEntry).articleId === 'number' && typeof (e as NewsroomLogEntry).at === 'string')
  } catch {
    return []
  }
}

/** Newest first, one entry per article and language, capped. */
export function addNewsroomEntry(log: NewsroomLogEntry[], entry: NewsroomLogEntry, max = NEWSROOM_LOG_MAX): NewsroomLogEntry[] {
  const rest = log.filter((e) => !(e.articleId === entry.articleId && e.lang === entry.lang))
  return [entry, ...rest].slice(0, max)
}

export function usedRecently(log: NewsroomLogEntry[], articleId: number, now: Date): boolean {
  return log.some((e) => e.articleId === articleId && now.getTime() - new Date(e.at).getTime() < NEWSROOM_REUSE_MS)
}

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean).length

/**
 * What viewers actually watch, from NewsEdition's own Shorts and Reels (YouTube and Instagram, 8 to 22 Dec 2026):
 * entertainment, sports, people-in-the-news and practical city news (traffic, trains, flights, weather) got 100 to
 * 730 views, while summit declarations, treaties, ministry guidance and monthly inflation figures got 0 to 10.
 * Video slots lean towards the first kind; the site itself still publishes everything.
 */
const CATEGORY_APPEAL: Record<string, number> = {
  entertainment: 14, sports: 12, technology: 4, 'haryana-news': 4, 'uttar-pradesh-news': 4, 'delhi-news': 4, 'maharashtra-news': 4, 'karnataka-news': 4, 'tamil-nadu-news': 4, 'kerala-news': 4, state: 3, business: 0, india: 0, world: -2, governance: -4, politics: -6,
}
const PULL = /\b(bigg boss|box office|trailer|wedding|actor|actress|film|movie|ipl|cricket|world cup|match|wins?|winner|champion|traffic|metro|train|flights?|airport|holiday|exam|results?|salary|jobs?|price|petrol|diesel|gold|weather|cyclone|rain|tiger|viral|record|youngest|first ever)\b/i
const DULL = /\b(g20|summit|declaration|treaty|mou|memorandum|strategic partnership|bilateral|in-principle|guidance|framework|wholesale inflation|wpi|cpi|retail inflation|consultation paper|committee meeting)\b/i

/**
 * Owner 23 Dec 2026: the YouTube channel is Hindi only and its subscribers came for Uttar Pradesh news, so the Hindi slots
 * put UP stories first, then Uttarakhand and Punjab (his election split: 80% UP, 15% Uttarakhand and Punjab). Places only:
 * party politics, crime and faith still stay out of the videos (isSensitive).
 */
const UP_PLACES = /\b(uttar pradesh|lucknow|kanpur|varanasi|prayagraj|allahabad|agra|meerut|gorakhpur|ayodhya|noida|greater noida|ghaziabad|bareilly|aligarh|mathura|vrindavan|jhansi|moradabad)\b|उत्तर प्रदेश|यूपी|लखनऊ|कानपुर|वाराणसी|प्रयागराज|आगरा|मेरठ|गोरखपुर|अयोध्या|नोएडा|गाजियाबाद|गाज़ियाबाद|बरेली|अलीगढ़|मथुरा|वृंदावन|झांसी|मुरादाबाद/i
const NEAR_PLACES = /\b(uttarakhand|dehradun|haridwar|rishikesh|nainital|punjab|amritsar|ludhiana|jalandhar|patiala|mohali)\b|उत्तराखंड|देहरादून|हरिद्वार|ऋषिकेश|नैनीताल|पंजाब|अमृतसर|लुधियाना|जालंधर|पटियाला|मोहाली/i

export function regionScore(row: Pick<NewsroomRow, 'title'> & { excerpt?: string | null }, lang: NewsroomLang): number {
  if (lang !== 'hi') return 0
  const text = `${row.title} ${row.excerpt ?? ''}`
  return UP_PLACES.test(text) ? 18 : NEAR_PLACES.test(text) ? 8 : 0
}

export function appealScore(row: Pick<NewsroomRow, 'title' | 'categorySlug'> & { excerpt?: string | null }, lang?: NewsroomLang): number {
  return (CATEGORY_APPEAL[row.categorySlug ?? ''] ?? 0) + (PULL.test(row.title) ? 8 : 0) - (DULL.test(row.title) ? 10 : 0) + (lang ? regionScore(row, lang) : 0)
}

/**
 * How strongly a story suits the video slot: breaking and featured stories first, then what viewers watch (see
 * appealScore), then fuller stories, then the newest. A story needs enough substance (about 250 words) for a
 * two-minute explainer.
 */
export function storyScore(row: NewsroomRow, now: Date, lang?: NewsroomLang): number {
  if (!row.publishedAt) return -1
  const ageH = (now.getTime() - row.publishedAt.getTime()) / 3_600_000
  const words = wordsOf(htmlToText(row.content))
  if (words < 250) return -1
  const base = (row.isBreaking ? 30 : 0) + (row.isFeatured ? 20 : 0) + Math.min(words, 1200) / 60 - ageH * 0.2
  // The appeal only reorders the stories that suit a video; it never lets in or shuts out a story by itself.
  return base < 0 ? base : base + 40 + appealScore(row, lang)
}

/** The best recent stories for the next video (at most `limit`): safe topics, enough substance, no recent video. */
export function pickNewsroomRows(rows: NewsroomRow[], log: NewsroomLogEntry[], now: Date, limit = NEWSROOM_TRIES, lang?: NewsroomLang): NewsroomRow[] {
  return rows
    .filter((r) => r.publishedAt && now.getTime() - r.publishedAt.getTime() <= NEWSROOM_MAX_AGE_MS)
    .filter((r) => !usedRecently(log, r.id, now))
    // Harm, crime, faith and party politics stay out of the videos: the site's legal guards (no victim
    // identity, no suicide method, no religion or caste names) are easier to keep in text than in a script read aloud.
    .filter((r) => !isSensitive({ title: r.title, excerpt: r.excerpt }))
    .map((r) => ({ r, s: storyScore(r, now, lang) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.r)
}

// ── the script ──────────────────────────────────────────────────────────────

export type NewsroomVisual =
  | { kind: 'headline'; title: string; kicker?: string }
  | { kind: 'compare'; title: string; unit: string; items: { label: string; value: number; highlight?: boolean }[] }
  | { kind: 'points'; title: string; points: string[] }
  | { kind: 'proscons'; title: string; pros: string[]; cons: string[]; prosLabel: string; consLabel: string }
  | { kind: 'number'; value: string; label: string }

export interface NewsroomSegment {
  id: string
  role: 'anchor' | 'vo'
  text: string
  duration: number
  strap?: string
  visual?: NewsroomVisual
  /** English stock-footage search terms for the licensed video clips shown under this part (Pexels). */
  broll?: string[]
}

/** The renderer's input (newsroom/src/types.ts VideoSpec), without the media the workflow adds. */
export interface NewsroomSpec {
  lang: NewsroomLang
  topic: string
  segments: NewsroomSegment[]
  ticker: string[]
  aiBadge: string
  handle: string
  anchorFocusX: number
  /** Shorts only: the hook drawn over the first seconds. */
  hook?: { text: string; seconds: number }
}

/** A vertical Short/Reel cut from the video: a hook card, then consecutive segments of the same script. */
export interface NewsroomShort {
  title: string
  segments: string[]
}

/**
 * Seconds a Short spends before its first spoken word. Zero: the hook is drawn over the first part while the voice
 * already runs (a silent 2.2 s title card came first until Dec 2026, and most viewers swiped away within it).
 */
export const SHORT_HOOK_S = 0
/** How long the hook stays drawn big over the start of a Short. */
export const SHORT_HOOK_DRAW_S = 2.6
/** Shorts and Reels stay under a minute so that every platform treats them as Shorts. */
export const SHORT_MAX_S = 58
export const SHORT_MIN_S = 15
export const SHORTS_MAX = 4

export interface NewsroomScript {
  shorts: NewsroomShort[]
  spec: NewsroomSpec
  /** A YouTube title without the channel name (added by `uploadWords`). */
  title: string
  /** Two or three plain sentences for the description. */
  summary: string
  hashtags: string[]
}

export const NEWSROOM_HANDLE = '@NewsEdition'
/** Where the chosen anchor stands in her picture (0 left, 1 right), so the vertical Short keeps her in frame. */
export const NEWSROOM_ANCHOR_FOCUS_X = 0.82

/** Characters of Hindi, or words of English, per second of speech (measured on the first test videos). */
const HI_CHARS_PER_S = 14.8
const EN_WORDS_PER_S = 2.6

export function speechSeconds(text: string, lang: NewsroomLang): number {
  return lang === 'hi' ? text.length / HI_CHARS_PER_S : wordsOf(text) / EN_WORDS_PER_S
}

const LIMITS = {
  // Whole video: about 2 to 3 minutes (owner's limit: 3 minutes at most).
  total: { min: 90, max: 180 },
  // The two anchor parts are paid by the second (AI anchor), so they stay short.
  anchor: { min: 6, max: 22 },
  vo: { min: 5, max: 40 },
  segments: { min: 5, max: 9 },
}

export function buildScriptPrompt(a: { title: string; text: string; categoryName: string | null }, lang: NewsroomLang): { system: string; user: string } {
  const language = lang === 'hi'
    ? 'Write everything in natural, proper spoken Hindi in Devanagari script, the way a Hindi TV news anchor speaks: clear, simple, no heavy Sanskrit words, common English terms (GDP, UPI) kept as Indians say them. Write numbers the way they are spoken in Hindi words in "text" (for example "ढाई सौ अरब डॉलर"), but use digits on screen ("title", "points", "value").'
    : 'Write everything in clear Indian English, the way a prime-time English news anchor speaks.'
  const system = [
    'You are the script editor of NewsEdition, an Indian digital news channel. You turn one published news story into the script of a two-minute anchored news video.',
    language,
    'Structure, as JSON segments in this order:',
    '1. "open" (role "anchor"): the hook. Its FIRST sentence is the hook itself, spoken in the first two seconds: the most surprising concrete fact (a number, a name, a first or a record) or a direct question the story answers. No greeting, no "namaskar", no "aaj ki khabar", no "in today\'s news" lead-in. Then why it matters to the viewer. 2 to 3 sentences.',
    '2. "what" (role "vo", visual "headline"): what happened, who said or decided what, when.',
    '3. "numbers" (role "vo", visual "compare" or "number"): only if the story has real figures; use the figures exactly as in the story. Leave this segment out if there are no real figures.',
    '4. "context" (role "vo", visual "points"): background and how it works, 2 to 4 short points on screen.',
    '5. "proscons" (role "vo", visual "proscons"): analysis: merits and demerits, or who gains and who loses, 2 or 3 each, fair to every side.',
    '6. "impact" (role "vo", visual "points" or "number"): what it means for ordinary people and what to watch next.',
    '7. "close" (role "anchor"): one line to sum up, then ask viewers for their view in the comments. 2 sentences.',
    'Rules: use only facts that are in the story; never invent figures, quotes, dates or names. Name people who made statements, but never name any newspaper, channel, agency or website as a source. No links, hashtags or emoji in "text". No opinions of your own beyond the merits and demerits. Neutral, factual tone; no clickbait words like "shocking".',
    lang === 'hi'
      ? 'Length (strict, it is counted): the whole script 1,800 to 2,400 Devanagari characters in "text" (2 to 2:45 minutes; never more than 3 minutes); "open" at most 280 characters, "close" at most 200, every other segment at most 500.'
      : 'Length (strict, it is counted): the whole script 300 to 420 words in "text" (2 to 2:45 minutes; never more than 3 minutes); "open" at most 50 words, "close" at most 35, every other segment at most 95.',
    'Also plan 2 to 4 vertical Shorts/Reels cut from the same script: each is 1 to 3 consecutive segments that make sense on their own and read in 20 to 55 seconds, with its own hook "title". The title is drawn big on screen in the first 2.6 seconds while the voice starts, and it is the YouTube Short title: at most 45 characters, in the language of the script, a concrete number or name, or a question the clip answers ("₹50 लाख किसे मिले?", "Why 300 flights were cancelled"). Never a label like "Why in the news", never the channel name, no clickbait. The first spoken sentence of the first segment of every Short must work as a hook on its own. The first Short starts with "open". Return them as "shorts": [{"title": "...", "segments": ["open", "what"]}].',
    'Each segment has a short "strap" (lower-third line, at most 45 characters).',
    'Each segment also has "broll": 2 or 3 English search terms (2 to 4 words each) for licensed stock video clips that fit what is being said, things a camera can film, for example "hacker typing keyboard", "parliament building exterior", "farmers wheat field India". Never real people\'s names, logos, brands or news events by name; the clips are generic footage.',
    'Return JSON: {"shorts": [...], "topic": "story label, at most 28 characters", "title": "video title, at most 80 characters, factual", "summary": "2 or 3 sentences for the video description", "hashtags": ["3 to 5 words without #"], "ticker": ["4 short facts from the story, at most 60 characters each"], "segments": [{"id": "open", "role": "anchor", "strap": "...", "text": "...", "broll": ["...", "..."]}, {"id": "what", "role": "vo", "strap": "...", "text": "...", "broll": ["...", "..."], "visual": {"kind": "headline", "kicker": "...", "title": "..."}}, ...]}.',
    'Visual shapes: headline {kind, kicker, title}; compare {kind, title, unit, items: [{label, value (number), highlight (true on the main item)}] with 2 to 5 items}; number {kind, value (short text like "₹2.5 लाख करोड़"), label}; points {kind, title, points: [2 to 4 lines of at most 60 characters]}; proscons {kind, title, prosLabel, consLabel, pros: [2 or 3], cons: [2 or 3]}.',
  ].join('\n')
  const user = `Category: ${a.categoryName ?? 'News'}\nHeadline: ${a.title}\n\nStory:\n${a.text.slice(0, 9000)}`
  return { system, user }
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const strs = (v: unknown, maxItems: number, maxLen: number) => (Array.isArray(v) ? v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems) : [])

function parseVisual(v: unknown): NewsroomVisual | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  switch (o.kind) {
    case 'headline':
      return str(o.title, 90) ? { kind: 'headline', title: str(o.title, 90), kicker: str(o.kicker, 30) || undefined } : undefined
    case 'number':
      return str(o.value, 24) && str(o.label, 70) ? { kind: 'number', value: str(o.value, 24), label: str(o.label, 70) } : undefined
    case 'points': {
      const points = strs(o.points, 4, 70)
      return points.length >= 2 ? { kind: 'points', title: str(o.title, 60), points } : undefined
    }
    case 'proscons': {
      const pros = strs(o.pros, 3, 70)
      const cons = strs(o.cons, 3, 70)
      if (pros.length < 2 || cons.length < 2) return undefined
      return { kind: 'proscons', title: str(o.title, 60), pros, cons, prosLabel: str(o.prosLabel, 20) || 'Merits', consLabel: str(o.consLabel, 20) || 'Demerits' }
    }
    case 'compare': {
      const items = Array.isArray(o.items)
        ? o.items
            .map((i) => (i && typeof i === 'object' ? (i as Record<string, unknown>) : {}))
            .map((i) => ({ label: str(i.label, 28), value: Number(i.value), highlight: i.highlight === true || undefined }))
            .filter((i) => i.label && Number.isFinite(i.value) && i.value > 0)
            .slice(0, 5)
        : []
      return items.length >= 2 ? { kind: 'compare', title: str(o.title, 60), unit: str(o.unit, 16), items } : undefined
    }
    default:
      return undefined
  }
}

/** Stock-footage search terms: plain English words only (Pexels searches in English), at most 3. */
export function brollTerms(v: unknown): string[] | undefined {
  const terms = strs(v, 6, 50)
    .map((t) => t.replace(/[^A-Za-z0-9 '-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase())
    .filter((t) => t.length >= 3 && t.split(' ').length <= 5)
    .slice(0, 3)
  return terms.length ? terms : undefined
}

/** The script the model wrote, shaped for the renderer; null when it is not usable at all. */
export function parseScript(raw: unknown, lang: NewsroomLang): NewsroomScript | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.segments)) return null
  const segments: NewsroomSegment[] = o.segments
    .map((s) => (s && typeof s === 'object' ? (s as Record<string, unknown>) : {}))
    .map((s, i) => {
      const role: 'anchor' | 'vo' = s.role === 'anchor' ? 'anchor' : 'vo'
      const text = str(s.text, 900)
      return {
        id: (str(s.id, 20).replace(/[^a-z0-9-]/gi, '') || `s${i + 1}`).toLowerCase(),
        role,
        text,
        duration: Math.round((speechSeconds(text, lang) + 0.4) * 10) / 10,
        strap: str(s.strap, 50) || undefined,
        visual: role === 'vo' ? parseVisual(s.visual) : undefined,
        broll: brollTerms(s.broll),
      }
    })
    .filter((s) => s.text)
  // Ids name the voice and anchor files, so they must be unique.
  const seen = new Set<string>()
  for (const s of segments) {
    while (seen.has(s.id)) s.id = `${s.id}x`
    seen.add(s.id)
  }
  const shorts: NewsroomShort[] = Array.isArray(o.shorts)
    ? o.shorts
        .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {}))
        .map((x) => ({ title: str(x.title, 70), segments: strs(x.segments, 4, 24).map((id) => id.toLowerCase()) }))
        .filter((x) => x.title && x.segments.length > 0)
    : []
  return {
    shorts,
    spec: {
      lang,
      topic: str(o.topic, 32),
      segments,
      ticker: strs(o.ticker, 5, 70),
      aiBadge: lang === 'hi' ? 'AI एंकर' : 'AI anchor',
      handle: NEWSROOM_HANDLE,
      anchorFocusX: NEWSROOM_ANCHOR_FOCUS_X,
    },
    title: str(o.title, 90),
    summary: str(o.summary, 400),
    hashtags: strs(o.hashtags, 5, 30).map((h) => h.replace(/[#\s]/g, '')).filter(Boolean),
  }
}

const DEVANAGARI = /[\u0900-\u097F]/g
const LINK_OR_TAG = /https?:\/\/|www\.|#\w|@\w/i

/** Figures on screen must come from the story: every number in a visual has to appear in the story text. */
function numbersOf(s: string): string[] {
  return s.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? []
}

/** Single digits (steps, "2 sides", "1 crore" written as words in the story) are not checked; real figures are. */
const isFigure = (n: string) => Number(n) >= 10 || n.includes('.')

function visualNumbers(v: NewsroomVisual | undefined): string[] {
  if (!v) return []
  if (v.kind === 'compare') return v.items.map((i) => String(i.value))
  if (v.kind === 'number') return numbersOf(v.value)
  if (v.kind === 'points') return v.points.flatMap(numbersOf)
  if (v.kind === 'headline') return numbersOf(v.title)
  return []
}

/** What is wrong with the script (empty when it can be used). */
export function checkScript(s: NewsroomScript, story: { text: string; content: string }): string[] {
  const issues: string[] = []
  const segs = s.spec.segments
  if (!s.spec.topic) issues.push('topic is missing')
  if (!s.title) issues.push('title is missing')
  if (s.spec.ticker.length < 3) issues.push('ticker needs 3 to 5 facts')
  if (segs.length < LIMITS.segments.min || segs.length > LIMITS.segments.max) issues.push(`${segs.length} segments; use ${LIMITS.segments.min} to ${LIMITS.segments.max}`)
  if (segs[0]?.role !== 'anchor') issues.push('the first segment must be the anchor ("open")')
  if (segs[segs.length - 1]?.role !== 'anchor') issues.push('the last segment must be the anchor ("close")')
  if (segs.filter((x) => x.role === 'anchor').length > 2) issues.push('only the open and the close are anchor segments')
  const total = segs.reduce((a, x) => a + x.duration, 0)
  if (total < LIMITS.total.min || total > LIMITS.total.max) issues.push(`the script reads in about ${Math.round(total)} s; it must be ${LIMITS.total.min} to ${LIMITS.total.max} s`)
  for (const x of segs) {
    const lim = x.role === 'anchor' ? LIMITS.anchor : LIMITS.vo
    if (x.duration < lim.min || x.duration > lim.max) issues.push(`segment "${x.id}" reads in about ${Math.round(x.duration)} s; keep it ${lim.min} to ${lim.max} s`)
    if (x.role === 'vo' && !x.visual) issues.push(`segment "${x.id}" needs a valid visual`)
    if (LINK_OR_TAG.test(x.text)) issues.push(`segment "${x.id}" has a link, hashtag or handle`)
  }
  if (s.spec.lang === 'hi') {
    const all = segs.map((x) => x.text).join(' ')
    const deva = (all.match(DEVANAGARI) ?? []).length
    const letters = (all.match(/[A-Za-z\u0900-\u097F]/g) ?? []).length
    if (letters > 0 && deva / letters < 0.85) issues.push('the Hindi script must be written in Devanagari')
  }
  const storyNumbers = new Set(numbersOf(story.text))
  for (const x of segs) {
    for (const n of visualNumbers(x.visual).filter(isFigure)) {
      if (!storyNumbers.has(n) && !storyNumbers.has(String(Number(n)))) issues.push(`the figure ${n} in "${x.id}" is not in the story`)
    }
  }
  if (issues.length === 0 && planShorts(s).length < 2) issues.push('plan 2 to 4 shorts of consecutive segments, 20 to 55 seconds each')
  const publisher = publisherOf(story.content)
  if (publisher) {
    const everything = [s.title, s.summary, s.spec.topic, ...s.spec.ticker, ...segs.map((x) => `${x.text} ${x.strap ?? ''} ${JSON.stringify(x.visual ?? {})}`)].join(' ').toLowerCase()
    if (everything.includes(publisher.toLowerCase())) issues.push(`do not name the source "${publisher}"`)
  }
  return issues
}

/** Seconds a Short runs: its segments (the hook is drawn over them and adds no time). */
export function shortSeconds(short: NewsroomShort, segs: { id: string; duration: number }[]): number {
  return SHORT_HOOK_S + short.segments.reduce((a, id) => a + (segs.find((x) => x.id === id)?.duration ?? 0), 0)
}

function consecutive(ids: string[], order: string[]): boolean {
  const idx = ids.map((id) => order.indexOf(id))
  return idx.every((i, k) => i >= 0 && (k === 0 || i === idx[k - 1] + 1))
}

/**
 * The Shorts to cut: the writer's plan where it holds (consecutive segments, 15 to 58 seconds, no segment used
 * twice), otherwise segments grouped in order into clips of at most 58 seconds. 2 to 4 Shorts.
 */
export function planShorts(s: NewsroomScript, maxS: number = SHORT_MAX_S): NewsroomShort[] {
  const segs = s.spec.segments
  const order = segs.map((x) => x.id)
  const used = new Set<string>()
  const planned: NewsroomShort[] = []
  for (const sh of s.shorts) {
    if (planned.length >= SHORTS_MAX) break
    const len = shortSeconds(sh, segs)
    if (!consecutive(sh.segments, order) || sh.segments.some((id) => used.has(id)) || len < SHORT_MIN_S || len > maxS) continue
    sh.segments.forEach((id) => used.add(id))
    planned.push(sh)
  }
  if (planned.length >= 2) return planned
  // Fallback: group in order. The hook is the segment's strap, or the video title for the first clip.
  const groups: NewsroomShort[] = []
  let cur: string[] = []
  let curLen = SHORT_HOOK_S
  const titleFor = (ids: string[]) => (groups.length === 0 ? s.title : segs.find((x) => x.id === ids[0])?.strap || s.spec.topic).slice(0, 70)
  for (const x of segs) {
    if (cur.length > 0 && curLen + x.duration > maxS) {
      if (curLen >= SHORT_MIN_S) groups.push({ title: titleFor(cur), segments: cur })
      cur = []
      curLen = SHORT_HOOK_S
    }
    if (SHORT_HOOK_S + x.duration > maxS) continue
    cur.push(x.id)
    curLen += x.duration
  }
  if (cur.length > 0 && curLen >= SHORT_MIN_S) groups.push({ title: titleFor(cur), segments: cur })
  return groups.slice(0, SHORTS_MAX)
}

/** The renderer spec for one Short: the chosen segments with their voice and anchor, the hook drawn over the start. */
export function shortSpec<S extends { segments: { id: string }[] }>(spec: S, short: NewsroomShort): S & { hook: { text: string; seconds: number } } {
  return { ...spec, hook: { text: short.title, seconds: SHORT_HOOK_DRAW_S }, segments: spec.segments.filter((x) => short.segments.includes(x.id)) }
}

export function buildRetryNote(issues: string[]): string {
  return `Fix these problems and return the whole JSON again:\n- ${issues.slice(0, 8).join('\n- ')}`
}

/** The story text the script is written from: the article without its sources block. */
export function storyText(content: string): string {
  return htmlToText(content)
    .split('\n')
    .filter((l) => !/^\s*(sources?|स्रोत)\s*[:：]/i.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ── the words for each upload ───────────────────────────────────────────────

export interface ShortWords {
  /** Which segments the clip shows, in order. */
  segments: string[]
  hook: string
  youtube: { title: string; description: string; tags: string[] }
  /** Instagram Reel caption. */
  caption: string
}

export interface UploadWords {
  youtube: { title: string; description: string; tags: string[] }
  /** Facebook video caption. */
  caption: string
  shorts: ShortWords[]
}

const AI_NOTE = {
  hi: 'इस वीडियो में एंकर AI से बनाई गई है (AI-generated presenter)। ख़बर NewsEdition की टीम की रिपोर्ट पर आधारित है।',
  en: 'The presenter in this video is AI-generated. The story is based on NewsEdition reporting.',
}

const READ_MORE = { hi: 'पूरी ख़बर पढ़ें:', en: 'Read the full story:' }

function cut(s: string, max: number): string {
  if (s.length <= max) return s
  return `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`
}

/**
 * The Shorts at the tuned length (yt-tuner, owner 24 Dec 2026): shorter Shorts while the long ones lag on YouTube. When no
 * Short fits the tighter limit, the usual plan (up to 58 seconds) is used, so a story never loses its Shorts.
 */
export function tunedShorts(s: NewsroomScript, maxS: number = SHORT_MAX_S): NewsroomShort[] {
  const tight = maxS < SHORT_MAX_S ? planShorts(s, maxS) : []
  return tight.length ? tight : planShorts(s)
}

export function uploadWords(s: NewsroomScript, articleUrl: string, shortMaxS: number = SHORT_MAX_S): UploadWords {
  const lang = s.spec.lang
  const tags = [...new Set([...s.hashtags, 'NewsEdition', lang === 'hi' ? 'HindiNews' : 'IndiaNews'])].slice(0, 8)
  const hashLine = tags.map((t) => `#${t}`).join(' ')
  const title = cut(`${s.title} | NewsEdition`, 100)
  const description = [s.summary, '', `${READ_MORE[lang]} ${articleUrl}`, '', AI_NOTE[lang], '', hashLine].join('\n')
  const caption = (hook: string) => cut([hook, '', s.summary, '', AI_NOTE[lang], `${READ_MORE[lang]} newsedition.in`, '', hashLine].join('\n'), 2000)
  return {
    youtube: { title, description, tags },
    caption: caption(s.title),
    shorts: tunedShorts(s, shortMaxS).map((sh) => ({
      segments: sh.segments,
      hook: sh.title,
      youtube: { title: cut(`${sh.title} #Shorts`, 100), description: [sh.title, '', description].join('\n'), tags },
      caption: caption(sh.title),
    })),
  }
}
