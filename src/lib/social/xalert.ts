/**
 * The breaking-news alert for X (owner decision 28 Nov 2026: "X / ya trusted news organisation pr jo sabse phle
 * break ho news tab hi turant x pr post ho", answer to "pehle alert, baad me link").
 *
 * The full article takes minutes (read, write, fact check, audit). When a story breaks, X first gets ONE short line
 * ("BREAKING: ..."), written from the headlines and summaries that 2+ independent trusted publishers have already
 * published, and checked mechanically; the article follows and its link goes under the alert as a reply
 * (`lib/social/share.ts`). Nothing in the alert can come from the model's memory:
 *   - a name must be in the reports, a number must be given by at least two of them, a strong claim word
 *     ("terror", "murder", "massacre" ...) must be used by at least two of them; when the story has only one source (allowed since
 *     18 Dec 2026, owner: "Dusre sources se wait mat kiya kro post kr diya kro", `X_ALERT_MIN_SOURCES`, default 1), by that source;
 *   - no outlet, agency or journalist is named, no run of 8 words is copied from a report;
 *   - no link, emoji, exclamation mark, clickbait or capital-letter shouting, and no hashtag in the LINE itself: the code adds the
 *     hashtags (owner 28 Nov 2026, "hashtag and keywords bhi lagana hai post pr") from keywords the writer names, each of which must be a
 *     word of the reports (`cleanAlertTags`), plus the desk tag and #NewsEdition.
 * When nothing passes after one retry there is no alert (the article path still tweets later).
 * Pure and unit-tested: the model call is injected (see xalertRun.ts for the network and database part).
 */
import { CLICKBAIT_RE, copyStats, figureSet, ungroundedProperNouns } from '../news/quality'
import { correctedPlaces, hindiPlaceSlips, placeSlips } from './places'
import { normalizeTitle } from '../news/cluster'
import { findSameStory } from '../news/dedupe'
import { plain, weightedLength, X_LIMIT, X_URL_WEIGHT } from './compose'
import { cleanLine, retryPrompt, type Message } from './xcopy'
import { istDay } from './policy'
import { careIssues, carePrompt, HELPLINE_LINE, HELPLINE_LINE_HI, type CareKind } from './xcare'
import { hasAttribution, hasAttributionHi, type AlertLang, type StateGroup } from './xelection'

/** Settings-row prefixes: one row per story, so "reserve this story" is one atomic insert (see xalertRun.ts). */
export const ALERT_PREFIX = 'xAlert:'
export const ALERT_DRY_PREFIX = 'xAlertDry:'

/** Alerts in one IST day (X_ALERT_DAILY_CAP, 0-30, default 10; 0 = no alerts). */
export const ALERT_DAILY_CAP_DEFAULT = 10
export const ALERT_DAILY_CAP_MAX = 30
/** Alerts sent in one run, so a burst of stories cannot flood the account. */
export const ALERTS_PER_RUN = 2
/** A story whose newest report is older than this is not "first" any more: no alert. */
export const ALERT_MAX_AGE_HOURS = 2
/** How long alert rows are kept (they matter for 48 hours of dedupe at most, and for linking the article). */
export const ALERT_KEEP_DAYS = 3
/** A story with no safe line is tried again after this long (more reports may have come in), and not before. */
export const ALERT_SKIPPED_RETRY_MS = 15 * 60 * 1000
/** An article published later than this after the alert does not get its link under the alert. */
export const ALERT_LINK_WINDOW_HOURS = 12

/** Independent sources a story needs before it is alerted (owner 18 Dec 2026: no waiting for a second source). */
export const ALERT_MIN_SOURCES_DEFAULT = 1
export const ALERT_MIN_SOURCES_MAX = 3

/** `X_ALERT_MIN_SOURCES`: 1 (default: the first trusted source is enough), 2 or 3. */
export function alertMinSources(raw: string | undefined): number {
  const n = Number((raw ?? '').trim())
  return Number.isInteger(n) && n >= 1 && n <= ALERT_MIN_SOURCES_MAX && (raw ?? '').trim() !== '' ? n : ALERT_MIN_SOURCES_DEFAULT
}

export const LINE_MIN = 50
export const LINE_MAX = 220
export const ALERT_PREFIX_TEXT = 'BREAKING: '
/** The prefix of a Hindi alert (the state-election lane, xelection.ts). */
export const ALERT_PREFIX_TEXT_HI = 'ब्रेकिंग: '

