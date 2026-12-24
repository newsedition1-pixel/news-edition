/**
 * Statement cards for the social handles (owner 22 Dec 2026: "News edition k social media handles me is tarah k poster banke publish
 * hua karein and reels/shorts me upload ho sakte hai to krdo... logo new's edition ka hona chahiye", "sabhi photo original honi
 * chahiye", design approved the same evening).
 *
 * A card carries one leader's words, exactly as a Hindi news report printed them:
 *   - the words inside quotation marks, or the whole clause right after "... ने कहा कि" in the report, character for character;
 *   - never translated, shortened in the middle or reworded (`checkQuote` finds the words in the report text itself);
 *   - the speaker is named in the report next to the words, and the clause does not talk about the speaker in the third person
 *     (उन्होंने, उनकी ...), which would mean it is the reporter's sentence, not the leader's;
 *   - no religious or caste groups, no calls to violence and no abuse (`blockedReason`).
 * The card names no outlet (owner's rule for the site). The photo is a real, reuse-allowed one (or none), found by the workflow.
 * Pure and unit-tested.
 */
import { isStateElectionText, stateGroupOf, type StateGroup } from '../social/xelection'
import { speakerBoost, type Tuning } from '../youtube/tuning'

/** Hindi news feeds the statements are read from (the site's own feeds are English). Checked from a cloud runner on 22 Dec 2026. */
/** `site`: the only domain whose report pages are opened for that feed. */
export const QUOTE_FEEDS: { key: string; url: string; site: string }[] = [
  { key: 'amarujala-up', url: 'https://www.amarujala.com/rss/uttar-pradesh.xml', site: 'amarujala.com' },
  { key: 'amarujala', url: 'https://www.amarujala.com/rss/breaking-news.xml', site: 'amarujala.com' },
  { key: 'livehindustan-up', url: 'https://api.livehindustan.com/feeds/rss/uttar-pradesh/rssfeed.xml', site: 'livehindustan.com' },
  { key: 'bbchindi', url: 'https://feeds.bbci.co.uk/hindi/rss.xml', site: 'bbc.com' },
  { key: 'bhaskar', url: 'https://www.bhaskar.com/rss-v1--category-1061.xml', site: 'bhaskar.com' },
  { key: 'abplive', url: 'https://www.abplive.com/home/feed', site: 'abplive.com' },
  { key: 'aajtak', url: 'https://www.aajtak.in/rssfeeds/?id=home', site: 'aajtak.in' },
  { key: 'tv9', url: 'https://www.tv9hindi.com/feed', site: 'tv9hindi.com' },
]

/**
 * At most 20 cards in any 24 hours, Reels and posters together (owner 23 Dec 2026: "total 24 hours me maximum 20 hi rakhna (reels and
 * post milakar)"), at least 45 minutes apart so they spread over the day. QUOTE_CARDS_DAILY_CAP (0-50) and QUOTE_CARDS_MIN_GAP_MIN
 * (0-180) can change them. Instagram's own API limit is still checked before each Instagram post (run.ts).
 */
export const QUOTE_DAILY_CAP_DEFAULT = 20
export const quoteDailyCap = (raw: string | undefined) => {
  const n = Number(raw)
  return raw !== undefined && raw !== '' && Number.isInteger(n) && n >= 0 && n <= 50 ? n : QUOTE_DAILY_CAP_DEFAULT
}
/** 40 minutes: with a run every 15 minutes, cards go out about every 45 minutes (16 daytime hours hold 20 cards). */
export const QUOTE_MIN_GAP_MIN_DEFAULT = 40
export const quoteMinGapMs = (raw: string | undefined) => {
  const n = Number(raw)
  return (raw !== undefined && raw !== '' && Number.isInteger(n) && n >= 0 && n <= 180 ? n : QUOTE_MIN_GAP_MIN_DEFAULT) * 60_000
}

/**
 * One statement, one format (owner 23 Dec 2026: "Reels and post ek hi content jaa rha hai ... 70% reels and 30% post hi rakho ..
 * dhyaan rhe ki content duplicate nahi ho"): a card goes out as a Reel or as a poster, never both. A poster is chosen when the posters
 * of the last 24 hours fall short of 30% of the cards counting this one: Reel, Reel, Reel, poster, Reel, Reel, poster, ...
 */
