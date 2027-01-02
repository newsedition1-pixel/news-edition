/**
 * Which breaking stories are worth an alert on X: only those that can spread (owner decision 18 Dec 2026, "post wahi ho jo viral growth
 * ki ho sakti ho").
 *
 * Until now every story that passed the breaking rules was alerted, the most widely carried first, until the day's cap
 * (`X_ALERT_DAILY_CAP`) ran out. The cap ran out between 5 and 8 PM IST on 14, 16 and 17 Dec 2026, after alerts such as a road-rage
 * assault, a political spat and day five of a mine rescue, so the evening, when most Indian readers are on X, had none. Now:
 *   - each story gets a score out of 100 (`viralScore`): how many trusted publishers carry it and how fast they picked it up, how fresh it
 *     is, how grave it is (deaths, disasters, attacks), and whether it reaches a wide Indian or world audience; process news (talks,
 *     reviews, "set to"), verbal spats and small local incidents lose points;
 *   - only a story at or above `X_VIRAL_MIN_SCORE` (default 35 since 18 Dec 2026, owner's choice "1 wala krdo" after four quiet hours; it was 45) is alerted, the best first;
 *   - a sensitive story (communal, sexual violence, a child as a victim, suicide) is alerted with the care rules of xcare.ts since
 *     18 Dec 2026 (owner: "Sensitive khabro ko mat roko"); only one whose reports cast a religious group as attackers or victims is held;
 *   - at most `X_ALERT_HOURLY_CAP` (default 3) alerts in any 60 minutes, and a third of the day's cap is kept for 5 PM to midnight IST
 *     unless a story scores `VIRAL_TOP_SCORE` (70) or more.
 * The score is a rule of thumb from the headlines and summaries only; it is written into the runtime log with its reasons so it can be
 * tuned. Pure and unit-tested.
 */
import { blockReason } from './xcare'

export const VIRAL_MIN_SCORE_DEFAULT = 35
/** A story this strong may use the evening reserve and goes first. */
export const VIRAL_TOP_SCORE = 70
export const ALERT_HOURLY_CAP_DEFAULT = 3
export const ALERT_HOURLY_CAP_MAX = 10
/** The evening window (IST hours) for which part of the day's cap is kept. */
export const EVENING_FROM_HOUR = 17
/** The share of the day's cap kept for the evening. */
export const EVENING_RESERVE_SHARE = 1 / 3

export function viralMinScore(raw: string | undefined): number {
  const text = (raw ?? '').trim()
  if (text === '') return VIRAL_MIN_SCORE_DEFAULT
  const n = Number(text)
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : VIRAL_MIN_SCORE_DEFAULT
}

export function alertHourlyCap(raw: string | undefined): number {
  const text = (raw ?? '').trim()
  if (text === '') return ALERT_HOURLY_CAP_DEFAULT
  const n = Number(text)
  return Number.isInteger(n) && n >= 1 && n <= ALERT_HOURLY_CAP_MAX ? n : ALERT_HOURLY_CAP_DEFAULT
}

// ── sensitive subjects ──────────────────────────────────────────────────────

/**
 * Why a story must not be alerted automatically, or null. Since 18 Dec 2026 (owner: "Sensitive khabro ko mat roko") only a story whose
 * reports cast a religious group as attackers or victims is held; other sensitive stories are posted with the care rules of xcare.ts.
 */
export function sensitiveReason(text: string): string | null {
  return blockReason(text)
}

// ── the score ───────────────────────────────────────────────────────────────

export interface ViralInput {
  titles: string[]
  summary?: string
  /** Independent organisations that carry the story (trusted publishers, or confirming accounts). */
  publisherCount: number
  /** Report times (ISO) of every report: speed of pick-up and freshness are read from them. */
  times: (string | null | undefined)[]
  now: number
  /** An official account marked it BREAKING / JUST IN itself. */
  officialMark?: boolean
  /**
   * The five-state election lane (xelection.ts, owner 22 Dec 2026): a leader's statement against a rival is the news there ("kis political
   * leader ne kya statement diya hai kiske against diya"), so the process and war-of-words penalties do not apply.
   */
  electionLane?: boolean
}

export interface ViralScore {
  score: number
  reasons: string[]
}

const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12, dozens: 24, scores: 30, hundreds: 200 }