export function alertDailyCap(raw: string | undefined): number {
  const text = (raw ?? '').trim()
  if (text === '') return ALERT_DAILY_CAP_DEFAULT
  const n = Number(text)
  return Number.isInteger(n) && n >= 0 && n <= ALERT_DAILY_CAP_MAX ? n : ALERT_DAILY_CAP_DEFAULT
}

// ── the record kept for every alert ─────────────────────────────────────────

export interface AlertRecord {
  at: string
  /** Where the alert started: `feeds` (2+ publishers) or `post` (an official account's X post confirmed by a second source, see xposts.ts). Never shown on X. */
  source?: 'feeds' | 'post'
  /** The X post it started from, for the log only. */
  postId?: string
  /** The viral score (xviral.ts) the story had when it was alerted, for tuning. */
  score?: number
  /** It went out after the day's ordinary alerts were used up, as very big news (xbig.ts). */
  big?: boolean
  /** The language the alert went out in (missing on older rows: English). One story gets one alert, in one language only. */
  lang?: AlertLang
  /** `election`: the five-state election lane (xelection.ts), counted on its own budget. Missing: an ordinary alert. */
  lane?: 'election'
  /** Election lane: the state group the alert counts against (80% UP, 15% Uttarakhand and Punjab, 5% Manipur and Goa). */
  group?: StateGroup
  /** Preview mode: the line was written and logged, nothing was sent. */
  dry: boolean
  /** writing: reserved, not finished (a crash leaves this and the story is never alerted twice); sent; failed; skipped (no safe line). */
  status: 'writing' | 'sent' | 'failed' | 'skipped'
  /** The publishers' headlines of the story: used to recognise the same story later and to find our article for it. */
  titles: string[]
  text?: string
  tweetId?: string
  error?: string
  reason?: string
  /** Set when the article's link was posted as a reply to this alert. */
  linkedAt?: string
  /** The same alert on the other handles (owner 23 Dec 2026: every breaking flash goes to every handle): post ids, by handle. */
  mirrors?: { telegram?: string; facebook?: string; linkedin?: string }
  /** The posters the alert went out with (owner 24 Dec 2026): Blob URLs, by handle. */
  posters?: { x?: string; facebook?: string }
  /** The Hindi copy posted on Facebook when the alert itself is in English. */
  facebookText?: string
  /** Set when an article's link went under the mirrored alerts (Telegram reply, Facebook and LinkedIn comment). */
  mirrorsLinkedAt?: string
  linkTweetId?: string
}

export function parseAlertRecord(raw: string | null): AlertRecord | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<AlertRecord> | null
    if (!v || typeof v !== 'object' || typeof v.at !== 'string' || !Array.isArray(v.titles)) return null
    const status = v.status === 'sent' || v.status === 'failed' || v.status === 'skipped' ? v.status : 'writing'
    return { ...(v as AlertRecord), status, dry: v.dry === true, titles: v.titles.filter((t): t is string => typeof t === 'string') }
  } catch {
    return null
  }
}

/** The settings key of a story: a short hash of its lead headline (the same feed snapshot gives the same key, so two overlapping runs collide). */
export function alertKeyOf(leadTitle: string, dry: boolean): string {
  let h = 0x811c9dc5
  for (const ch of normalizeTitle(leadTitle)) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `${dry ? ALERT_DRY_PREFIX : ALERT_PREFIX}${h.toString(16).padStart(8, '0')}`
}

/** Has this story (its publisher headlines) already been alerted? Same rule as the same-story guard for articles. */
export function isAlerted(records: AlertRecord[], titles: string[], dry: boolean): boolean {
  return records.some((r) => r.dry === dry && findSameStory({ titles }, r.titles.map((title) => ({ title }))) !== null)
}

/**
 * Alerts that went out (or, in preview, were written) on the Indian calendar day of `now`. `lane`: only the election lane, or only the
 * ordinary alerts (`general`); every alert when it is left out.
 */
export function alertsToday(records: AlertRecord[], now: Date, dry: boolean, lane?: 'election' | 'general'): number {
  const day = istDay(now)
  return records.filter((r) => r.dry === dry && r.status === 'sent' && istDay(new Date(r.at)) === day && inLane(r, lane)).length
}

/** Is the record in the lane (`election`, `general`, or any when left out)? */
export function inLane(r: AlertRecord, lane?: 'election' | 'general'): boolean {
  return !lane || (lane === 'election' ? r.lane === 'election' : r.lane !== 'election')
}