export type CardFormat = 'reel' | 'poster'
export function nextFormat(log: QuoteLogEntry[], now: number): CardFormat {
  const recent = log.filter((e) => now - Date.parse(e.at) < 24 * 60 * 60 * 1000)
  const posters = recent.filter((e) => e.format === 'poster').length
  return posters < Math.floor((recent.length + 1) * 0.3) ? 'poster' : 'reel'
}

/** Reports older than this are not used: a card is for the latest statements. */
export const QUOTE_MAX_AGE_MS = 3 * 60 * 60 * 1000
/** The same leader is not carded twice within this time, so one press conference does not flood the feed. */
export const SAME_SPEAKER_GAP_MS = 60 * 60 * 1000

export interface FeedEntry {
  title: string
  link: string
  summary: string
  publishedAt: string | null
  feed: string
}

/** Headline words of a report about what someone said, in Hindi; a quotation in the headline counts too. */
const STATEMENT_HI_RE = /कहा|कहते|कहना|बोले|बोलीं|बोला|बयान|निशाना|हमला|पलटवार|तंज|आरोप|दावा|सवाल|चुनौती|घोषणा|वादा|ऐलान|जवाब|["“”'‘’:]/
/** A political or public figure or institution is in the headline. */
const PUBLIC_HI_RE = /भाजपा|बीजेपी|सपा|समाजवादी|कांग्रेस|बसपा|आप |आम आदमी|रालोद|अपना दल|सुभासपा|निषाद पार्टी|शिवसेना|एनसीपी|टीएमसी|डीएमके|जदयू|राजद|मुख्यमंत्री|सीएम|प्रधानमंत्री|पीएम|मंत्री|सांसद|विधायक|अध्यक्ष|प्रवक्ता|नेता|राज्यपाल|डिप्टी सीएम|उपमुख्यमंत्री|योगी|अखिलेश|मायावती|राहुल|प्रियंका|मोदी|शाह|केजरीवाल|ओवैसी|नीतीश|तेजस्वी|ममता|धामी|भगवंत मान|चुनाव/
/** Stories that are not about a statement even with those words (deaths, crime, weather, horoscopes, markets). */
const NOT_STATEMENT_RE = /राशिफल|मौसम|सोना|चांदी|सेंसेक्स|निफ्टी|हादसा|दुर्घटना|मौत|हत्या|दुष्कर्म|रेप|आत्महत्या|लाइव अपडेट|live/i

/** Points of a feed entry as a card candidate, or null when it is not one. Fresher, election and UP stories first. */
export function candidateScore(e: FeedEntry, now: number): number | null {
  const at = e.publishedAt ? Date.parse(e.publishedAt) : NaN
  if (!Number.isFinite(at) || now - at > QUOTE_MAX_AGE_MS || at - now > 10 * 60 * 1000) return null
  const text = `${e.title} ${e.summary}`
  if (!STATEMENT_HI_RE.test(e.title) || !PUBLIC_HI_RE.test(text) || NOT_STATEMENT_RE.test(e.title)) return null
  if (blockedReason(text)) return null
  const ageH = Math.max(0, (now - at) / 3_600_000)
  let score = 50 - ageH * 6
  if (isStateElectionText(text)) {
    const group: StateGroup = stateGroupOf(text)
    score += group === 'up' ? 30 : group === 'uk-pb' ? 15 : 8
  }
  if (/["“”'‘’]/.test(e.title)) score += 5
  return score
}

/** Candidates in order, without reports or headlines already carded. */
export function pickCandidates(entries: FeedEntry[], log: QuoteLogEntry[], now: number, max = 8, rejected: string[] = [], tuning: Pick<Tuning, 'speakers'> | null = null): FeedEntry[] {
  // Reports already carded, and reports already read without a usable statement (each is read once, so a run every 15 minutes
  // does not pay the model again for the same page).
  const usedLinks = new Set([...log.map((l) => l.link), ...rejected])
  const seenTitles = new Set<string>()
  return entries
    .map((e) => {
      const base = candidateScore(e, now)
      return { e, s: base === null ? null : base + speakerBoost(`${e.title} ${e.summary}`, tuning) }
    })
    .filter((x): x is { e: FeedEntry; s: number } => x.s !== null && !usedLinks.has(x.e.link))
    .sort((a, b) => b.s - a.s)
    .filter((x) => {
      const t = normalizeText(x.e.title).slice(0, 40)
      if (seenTitles.has(t)) return false
      seenTitles.add(t)
      return true
    })
    .slice(0, max)
    .map((x) => x.e)
}

/** Same text for matching: one kind of quotation mark, one space, no invisible characters. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[“”„‟"]/g, '"')
    .replace(/[‘’‚‛']/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Groups and calls that a card never carries (the site's own rule for social posts on religion and caste, PR 80). */
const BLOCKED: { why: string; re: RegExp }[] = [
  { why: 'names a religious group', re: /हिंदू|हिन्दू|मुस्लिम|मुसलमान|इस्लाम|सिख|ईसाई|मस्जिद|मंदिर-मस्जिद|मजार|जिहाद|काफिर|\b(hindu|muslim|islam|sikh|christian|mosque|jihad)\b/i },
  { why: 'names a caste', re: /जाति|जातिवाद|दलित|सवर्ण|ब्राह्मण|क्षत्रिय|\bcaste\b/i },
  { why: 'calls for violence or abuse', re: /मार डाल|मार देंगे|काट देंगे|काट डाल|जिंदा जला|गोली मार|ठोक दो|ठोक देंगे|सिर काट|देशद्रोही|गद्दार|कुत्ते|सूअर|हरामी|नामर्द|छक्का/ },
  { why: 'is about sexual violence or suicide', re: /दुष्कर्म|बलात्कार|रेप|आत्महत्या|खुदकुशी/ },
]

export function blockedReason(text: string): string | null {
  for (const b of BLOCKED) if (b.re.test(text)) return b.why
  return null
}

/** Posts and roles of public figures whose words make a card (an ordinary person quoted in a report does not). */
const PUBLIC_ROLE_HI_RE = /अध्यक्ष|मंत्री|मुख्यमंत्री|प्रधानमंत्री|राष्ट्रपति|उपराष्ट्रपति|सांसद|विधायक|नेता|प्रवक्ता|राज्यपाल|महासचिव|प्रमुख|सचिव|मेयर|महापौर|प्रभारी|संयोजक|सुप्रीमो|सदस्य|पार्टी|भाजपा|सपा|कांग्रेस|बसपा|न्यायाधीश|जज|चीफ जस्टिस|आयुक्त|गवर्नर|डायरेक्टर|निर्देशक|अभिनेता|अभिनेत्री|खिलाड़ी|कप्तान|कोच|क्रिकेटर|सीईओ|चेयरमैन|अधिकारी|डीजीपी|कमिश्नर|राजदूत|सेना/

/** Words of a clause that show the reporter is speaking about the leader, not the leader speaking. */
const THIRD_PERSON_RE = /उन्होंने|उनकी|उनके|उनका|उन्हें|उनको|इन्होंने|\bवे\b|\bवह\b|पार्टी प्रमुख ने/
const SAID_BEFORE_RE = /(?:कहा|बोले|बोलीं|कहना है|कहते हैं|कहती हैं|बताया|दावा किया|आरोप लगाया)\s*,?\s*कि\s*,?\s*$/
const QUOTE_MARKS = `"'`

export interface QuoteCheckInput {
  quote: string
  /** Speaker's name in Hindi, as the report names them. */
  speaker: string
  /** Their post, as the card will show it. */
  role: string
  /** The whole report text. */
  text: string
}

/** Problems with a statement, empty when it may go on a card. */
export function checkQuote(c: QuoteCheckInput): string[] {
  const issues: string[] = []
  const quote = normalizeText(c.quote).replace(/^["']|["']$/g, '').trim()
  const bare = quote.replace(/[।.!?]+$/, '').trim()
  const text = normalizeText(c.text)
  const chars = [...bare].length
  if (chars < 12) issues.push('the statement is too short')
  if (chars > 170) issues.push('the statement is too long for a card (over 170 characters)')
  if (!/[\u0900-\u097F]/.test(bare)) issues.push('the statement is not in Hindi')
  const at = text.indexOf(bare)
  if (at < 0) {
    issues.push('the statement is not word for word in the report')
    return issues
  }
  const before = text.slice(Math.max(0, at - 260), at)
  const after = text.slice(at + bare.length, at + bare.length + 3)
  const quoted = QUOTE_MARKS.includes(before.slice(-1)) || QUOTE_MARKS.includes(before.trimEnd().slice(-1)) || /^[।.!?]?\s*["']/.test(after)
  const saidClause = SAID_BEFORE_RE.test(before)
  if (!quoted && !saidClause) issues.push('the report does not give these words as the speaker\'s (not in quotation marks, not after "कहा कि")')
  if (saidClause && !quoted && THIRD_PERSON_RE.test(bare)) issues.push('the clause speaks about the speaker in the third person, so it is the reporter\'s sentence')
  // The speaker is named in the report near the words (any part of the name of three letters or more).
  const nameParts = normalizeText(c.speaker).split(' ').filter((p) => [...p].length >= 3)
  if (!nameParts.length) issues.push('no speaker name')
  else if (!nameParts.some((p) => text.includes(p))) issues.push('the speaker is not named in the report')
  else {
    const near = text.slice(Math.max(0, at - 700), at + bare.length + 300)
    if (!nameParts.some((p) => near.includes(p)) && !/उन्होंने|उनका कहना/.test(before)) issues.push('the speaker is not named near the statement')
  }
  if (/,|\sऔर\s|\sव\s|&/.test(c.speaker.trim())) issues.push('more than one speaker')
  if (!PUBLIC_ROLE_HI_RE.test(c.role)) issues.push('the speaker is not a public figure (no public post or role)')
  if (!c.role.trim()) issues.push('no post or party for the speaker')
  else if ([...c.role.trim()].length > 45) issues.push('the post under the name is too long for the card')
  const blocked = blockedReason(`${bare} ${c.speaker} ${c.role}`)
  if (blocked) issues.push(`the statement ${blocked}`)
  return issues
}

/** The statement as the card prints it: the report's words, with a closing danda if the sentence ended there. */
export function cardQuote(quote: string): string {
  const q = normalizeText(quote).replace(/^["']|["']$/g, '').trim()
  return q
}

// ── Log ──────────────────────────────────────────────────────────────────────

export interface QuoteLogEntry {
  id: string
  link: string
  speaker: string
  quote: string
  at: string
  /** Reel or poster; cards from before 23 Dec 2026 went out as both and have none. */
  format?: CardFormat
  results?: Record<string, { ok: boolean; ref?: string; error?: string; skipped?: string; pending?: string }>
}

export const QUOTE_LOG_MAX = 300

export function parseQuoteLog(raw: string | null): QuoteLogEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? (v.filter((e) => e && typeof e === 'object' && typeof (e as QuoteLogEntry).id === 'string') as QuoteLogEntry[]) : []
  } catch {
    return []
  }
}

export function addQuoteEntry(log: QuoteLogEntry[], entry: QuoteLogEntry): QuoteLogEntry[] {
  return [entry, ...log.filter((e) => e.id !== entry.id)].slice(0, QUOTE_LOG_MAX)
}

/** IST calendar day of a time, "YYYY-MM-DD". */
export const istDay = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10)

/** Why no new card may be made now, or null. */
/**
 * No cards at night (owner 23 Dec 2026: "Raat me card rok do"): none from 11 PM to 7 AM IST, so the day's 20 go to daytime readers.
 * QUOTE_CARDS_QUIET="23-7" (IST hours, from-to) changes it; "off" removes it.
 */
export const QUOTE_QUIET_DEFAULT = { from: 23, to: 7 }
export function quoteQuiet(raw: string | undefined): { from: number; to: number } | null {
  if (raw === 'off') return null
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(raw ?? '')
  if (!m) return QUOTE_QUIET_DEFAULT
  const from = Number(m[1])
  const to = Number(m[2])
  return from >= 0 && from < 24 && to >= 0 && to < 24 && from !== to ? { from, to } : QUOTE_QUIET_DEFAULT
}
export function quietReason(now: number, quiet: { from: number; to: number } | null): string | null {
  if (!quiet) return null
  const ist = new Date(now + 330 * 60_000)
  const h = ist.getUTCHours() + ist.getUTCMinutes() / 60
  const inside = quiet.from < quiet.to ? h >= quiet.from && h < quiet.to : h >= quiet.from || h < quiet.to
  return inside ? `night hours (${quiet.from}:00 to ${quiet.to}:00 IST): no cards` : null
}

export function budgetReason(log: QuoteLogEntry[], now: number, cap: number, minGapMs = 0): string | null {
  if (cap <= 0) return 'statement cards are switched off (cap 0)'
  const last24 = log.filter((e) => now - Date.parse(e.at) < 24 * 60 * 60 * 1000)
  if (last24.length >= cap) return `${cap} cards in the last 24 hours already`
  const newest = Math.max(0, ...log.map((e) => Date.parse(e.at)).filter(Number.isFinite))
  if (minGapMs > 0 && now - newest < minGapMs) return `the last card went out ${Math.round((now - newest) / 60000)} minutes ago (gap ${Math.round(minGapMs / 60000)})`
  return null
}

/** Has this speaker or these words been carded recently? */
export function alreadyCarded(log: QuoteLogEntry[], speaker: string, quote: string, now: number): boolean {
  const q = normalizeText(quote)
  const s = normalizeText(speaker)
  return log.some((e) => normalizeText(e.quote) === q || (normalizeText(e.speaker) === s && now - Date.parse(e.at) < SAME_SPEAKER_GAP_MS))
}

/** A short id for the card's files: date and a hash of the words. */
export function cardId(quote: string, now: number): string {
  let h = 2166136261
  for (const ch of normalizeText(quote)) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0
  return `${istDay(now)}-${h.toString(36)}`
}

const HI_MONTHS = ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']
/** "22 दिसंबर 2026" in IST. */
export function hindiDate(ms: number): string {
  const d = new Date(ms + 330 * 60_000)
  return `${d.getUTCDate()} ${HI_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

// ── Caption ─────────────────────────────────────────────────────────────────

/** A hashtag from an English name ("Akhilesh Yadav" -> "#AkhileshYadav"), or null. */
export function nameTag(nameEn: string | undefined): string | null {
  const t = (nameEn ?? '').replace(/[^A-Za-z ]/g, '').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('')
  return t.length >= 3 && t.length <= 30 ? `#${t}` : null
}

const STATE_TAGS: Record<StateGroup, string> = { up: '#UPElection2027', 'uk-pb': '#Election2027', 'mn-goa': '#Election2027' }

/**
 * The post's words: the statement, who said it, the site, a few tags and the photo credit the licence asks for (on the caption,
 * not on the picture). No outlet is named.
 */
export function buildCaption(card: { quote: string; name: string; nameEn?: string; role: string; context?: string; photoCredit?: string | null }): string {
  const election = isStateElectionText(`${card.quote} ${card.role} ${card.context ?? ''}`)
  const tags = ['#NewsEdition', nameTag(card.nameEn), election ? STATE_TAGS[stateGroupOf(`${card.quote} ${card.context ?? ''}`)] : null, '#HindiNews', '#Politics']
    .filter((t): t is string => !!t)
  return [
    `“${card.quote}”`,
    `— ${card.name}, ${card.role}`,
    '',
    'ताज़ा खबरें: newsedition.in',
    '',
    tags.join(' '),
    ...(card.photoCredit ? ['', card.photoCredit] : []),
  ].join('\n').slice(0, 2000)
}

// ── X (Twitter) text ────────────────────────────────────────────────────────

/** X's weighted length: most scripts (Latin, Devanagari) count 1 per character, the rest 2; a post may weigh 280. */
export const X_TEXT_MAX = 280
export function xWeight(text: string): number {
  let n = 0
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    n += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2
  }
  return n
}

/** Anything X would turn into a link (a post with a link costs about 13 times more on the X API). */
const X_LINKISH_RE = /https?:\/\/\S+|www\.\S+|\b[\w-]+\.(?:in|com|org|net|co|io|gov|edu|info|news|me|ly|app|site|online|live|tv)\b\S*/gi

/**
 * The same card's caption, made fit for X: no site address (X makes it a link, and a post with a link costs $0.20 instead of
 * $0.015), no photo credit line (owner 23 Dec 2026, on a card that went out with a Wikimedia author's name: "aise photo credit
 * mention mat kro and aage bhi jo bhi post honge usme aise nhi hona chahiye"; the same rule the site's covers follow since 28 Nov),
 * hashtags dropped from the end until it fits 280, and the quote line dropped last (the words are on the card itself). The quote is
 * never cut short.
 */
/** A photo or image credit line ("फ़ोटो: ...", "फोटो: ...", "Photo: ...", "Image: ...", "Credit: ...", "Courtesy ..."). Never posted on X. */
const CREDIT_LINE_RE = /^\s*(?:(?:फ़ोटो|फोटो|फ़ोटो|तस्वीर|चित्र|photo|image|picture|pic|credit|courtesy|cover image|photo credit|image credit)\s*(?:credit)?\s*[:：-]|courtesy\b)/i
export function isCreditLine(line: string): boolean {
  return CREDIT_LINE_RE.test(line)
}

export function xCaption(caption: string): string {
  const lines = caption.split('\n').filter((l) => !/newsedition\.in/i.test(l)).map((l) => l.replace(X_LINKISH_RE, '').replace(/\s{2,}/g, ' ').trimEnd())
  const tagAt = lines.findIndex((l) => /^#\S/.test(l.trim()))
  let tags = tagAt >= 0 ? lines[tagAt].trim().split(/\s+/) : []
  const main = lines.filter((l, i) => i !== tagAt && !isCreditLine(l))
  const build = (m: string[], t: string[]) => [m.join('\n').trim(), t.join(' ')].filter(Boolean).join('\n\n')
  let text = build(main, tags)
  while (xWeight(text) > X_TEXT_MAX && tags.length > 1) text = build(main, (tags = tags.slice(0, -1)))
  if (xWeight(text) > X_TEXT_MAX) text = build(main.filter((l) => !l.trim().startsWith('“')), tags)
  if (xWeight(text) > X_TEXT_MAX) text = build(main.filter((l) => !l.trim().startsWith('“')), [])
  return xWeight(text) > X_TEXT_MAX ? Array.from(text).slice(0, X_TEXT_MAX - 1).join('') : text
}

// ── Extraction prompt ───────────────────────────────────────────────────────

export function buildExtractPrompt(report: { title: string; text: string }): { system: string; user: string } {
  return {
    system: [
      'You read one Hindi news report and pick the single most newsworthy statement made by a named Indian public figure (a political leader, minister, official, or party spokesperson).',
      'Prefer a pointed line that readers would share: an attack on a rival, a claim, a promise or a challenge. Skip routine instructions to party workers and procedural lines.',
      'Copy the statement EXACTLY as the report prints it, character for character: either the words inside quotation marks, or the whole clause that follows "ने कहा कि" / "बोले कि" in the report.',
      'Never translate, reword, shorten in the middle, join two sentences, or fix grammar. You may only stop at the end of a sentence.',
      'Skip a clause that speaks about the leader in the third person (उन्होंने, उनकी, उनके, वे ...): that is the reporter\'s sentence, not the leader\'s.',
      'Skip statements that name a religious group or a caste, call for violence, abuse someone, or are about sexual violence or suicide.',
      'The statement must be 12 to 170 characters.',
      'Answer JSON: {"found": true|false, "quote": "...", "speaker_hi": "name in Hindi as in the report", "speaker_en": "the same name in English, e.g. Akhilesh Yadav", "role_hi": "their post or party in at most 5 Hindi words, as the report gives it, clear without the report (name the state or party, never just प्रदेश), e.g. सपा अध्यक्ष, केंद्रीय मंत्री, यूपी भाजपा चुनाव प्रभारी", "context": "one short English line on what the statement is about"}.',
      'If the report has no such statement, answer {"found": false}.',
    ].join('\n'),
    user: `Headline: ${report.title}\n\nReport:\n${report.text.slice(0, 9000)}`,
  }
}

export interface Extracted {
  quote: string
  speakerHi: string
  speakerEn: string
  roleHi: string
  context: string
}

/**
 * The person's own name without a post or honorific in front ("प्रधानमंत्री नरेंद्र मोदी" → "नरेंद्र मोदी", "PM Narendra Modi" →
 * "Narendra Modi"): the post is printed on the card's role line, and the photo search needs the bare name.
 */
const NAME_TITLE_HI_RE = /^(?:(?:पूर्व|केंद्रीय|प्रदेश|राज्य|उप|डिप्टी)\s*)*(?:प्रधानमंत्री|मुख्यमंत्री|उपमुख्यमंत्री|मंत्री|राष्ट्रपति|राज्यपाल|सांसद|विधायक|सीएम|पीएम|श्री|श्रीमती|सुश्री|डॉ\.?|डॉक्टर|माननीय|जनाब|स्वामी)\s+/
const NAME_TITLE_EN_RE = /^(?:(?:former|union|deputy|state)\s+)*(?:prime minister|chief minister|deputy chief minister|minister|president|governor|mp|mla|cm|pm|shri|sri|smt\.?|mr\.?|mrs\.?|ms\.?|dr\.?|hon\.?|honourable)\s+/i
export function cleanSpeakerName(name: string): string {
  let out = name.trim()
  for (let i = 0; i < 3; i++) {
    const next = out.replace(NAME_TITLE_HI_RE, '').replace(NAME_TITLE_EN_RE, '').trim()
    if (next === out) break
    out = next
  }
  return out || name.trim()
}

/**
 * A card carries one person's words and photo: a party, a government, a ministry or a social account is not a speaker
 * ("आप पंजाब" / "AAP Punjab" on 24 Dec 2026 made a card with no face).
 */
const ORG_SPEAKER_HI_RE = /^(?:आप|भाजपा|बीजेपी|कांग्रेस|सपा|बसपा|रालोद|टीएमसी|डीएमके|जदयू|राजद|एनसीपी|शिवसेना|माकपा|भाकपा|आम आदमी पार्टी|समाजवादी पार्टी)(?:\s|$)|पार्टी|सरकार|मंत्रालय|विभाग|कार्यालय|आयोग|पुलिस|प्रशासन|संगठन|मोर्चा|प्रकोष्ठ|इकाई/
const ORG_SPEAKER_EN_RE = /^(?:aap|bjp|inc|congress|sp|bsp|rld|tmc|dmk|jdu|rjd|ncp|cpi|cpm)\b|\b(?:party|government|govt|ministry|department|office|commission|police|administration|unit|cell|morcha)\b/i
export function orgSpeakerIssue(nameHi: string, nameEn: string): string | null {
  return ORG_SPEAKER_HI_RE.test(nameHi.trim()) || ORG_SPEAKER_EN_RE.test(nameEn.trim()) ? `the speaker is an organisation, not a person (${nameHi})` : null
}

export function parseExtracted(raw: unknown): Extracted | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (o.found !== true) return null
  const s = (k: string, max: number) => (typeof o[k] === 'string' ? (o[k] as string).trim().slice(0, max) : '')
  const out = { quote: s('quote', 400), speakerHi: cleanSpeakerName(s('speaker_hi', 60)), speakerEn: cleanSpeakerName(s('speaker_en', 60)), roleHi: s('role_hi', 60), context: s('context', 200) }
  return out.quote && out.speakerHi ? out : null
}

/** The role must name a post the report itself uses for the speaker (it is printed under their name). */
const POSTS = ['अध्यक्ष', 'मंत्री', 'मुख्यमंत्री', 'प्रधानमंत्री', 'सांसद', 'विधायक', 'नेता', 'प्रवक्ता', 'राज्यपाल', 'उपमुख्यमंत्री', 'महासचिव', 'प्रमुख', 'सचिव', 'मेयर', 'महापौर', 'प्रभारी', 'संयोजक', 'सुप्रीमो']
export function roleIssue(role: string, text: string): string | null {
  const posts = POSTS.filter((p) => role.includes(p))
  if (!posts.length) return null
  return posts.some((p) => normalizeText(text).includes(p)) ? null : 'the post under the name is not in the report'
}

/**
 * Instagram lets one account publish at most 50 posts through the API in 24 hours (its content_publishing_limit), and the site's own
 * story posts and the newsroom Reels use the same allowance. A card's Instagram posts stop while the account has used this many,
 * so the last few stay free for breaking stories (QUOTE_CARDS_IG_MAX, 10-50).
 */
export const IG_API_DAILY_LIMIT = 50
export const quoteIgMax = (raw: string | undefined) => {
  const n = Number(raw)
  return raw !== undefined && raw !== '' && Number.isInteger(n) && n >= 10 && n <= IG_API_DAILY_LIMIT ? n : 44
}

/** Reports read without a usable statement: { link, at }, kept for a day. */
export interface RejectedEntry { link: string; at: string }
export function parseRejected(raw: string | null, now: number): RejectedEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    return (v as RejectedEntry[]).filter((e) => e && typeof e.link === 'string' && now - Date.parse(e.at) < 24 * 60 * 60 * 1000).slice(0, 600)
  } catch {
    return []
  }
}