/** The largest number of people a headline says died, or 0. */
export function deathCount(text: string): number {
  let best = 0
  const re = /\b(\d{1,5}|two|three|four|five|six|seven|eight|nine|ten|dozens?|scores|hundreds)\b(?:\s+(?:more|people|persons|workers|miners|soldiers|civilians|children|passengers|pilgrims|devotees|labourers|students|villagers|policemen|jawans|others|of\s+a\s+family))?\s+(?:were\s+|are\s+|have\s+been\s+)?(?:killed|dead|die|died|dies|perish(?:ed)?|feared dead|lose (?:their )?lives|lost (?:their )?lives)/gi
  for (const m of text.matchAll(re)) {
    const raw = m[1].toLowerCase()
    const n = /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw] ?? 0
    if (n > best && n < 100000) best = n
  }
  const toll = /\b(?:death\s+toll|toll)\b[^.\d]{0,50}(\d{1,5})/i.exec(text)
  if (toll) best = Math.max(best, Number(toll[1]))
  const killing = /\bkill(?:s|ed)?\s+(\d{1,5}|two|three|four|five|six|seven|eight|nine|ten|dozens?|scores|hundreds)\b/i.exec(text)
  if (killing) {
    const raw = killing[1].toLowerCase()
    best = Math.max(best, /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw] ?? 0)
  }
  return best
}

/**
 * The magnitude of an earthquake a headline reports ("magnitude 7.2", "7.2-magnitude", "M7.2"), or 0. Added 18 Dec 2026, after a
 * magnitude 7.2 quake in Hokkaido, Japan, scored 30 and 38 (no deaths reported yet) and was never alerted: a big quake is world news
 * before any toll is known.
 */
export function quakeMagnitude(text: string): number {
  if (!/\b(earthquake|quake|tremors?|temblor)\b/i.test(text)) return 0
  let best = 0
  const re = /\bmagnitude[\s-]*(?:of\s+)?(\d(?:\.\d)?)\b|\b(\d(?:\.\d)?)[\s-]*magnitude\b|\bM\s?(\d\.\d)\b/gi
  for (const m of text.matchAll(re)) {
    const n = Number(m[1] ?? m[2] ?? m[3])
    if (Number.isFinite(n) && n > best && n < 10) best = n
  }
  return best
}

const DEATH_RE = /\b(killed|kills|dies|died|shot dead|found dead|feared dead|dead after|passes away|passed away|demise|death toll|assassinat\w+)\b/i
const MASS_EVENT_RE =
  /\b(earthquake|quake|tsunami|cyclone|plane crash|air crash|aircraft crash|helicopter crash|train (?:crash|accident|collision)|stampede|(?<!counter-)(?<!counter )terror\w*|blasts?|explosions?|bombing|missile strike|air ?strikes?|drone strike|war|invasion|coup|martial law|hijack\w*|building collapse|bridge collapse|landslide|flash floods?|wildfire)\b/i
const RAIL = '(?:trains?|rail\\w*|metro|express|coach(?:es)?|wagons?|bogies?|locomotives?|trams?|tracks?)'
const RAIL_DERAIL_RE = new RegExp(`\\b${RAIL}\\b[^.]{0,60}\\bderail\\w*|\\bderail\\w*[^.]{0,60}\\b${RAIL}\\b`, 'i')

/** A train left the track. "Derailed their wedding" went out as breaking news on 2 Jan 2027, so the word alone is not enough. */
export function isRailDerailment(text: string): boolean {
  return RAIL_DERAIL_RE.test(text)
}

/** People, offices and subjects that a wide Indian audience follows. */
const INDIA_REACH_RE =
  /\b(modi|prime minister|pm|supreme court|rbi|reserve bank|sensex|nifty|parliament|lok sabha|rajya sabha|election commission|isro|amit shah|rahul gandhi|kejriwal|yogi|chief minister|cm|union minister|governor|indian army|iaf|indian navy|pakistan|loc|galwan|china border|team india|virat kohli|rohit sharma|bcci|ipl|indians?|india)\b/i
/** Indian states and big cities: a domestic story, even when no national figure is in it. */
const INDIA_PLACE_RE =
  /\b(andhra|arunachal|assam|bihar|chhattisgarh|goa|gujarat|himachal|jharkhand|karnataka|kerala|keralam|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|bengal|jammu|kashmir|ladakh|mumbai|kolkata|chennai|bengaluru|bangalore|hyderabad|pune|ahmedabad|jaipur|lucknow|patna|bhopal|noida|ghaziabad|kanpur|surat|nagpur|indore|ranchi|raipur|guwahati|srinagar|amritsar|ludhiana|jalandhar|kochi|varanasi|ayodhya|asansol|bihar)\b/i