/** The newest sent, not yet linked alert that is about the same story as our article, or null. */
export function matchAlertForArticle<T extends { key: string; rec: AlertRecord }>(
  entries: T[],
  article: { title: string; excerpt: string | null; tags: string[] },
  now: Date,
): T | null {
  const cutoff = now.getTime() - ALERT_LINK_WINDOW_HOURS * 3_600_000
  const ordered = entries
    .filter((e) => !e.rec.dry && e.rec.status === 'sent' && !!e.rec.tweetId && !e.rec.linkTweetId && new Date(e.rec.at).getTime() >= cutoff)
    .sort((a, b) => b.rec.at.localeCompare(a.rec.at))
  for (const e of ordered) {
    const same = findSameStory({ titles: e.rec.titles }, [{ title: article.title, excerpt: article.excerpt, tags: article.tags }])
    if (same) return e
  }
  return null
}

/**
 * The newest mirrored alert (Telegram / Facebook / LinkedIn copy of an X alert) that tells the same story as the article and has no
 * article link under it yet, within the same window as the X reply. Pure; the caller loads the rows.
 */
export function matchMirrorForArticle<T extends { key: string; rec: AlertRecord }>(
  entries: T[],
  article: { title: string; excerpt: string | null; tags: string[] },
  now: Date,
): T | null {
  const cutoff = now.getTime() - ALERT_LINK_WINDOW_HOURS * 3_600_000
  const ordered = entries
    .filter((e) => !e.rec.dry && !!e.rec.mirrors && Object.values(e.rec.mirrors).some(Boolean) && !e.rec.mirrorsLinkedAt && new Date(e.rec.at).getTime() >= cutoff)
    .sort((a, b) => b.rec.at.localeCompare(a.rec.at))
  for (const e of ordered) {
    const same = findSameStory({ titles: e.rec.titles }, [{ title: article.title, excerpt: article.excerpt, tags: article.tags }])
    if (same) return e
  }
  return null
}

/** The breaking alert as it goes to Telegram, Facebook and LinkedIn: the tweet's text, with a plain marker in front. */
export function mirrorAlertText(tweetText: string, lang: AlertLang = 'en'): string {
  return `${lang === 'hi' ? 'ब्रेकिंग' : 'Breaking'}: ${tweetText.trim()}`
}

// ── writing the line ────────────────────────────────────────────────────────

export interface AlertReport {
  title: string
  summary: string
  /** The report's page, read for the day of the event (secondReader.ts); never shown to the writer. */
  link?: string
}

export interface AlertInput {
  /** One report per publisher: the headline and the feed summary, nothing else. */
  reports: AlertReport[]
  /** Sensitive subjects in the story (xcare.ts): extra rules for the line, and a helpline under a suicide alert. */
  care?: CareKind[]
  /**
   * `hi`: the alert goes out in Hindi only (the five-state election lane, xelection.ts). The writer still writes the English line, which
   * gets every check below against the reports, and in the same answer its Hindi translation, which must say the same and no more
   * (`checkHindiLine`). Only the Hindi is posted. No extra model call, so no extra wait.
   */
  lang?: AlertLang
  /**
   * The story is a leader's statement, attack, allegation or row (election lane, xelection.ts `isStatementStory`): the line must say who
   * said it, so the claim reads as that person's words and never as fact.
   */
  statement?: boolean
  /**
   * An English alert whose Facebook copy goes out in Hindi (owner 24 Dec 2026: "Facebook par breaking news Hindi me"). The writer adds
   * the Hindi translation in the same answer and it gets the same checks; if only the Hindi fails, the English alert still goes out.
   */
  withHindi?: boolean
}

/** Does the writer return a Hindi line too? */
export const wantsHindi = (input: AlertInput) => input.lang === 'hi' || !!input.withHindi

const reportText = (r: AlertReport) => `${plain(r.title)}. ${plain(r.summary)}`.trim()

/** What a name in a line may rest on: the reports, and the right spelling of an Indian place they misspell (places.ts). */
const groundOf = (texts: string[]) => {
  const source = texts.join('\n')
  const right = correctedPlaces(source)
  return right ? `${source}\n${right}` : source
}

const slipIssue = (lead: string, slips: { wrong: string; right: string }[]) =>
  slips.length ? [`${lead} ${slips.map((x) => `write "${x.right}", not "${x.wrong}"`).join('; ')}.`] : []

const NUMBER_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
  thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
  thirty: '30', forty: '40', fifty: '50',
}

/** "seven killed" and "7 killed" are the same number; small counts matter most in a casualty alert. */
function withDigits(text: string): string {
  return text.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\b/gi, (w) => NUMBER_WORDS[w.toLowerCase()])
}

/** Words that make an event sound worse or different than a plain account: they must be the reports' own. */
const STRONG_CLAIM_RE = /\b(terror\w*|suicide|murder\w*|massacre\w*|assassinat\w*|sabotage\w*|deliberate\w*|intentional\w*|genocide|war crimes?|coup|invasion|invaded)\b/gi

const OUTLET_EXTRAS = [
  'BBC', 'NDTV', 'CNN', 'PTI', 'ANI', 'IANS', 'AFP', 'Reuters', 'Bloomberg', 'Associated Press', 'Press Trust of India',
  'Asian News International', 'Al Jazeera', 'Hindustan Times', 'Times of India', 'Indian Express', 'The Hindu', 'India Today',
  'News18', 'Scroll', 'Business Standard', 'Times Now', 'Republic', 'Zee News', 'ABP', 'Aaj Tak',
]

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The outlets, agencies or channels named in a line. Short all-capital names ("ANI", "PTI") match in capitals only. */
export function mentionedOutlets(text: string, publisherNames: string[]): string[] {
  const hits: string[] = []
  const seen = new Set<string>()
  for (const raw of [...publisherNames, ...OUTLET_EXTRAS]) {
    const name = raw.replace(/^the\s+/i, '').trim()
    if (name.length < 2 || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const re = new RegExp(`(?<![A-Za-z])${escapeRegExp(name)}(?![A-Za-z])`, /^[A-Z]{2,5}$/.test(name) ? '' : 'i')
    if (re.test(text)) hits.push(name)
  }
  return hits
}

/** What is wrong with a line; empty when it can be posted. */
export function checkAlertLine(line: string, input: AlertInput, publisherNames: string[]): string[] {
  const issues: string[] = []
  const texts = input.reports.map(reportText)
  const source = texts.join('\n')

  if (line.length < LINE_MIN || line.length > LINE_MAX) issues.push(`The line must be ${LINE_MIN} to ${LINE_MAX} characters (it is ${line.length}).`)
  if (/^breaking\b/i.test(line)) issues.push('Do not start with "Breaking": the code adds it.')
  if (CLICKBAIT_RE.test(line)) issues.push('The line uses clickbait wording.')
  if (/!/.test(line)) issues.push('The line has an exclamation mark.')
  if (/\b[A-Z]{6,}\b/.test(line)) issues.push('The line shouts in capital letters.')
  if (/(\.\.\.|…)$/.test(line)) issues.push('The line trails off.')

  const outlets = mentionedOutlets(line, publisherNames)
  if (outlets.length) issues.push(`The line names a news outlet or agency (${outlets.join(', ')}); never name a source.`)

  const names = ungroundedProperNouns(line.replace(/\b([A-Z]{2,6})s\b/g, '$1'), groundOf(texts).replace(/\b([A-Z]{2,6})s\b/g, '$1'))
  if (names.length) issues.push(`The line names things that are not in the reports: ${names.join(', ')}.`)
  // A slip in a report's own headline is never copied (2 Jan 2027: "Andhra Pradeh").
  issues.push(...slipIssue('A place name is misspelled, even if a report spells it so:', placeSlips(line)))

  // A number is only safe when independent reports agree on it: counts of the dead and injured change fast and differ between outlets.
  // With one source only (X_ALERT_MIN_SOURCES=1), that source must give it.
  const need = Math.min(2, texts.length)
  const whom = need === 2 ? 'at least two reports' : 'the report'
  const digitTexts = texts.map((t) => figureSet(withDigits(t)))
  const unconfirmed = [...figureSet(withDigits(line))].filter((f) => digitTexts.filter((set) => set.has(f)).length < need)
  if (unconfirmed.length) issues.push(`These numbers are not given by ${whom}: ${unconfirmed.join(', ')}. Leave them out or use only numbers that ${whom} give${need === 2 ? '' : 's'}.`)

  const strong = [...new Set((line.match(STRONG_CLAIM_RE) ?? []).map((w) => w.toLowerCase()))]
  const unsupported = strong.filter((w) => texts.filter((t) => new RegExp(`\\b${escapeRegExp(w)}`, 'i').test(t)).length < need)
  if (unsupported.length) issues.push(`These strong words are not used by ${whom}: ${unsupported.join(', ')}. Describe the event plainly instead.`)

  if (copyStats(source, line).longestRun >= 8) issues.push('The line copies a run of 8 or more words from a report. Say it in your own words.')
  if (input.statement && !hasAttribution(line))
    issues.push('This story is about what someone said: name the person and say they said, alleged or claimed it ("X said ..."). Never state the claim as fact.')
  issues.push(...careIssues(line, input.care))
  return issues
}

// ── the Hindi line (the five-state election lane, xelection.ts) ─────────────

/** The Hindi words for "Full report:" in the link reply under a Hindi alert. */
export const FULL_REPORT_HI = 'पूरी खबर:'

/** Extra rules for a leader's statement (election lane): attributed, never as fact, nothing abusive. */
const STATEMENT_PROMPT = [
  'This story is about what a political leader said about a rival, a party or the government. Say who said it and about whom, and make it clear these are their words: "X said ...", "X alleged ...", "X accused Y of ...". Never state the claim itself as fact.',
  'Report the remark plainly. Do not add your own judgement ("slammed", "destroyed"), do not repeat an abusive word, slur or personal insult even if it was said, and do not repeat an accusation of a crime unless the reports give it as an accusation, and then only as one.',
]

const HINDI_LEAD_ONLY = 'This alert goes out in HINDI only. First write "line" in English exactly as described above. Then write "hindi": the same sentence in plain, natural Hindi (Devanagari script), the way a Hindi news channel writes a breaking line.'
const HINDI_LEAD_ALSO = 'The alert also goes out in Hindi on Facebook. First write "line" in English exactly as described above. Then write "hindi": the same sentence in plain, natural Hindi (Devanagari script), the way a Hindi news channel writes a breaking line.'
const HINDI_PROMPT = [
  'hindi must say exactly what line says and nothing more: the same facts, the same names, the same numbers written as numerals (0-9), no new detail, no cause, blame or strong word that line does not have.',
  'In hindi write party names and acronyms the way Hindi news does (भाजपा, कांग्रेस, सपा, बसपा, आप; or BJP, SP in Latin letters), names of people and places in Devanagari. No English sentence, no "Breaking"/"ब्रेकिंग" (the code adds it), no outlet or agency name, no "सूत्रों के मुताबिक" or "रिपोर्ट के अनुसार".',
]

/** Outlets and agencies as Hindi text writes them. */
const OUTLETS_HI_RE =
  /पीटीआई|एएनआई|आईएएनएस|रॉयटर्स|रायटर्स|बीबीसी|एनडीटीवी|सीएनएन|एएफपी|ब्लूमबर्ग|अल ?जज़ीरा|अल ?जजीरा|हिंदुस्तान टाइम्स|टाइम्स ऑफ इंडिया|इंडियन एक्सप्रेस|द हिंदू|इंडिया टुडे|न्यूज़ ?18|न्यूज ?18|आज ?तक|एबीपी|ज़ी न्यूज़|जी न्यूज|रिपब्लिक|स्क्रॉल|बिज़नेस स्टैंडर्ड|बिजनेस स्टैंडर्ड|अल जज़ीरा/
/** "Sources say", "according to the report": never in an alert. */
const HEARSAY_HI_RE = /सूत्रों के (?:मुताबिक|अनुसार|हवाले)|रिपोर्ट के (?:मुताबिक|अनुसार)|के हवाले से|बताया जा रहा है|कथित तौर पर/
/** Words that make an event sound worse or different: allowed only when the checked English line has a strong word too. */
const STRONG_HI_RE = /आतंक|हत्या|नरसंहार|कत्लेआम|क़त्लेआम|आत्महत्या|खुदकुशी|ख़ुदकुशी|साज़िश|साजिश|जानबूझकर|तख्तापलट|तख़्तापलट|आक्रमण|युद्ध अपराध|नरसंहार/
/** How a person died, in Hindi (never in a suicide story). */
const SUICIDE_METHOD_HI_RE = /फांसी|फाँसी|फंदा|फंदे|ज़हर|जहर|कीटनाशक|नींद की गोलियां|गोलियां खा|कूदकर|कूद कर|कूद गया|कूद गई|नस काट|डूबकर|डूब कर|आग लगा|खुद को गोली|ट्रेन के आगे|पटरी पर/
/** Religious and caste groups, in Hindi (never named in a communal story). */
const RELIGION_HI_RE = /हिंदू|हिन्दू|मुस्लिम|मुसलमान|सिख|ईसाई|इसाई|जैन|बौद्ध|दलित|ब्राह्मण|ठाकुर|जाट|यादव|वाल्मीकि|पारसी/
const DEVANAGARI_LETTER_RE = /[\u0900-\u097F]/gu
const LATIN_LETTER_RE = /[A-Za-z]/g
const DEVANAGARI_DIGITS = '०१२३४५६७८९'
const toAsciiDigits = (s: string) => s.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)))
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length