/** A well-known person: their death or an attack on them travels. */
const NOTABLE_RE =
  /\b(minister|mla|mp|chief minister|governor|leader|chairman|founder|ceo|tycoon|industrialist|actor|actress|singer|rapper|cricketer|superstar|legend|veteran|former (?:pm|cm|president|minister|captain))\b/i
/** Decisions and turns that people share: deals, verdicts on the powerful, resignations, impeachments, rate moves. */
const MAJOR_RE =
  /\b(trade deal|free trade agreement|fta|union budget|repo rate|rate cut|rate hike|gst|election results?|wins? (?:the )?election|sworn in|resign(?:s|ed|ation)|impeach\w*|no-confidence|veto(?:es|ed)?|ban(?:s|ned)? on|arrested)\b/i
/** The site's home region (owner: Haryana focus, office in Haryana): stories from here travel among its own readers. */
const HOME_REGION_RE = /\b(haryana|gurugram|gurgaon|faridabad|rohtak|panipat|karnal|hisar|ambala|sonipat|chandigarh|punjab|delhi)\b/i
/** Names and subjects that travel worldwide. */
const WORLD_REACH_RE = /\b(trump|white house|putin|kremlin|zelensky|ukraine|russia|israel|gaza|iran|hezbollah|houthis?|nato|united nations|un chief|xi jinping|nuclear|world war|pope|elon musk|strait of hormuz|hormuz|epstein)\b/i
/**
 * The owner's focus countries for X (18 Dec 2026: "India, Pakistan, USA, Russia, Japan and China in sabhi country ki News par jyada focus
 * krna hai", X only, not the site). India already scores through INDIA_REACH_RE / INDIA_PLACE_RE; the other five get FOCUS_POINTS.
 */
export const FOCUS_POINTS = 10
const FOCUS_RE =
  /\b(pakistan|pakistani|islamabad|karachi|lahore|rawalpindi|peshawar|quetta|shehbaz sharif|imran khan|asim munir|united states|america|american|washington|white house|pentagon|trump|new york|california|texas|russia|russian|moscow|kremlin|putin|st petersburg|japan|japanese|tokyo|osaka|hokkaido|kyoto|fukushima|china|chinese|beijing|shanghai|xi jinping|hong kong|wuhan|shenzhen)\b/i
/** "US" and "U.S." only in capitals, so the word "us" never counts. */
const FOCUS_US_RE = /(?<![A-Za-z.])(?:US|U\.S\.|USA)(?![A-Za-z])/

/** The story is about Pakistan, the USA, Russia, Japan or China (India is scored on its own). */
export function isFocusCountry(text: string): boolean {
  return FOCUS_RE.test(text) || FOCUS_US_RE.test(text)
}