/**
 * What is wrong with the Hindi translation of a checked English line; empty when it can be posted. The English `line` has already passed
 * `checkAlertLine` against the reports, so the Hindi is held to the line: the same numbers, no Latin name that is in neither the line
 * nor the reports, no outlet, no hearsay, no strong word the line does not have, and the care rules in Hindi. A line that is much longer
 * than the English one is refused too, because it adds something.
 */
export function checkHindiLine(hindi: string, line: string, input: AlertInput, publisherNames: string[]): string[] {
  const issues: string[] = []
  if (!hindi) return ['The Hindi line ("hindi") is missing.']
  if (hindi.length < 25 || hindi.length > LINE_MAX) issues.push(`The Hindi line must be 25 to ${LINE_MAX} characters (it is ${hindi.length}).`)
  const deva = (hindi.match(DEVANAGARI_LETTER_RE) ?? []).length
  const latin = (hindi.match(LATIN_LETTER_RE) ?? []).length
  if (deva < 15 || deva < latin * 3) issues.push('The Hindi line must be written in Hindi (Devanagari script), not in English.')
  if (/^(breaking|ब्रेकिंग)/i.test(hindi)) issues.push('Do not start the Hindi line with "Breaking" or "ब्रेकिंग": the code adds it.')
  if (/!/.test(hindi)) issues.push('The Hindi line has an exclamation mark.')
  if (CLICKBAIT_RE.test(hindi)) issues.push('The Hindi line uses clickbait wording.')
  if (/(\.\.\.|…)$/.test(hindi)) issues.push('The Hindi line trails off.')

  const latinOutlets = mentionedOutlets(hindi, publisherNames)
  const hindiOutlets = hindi.match(OUTLETS_HI_RE)
  if (latinOutlets.length || hindiOutlets) issues.push(`The Hindi line names a news outlet or agency (${[...latinOutlets, ...(hindiOutlets ?? [])].join(', ')}); never name a source.`)
  if (HEARSAY_HI_RE.test(hindi)) issues.push('The Hindi line says "sources say" or "according to the report": leave that out.')

  // Numbers: the Hindi gives only numbers the checked English line gives.
  const lineFigures = figureSet(withDigits(line))
  const extra = [...figureSet(toAsciiDigits(hindi))].filter((f) => !lineFigures.has(f))
  if (extra.length) issues.push(`The Hindi line has numbers the English line does not have: ${extra.join(', ')}. Use exactly the numbers of the English line.`)

  // Names in Latin letters must be in the English line or the reports.
  const names = ungroundedProperNouns(hindi.replace(/\b([A-Z]{2,6})s\b/g, '$1'), `${line}\n${groundOf(input.reports.map(reportText))}`)
  if (names.length) issues.push(`The Hindi line names things that are not in the reports: ${names.join(', ')}.`)

  issues.push(...slipIssue('A place name is misspelled in the Hindi line:', hindiPlaceSlips(line, hindi)))

  const strongHi = hindi.match(STRONG_HI_RE)
  if (strongHi && !new RegExp(STRONG_CLAIM_RE.source, 'i').test(line))
    issues.push(`The Hindi line uses a strong word (${strongHi[0]}) that the English line does not have. Translate the English line plainly.`)

  if (input.statement && !hasAttributionHi(hindi))
    issues.push('The Hindi line must say who said it, as the English line does ("X ने कहा", "X ने आरोप लगाया"). Never state the claim as fact.')
  if (wordCount(hindi) > Math.ceil(wordCount(line) * 1.7) + 4) issues.push('The Hindi line is much longer than the English line: translate it, do not add to it.')

  if (input.care?.includes('suicide') && SUICIDE_METHOD_HI_RE.test(hindi)) issues.push('In a suicide story never say how the person died (in Hindi too): leave the method out.')
  if (input.care?.includes('communal') && RELIGION_HI_RE.test(hindi)) issues.push('In a communal story do not name a religious or caste group (in Hindi too).')
  if (input.care?.includes('sexual-violence') || input.care?.includes('child-victim')) {
    const lineWords = new Set(line.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
    const added = (hindi.match(/[A-Za-z][A-Za-z0-9-]*/g) ?? []).filter((w) => !lineWords.has(w.toLowerCase()))
    if (added.length)
      issues.push(`In a sexual-violence or child-victim story the Hindi line names nobody (${added.join(', ')}): use roles only, as the English line does.`)
  }
  return issues
}

export function buildAlertPrompt(input: AlertInput): { system: string; user: string } {
  const system = [
    'You write the first line of a breaking-news alert for NewsEdition, an Indian news site, on X (Twitter).',
    'You are given the headlines and short summaries that one or more trusted news organisations have just published about the same event.',
    'Write ONE plain sentence that says what happened, using only what these reports state. Nothing from memory, no background, no guesses.',
    wantsHindi(input)
      ? 'Return JSON: {"line": string, "hindi": string, "tags": string[]}, or {"line": null} when the reports do not clearly describe the same event or do not agree enough for a safe one-line alert.'
      : 'Return JSON: {"line": string, "tags": string[]}, or {"line": null} when the reports do not clearly describe the same event or do not agree enough for a safe one-line alert.',
    `line: ${LINE_MIN} to ${LINE_MAX} characters, in your own words (never copy a headline), who/what/where first, plain active voice, same language as the headlines. Put the place or person the event is about in the first words, so the keyword is seen at once.`,
    'tags: 1 to 3 topic keywords of 1 to 3 words each (the place, person, organisation or topic the event is about), spelled exactly as the reports spell them, for example "Gaza City" or "Doctors Without Borders". Words only, no hashtag signs, no generic words (news, breaking, world, india), no outlet or agency names.',
    'Numbers: write numerals, and only a number that at least two reports give (with one report: a number it gives). If the reports differ on a number, leave the number out.',
    'Spell every place name correctly, also when a report misspells it ("Andhra Pradesh", never "Andhra Pradeh").',
    'Never name a newspaper, channel, agency, website or journalist, and never write "reportedly", "sources say" or "according to".',
    'Do not give a cause, blame, motive, suspect or "terror"/"murder"/"massacre" unless at least two reports use that word (with one report: unless it does).',
    'No "Breaking" (the code adds it), no clickbait, no exclamation marks, no capital-letter shouting, no emoji, no hashtags, no links.',
    ...carePrompt(input.care),
    ...(input.statement ? STATEMENT_PROMPT : []),
    ...(wantsHindi(input) ? [input.lang === 'hi' ? HINDI_LEAD_ONLY : HINDI_LEAD_ALSO, ...HINDI_PROMPT] : []),
  ].join('\n')
  const user = input.reports
    .map((r, i) => `Report ${i + 1}: ${plain(r.title)}${plain(r.summary) ? `\nSummary ${i + 1}: ${plain(r.summary).slice(0, 320)}` : ''}`)
    .join('\n\n')
  return { system, user }
}

/**
 * Asks for a line, checks it, and asks once more with the reasons when it fails. `ask` returns the model's raw JSON text or
 * null (no key, network error). `line` is null when no safe line exists; `issues` then says why.
 */
export async function writeAlertLine(
  ask: (messages: Message[]) => Promise<string | null>,
  input: AlertInput,
  publisherNames: string[],
): Promise<{ line: string | null; hindi: string | null; tags: string[]; issues: string[] }> {
  if (input.reports.length < 1) return { line: null, hindi: null, tags: [], issues: ['An alert needs at least one report.'] }
  const { system, user } = buildAlertPrompt(input)
  const messages: Message[] = [{ role: 'system', content: system }, { role: 'user', content: user }]
  let issues: string[] = []
  // An English line that passed while only its Hindi copy failed: sent alone if the second answer is no better.
  let fallback: { line: string; hindi: null; tags: string[]; issues: string[] } | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await ask(messages)
    if (!raw) return { line: null, hindi: null, tags: [], issues: ['The writer did not answer.'] }
    let parsed: unknown = null
    try {
      parsed = JSON.parse(raw)
    } catch {
      /* handled below */
    }
    const value = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).line : undefined
    if (value === null) return { line: null, hindi: null, tags: [], issues: ['The writer found no safe line in the reports.'] }
    const line = cleanLine(value)
    issues = line ? checkAlertLine(line, input, publisherNames) : ['The answer was not the JSON that was asked for.']
    // Hindi only: the translation must pass too. Never an English alert instead (owner 22 Dec 2026: election news only in Hindi).
    const hindi = wantsHindi(input) && line ? cleanLine((parsed as Record<string, unknown>).hindi) : ''
    const hindiIssues = wantsHindi(input) && line ? checkHindiLine(hindi, line, input, publisherNames) : []
    if (input.lang === 'hi') issues.push(...hindiIssues)
    const tags = () => cleanAlertTags((parsed as Record<string, unknown>).tags, input, line as string, publisherNames)
    // Keywords never cost the alert: a bad one is dropped, the line stands.
    if (line && issues.length === 0) {
      if (input.lang === 'hi') return { line, hindi, tags: tags(), issues }
      // English alert with a Hindi Facebook copy: a failed Hindi line is asked for once more, then the English alert goes alone.
      if (!input.withHindi || hindiIssues.length === 0) return { line, hindi: input.withHindi ? hindi : null, tags: tags(), issues }
      fallback = { line, hindi: null, tags: tags(), issues: hindiIssues }
      if (attempt === 1) return fallback
      issues = hindiIssues
    }
    const retry = input.withHindi && input.lang !== 'hi' && line && issues !== hindiIssues ? [...issues, ...hindiIssues] : issues
    messages.push({ role: 'assistant', content: raw }, { role: 'user', content: retryPrompt(retry) })
  }
  return fallback ?? { line: null, hindi: null, tags: [], issues }
}