/** Process news: something may happen, is planned, is being discussed. */
const PROCESS_RE = /\b(set to|likely to|to meet|to visit|in talks|talks|reviews?|reviewing|mulls?|considers?|plans? to|proposes?|urges?|seeks?|demands?|calls for|faces calls|may|could|expected to|declaration|summit statement|statement)\b/i
/** A war of words, not an event. */
const SPAT_RE = /\b(slams?|hits out|lashes out|takes a dig|jibe|swipe|mocks?|taunts?|blasts? (?:the )?(?:government|centre|opposition|congress|bjp))\b|\bcall(?:s|ed)?\b[^.]{0,60}?\b(?:a|an)\s+['‘"]/i
/** Small local incidents that rarely travel beyond the town. */
const LOCAL_SMALL_RE = /\b(road rage|scuffle|brawl|assaulted|thrashed|chain snatching|snatched|stray dog|pothole|stillborn|eve-?teasing)\b/i

/** Points for breadth: more independent organisations, bigger story. */
function breadthPoints(n: number): number {
  if (n >= 6) return 34
  return [0, 4, 12, 20, 26, 30][Math.max(0, n)] ?? 0
}

export function viralScore(input: ViralInput): ViralScore {
  const reasons: string[] = []
  const text = [...input.titles, input.summary ?? ''].join(' . ')
  const headlines = input.titles.join(' . ')
  let score = 0

  const breadth = breadthPoints(input.publisherCount)
  score += breadth
  reasons.push(`${input.publisherCount} sources +${breadth}`)

  const times = input.times
    .map((t) => (t ? new Date(t).getTime() : NaN))
    .filter((ms) => Number.isFinite(ms) && ms <= input.now + 10 * 60_000)
    .sort((a, b) => a - b)
  if (times.length) {
    const age = (input.now - times[0]) / 60_000
    const fresh = age <= 15 ? 12 : age <= 30 ? 8 : age <= 60 ? 4 : 0
    if (fresh) {
      score += fresh
      reasons.push(`broke ${Math.max(0, Math.round(age))} min ago +${fresh}`)
    }
    const quick = times.filter((t) => t - times[0] <= 20 * 60_000).length
    if (quick >= 3) {
      score += 10
      reasons.push(`${quick} sources within 20 min +10`)
    }
  }
  if (input.officialMark) {
    score += 8
    reasons.push('marked breaking by a news account +8')
  }

  const deaths = deathCount(text)
  let grave = 0
  if (deaths >= 10) grave = 22
  else if (deaths >= 3) grave = 14
  else if (DEATH_RE.test(headlines)) grave = 8
  if (MASS_EVENT_RE.test(headlines) || isRailDerailment(headlines)) grave = Math.max(grave, 14) + (grave >= 14 ? 6 : 0)
  // A strong earthquake or a tsunami is grave news before any toll is known (Hokkaido, 18 Dec 2026).
  const magnitude = quakeMagnitude(headlines)
  const tsunami = /\btsunami\b/i.test(headlines)
  const bigDisaster = magnitude >= 7 || tsunami
  if (bigDisaster) grave = 26
  else if (magnitude >= 6) grave = Math.max(grave, 20)
  grave = Math.min(grave, 26)
  if (grave) {
    score += grave
    reasons.push(`${deaths ? `${deaths} dead` : magnitude ? `magnitude ${magnitude} quake` : tsunami ? 'tsunami' : 'grave event'} +${grave}`)
  }

  const india = INDIA_REACH_RE.test(text)
  const domestic = !india && INDIA_PLACE_RE.test(text)
  const home = HOME_REGION_RE.test(text)
  const world = WORLD_REACH_RE.test(text) || bigDisaster
  if (india) {
    score += 14
    reasons.push('national Indian audience +14')
  }
  if (domestic) {
    score += 8
    reasons.push('Indian state story +8')
  }
  if (home) {
    score += 6
    reasons.push('home region +6')
  }
  if (world) {
    score += 12
    reasons.push('world audience +12')
  }
  const focus = isFocusCountry(text)
  if (focus) {
    score += FOCUS_POINTS
    reasons.push(`focus country +${FOCUS_POINTS}`)
  }
  if (NOTABLE_RE.test(headlines) && DEATH_RE.test(headlines)) {
    score += 12
    reasons.push('a well-known person killed or dead +12')
  }
  if (MAJOR_RE.test(headlines)) {
    score += 10
    reasons.push('a major decision or turn +10')
  }
  if (!india && !domestic && !home && !world && !focus && grave < 14) {
    score -= 10
    reasons.push('foreign, small, no India angle -10')
  }

  if (!input.electionLane && PROCESS_RE.test(headlines) && deaths < 3 && !MASS_EVENT_RE.test(headlines) && !isRailDerailment(headlines)) {
    score -= 12
    reasons.push('process news -12')
  }
  if (!input.electionLane && SPAT_RE.test(headlines)) {
    score -= 12
    reasons.push('war of words -12')
  }
  if (LOCAL_SMALL_RE.test(headlines) && deaths < 3) {
    score -= 14
    reasons.push('small local incident -14')
  }

  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons }
}

// ── the budget ──────────────────────────────────────────────────────────────

export interface BudgetInput {
  /** Alerts sent today (IST day). */
  sentToday: number
  /** Alerts sent in the last 60 minutes. */
  sentLastHour: number
  dailyCap: number
  hourlyCap: number
  /** Hours since midnight IST, with fractions. */
  istHour: number
  score: number
}

/** May one more alert go out now? The hourly cap always holds; before 5 PM IST the evening share is kept unless the story is top. */
export function budgetAllows(b: BudgetInput): { ok: true } | { ok: false; reason: string } {
  if (b.sentToday >= b.dailyCap) return { ok: false, reason: `daily cap reached (${b.sentToday}/${b.dailyCap})` }
  if (b.sentLastHour >= b.hourlyCap) return { ok: false, reason: `hourly cap reached (${b.sentLastHour} in the last hour)` }
  if (b.istHour < EVENING_FROM_HOUR && b.score < VIRAL_TOP_SCORE) {
    const reserve = Math.ceil(b.dailyCap * EVENING_RESERVE_SHARE)
    if (b.sentToday >= b.dailyCap - reserve) return { ok: false, reason: `the last ${reserve} of today's alerts are kept for the evening (score under ${VIRAL_TOP_SCORE})` }
  }
  return { ok: true }
}