const wordsOf = (text: string): string[] => text.normalize('NFKC').toLowerCase().replace(/['’`]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * The keywords the writer named, kept only when they are safe to turn into hashtags: every word of a keyword is a word of the
 * reports (no keyword from memory), no outlet or agency, and a strong claim word ("terror", "massacre" ...) only when the checked
 * line uses it too. At most three; a keyword that fails is dropped, never fixed.
 */
export function cleanAlertTags(raw: unknown, input: AlertInput, line: string, publisherNames: string[]): string[] {
  if (!Array.isArray(raw)) return []
  const known = new Set(wordsOf(groundOf(input.reports.map(reportText))))
  const lineLower = line.toLowerCase()
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const phrase = plain(item).replace(/^#+/, '').replace(/\s+/g, ' ').trim()
    const words = wordsOf(phrase)
    if (words.length === 0 || words.length > 3 || phrase.length > 40) continue
    if (!words.every((w) => known.has(w))) continue
    if (mentionedOutlets(phrase, publisherNames).length) continue
    if (placeSlips(phrase).length) continue
    const strong = (phrase.match(STRONG_CLAIM_RE) ?? []).map((w) => w.toLowerCase())
    if (strong.some((w) => !lineLower.includes(w))) continue
    const key = words.join(' ')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(phrase)
    if (out.length >= 3) break
  }
  return out
}

// ── the tweets ──────────────────────────────────────────────────────────────

/**
 * The alert as posted: the prefix is added here, never by the model, then the hashtags on a line of their own. When the tweet is
 * too long the last hashtag goes first (the brand tag, then the second keyword ...); the line itself is never cut for a tag.
 */
export function alertTweetText(line: string, hashtags: string[] = [], care: CareKind[] = [], lang: AlertLang = 'en'): string {
  // A suicide alert always carries the helpline; hashtags give way to it.
  const prefix = lang === 'hi' ? ALERT_PREFIX_TEXT_HI : ALERT_PREFIX_TEXT
  const helpline = lang === 'hi' ? HELPLINE_LINE_HI : HELPLINE_LINE
  const base = `${prefix}${line}${care.includes('suicide') ? `\n\n${helpline}` : ''}`
  for (let n = hashtags.length; n > 0; n--) {
    const text = `${base}\n\n${hashtags.slice(0, n).join(' ')}`
    if (weightedLength(text) <= X_LIMIT) return text
  }
  return weightedLength(base) <= X_LIMIT ? base : base.slice(0, X_LIMIT - 1).trimEnd()
}

/**
 * The reply that carries the article's link once the article is published: the checked fact line when there is one, the link, and
 * the article's hashtags. Too long: fewer hashtags first, then no fact line, then no hashtags.
 */
export function alertLinkText(fact: string | null | undefined, title: string, url: string, hashtags: string[] = [], lang: AlertLang = 'en'): string {
  // X counts any link as 23 characters, however long it is (campaign tags included).
  const fits = (body: string) => weightedLength(body) - weightedLength(url) + X_URL_WEIGHT <= X_LIMIT
  // Under a Hindi alert no English line follows (one story, one language): only the link, in Hindi words.
  if (lang === 'hi') {
    for (let n = hashtags.length; n >= 0; n--) {
      const body = `${FULL_REPORT_HI} ${url}${n > 0 ? `\n\n${hashtags.slice(0, n).join(' ')}` : ''}`
      if (fits(body)) return body
    }
    return `${FULL_REPORT_HI} ${url}`
  }
  const lead = (fact ?? '').trim() || plain(title)
  const build = (head: string, n: number) => `${head}${head ? '\n\n' : ''}Full report: ${url}${n > 0 ? `\n\n${hashtags.slice(0, n).join(' ')}` : ''}`
  for (const head of [lead, '']) {
    for (let n = hashtags.length; n >= 0; n--) {
      const body = build(head, n)
      if (fits(body)) return body
    }
  }
  return `Full report: ${url}`
}
