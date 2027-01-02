/**
 * Which breaking alerts readers on X actually open (owner 31 Dec 2026: "Poora automatic", so the aim on X is followers and views).
 * X analytics, 469 English alerts of 4 to 30 Dec 2026, views per alert: middle value 39, and 51 of them (11%) reached 100. By subject:
 *
 * - a known person's death: 15 alerts, middle value 75, 7 reached 100 (the best post of the month, 2,200 views, is one);
 * - an app or service down, or a cyber attack: 5 alerts, 122, 3 reached 100;
 * - road, rail and air crashes: 18 alerts, 71, 5 reached 100; shootings: 30 alerts, 63, 6 reached 100.
 *
 * The day's total stayed near 1.3-1.7K whether 18 or 55 posts went out, so the ordinary alerts keep the lower limit of xoriginal.ts (12 a
 * day), while a story of these kinds scores higher and may use the places between that limit and X_ALERT_DAILY_CAP. The most alerts a
 * day, and so the most the X API can cost, is what it was before 31 Dec. The samples are small: read the views again after some weeks.
 *
 * X only (the alert's copies on Telegram, Facebook and LinkedIn go with it, as always). X_REACH_MIX=off undoes it. Pure and unit-tested.
 */
import { isRailDerailment, type ViralScore } from './xviral'

export type ReachKind = 'known person' | 'service down' | 'crash' | 'shooting'

export const REACH_POINTS: Record<ReachKind, number> = { 'service down': 20, 'known person': 15, crash: 10, shooting: 8 }

const DIED_RE = /\b(?:dies|died|dead|death of|passes away|passed away|demise|killed|no more)\b/i
const KNOWN_RE =
  /\b(?:actor|actress|singer|rapper|musician|composer|director|filmmaker|producer|comedian|presenter|broadcaster|journalist|author|novelist|poet|youtuber|influencer|cricketer|footballer|olympian|wrestler|coach|chairman|founder|industrialist|tycoon|solicitor general|minister|governor|superstar|legend(?:ary)?|veteran|bollywood|former (?:pm|cm|president|captain|judge|mp|mla|chief justice))\b/i
/** A death near a known person is not that person's death: security staff, an accused, a rally. */
const NOT_THEIRS_RE = /\b(?:condoles?|condolences?|mourns?|announces?|visits?|says|said|convoy|rally|ex-?gratia|compensation)\b/i
const DOWN_RE =
  /\b(?:whatsapp|instagram|facebook|youtube|google|gmail|upi|gpay|phonepe|paytm|jio|airtel|irctc|chatgpt|netflix|telegram|microsoft|aws|cloudflare|bank(?:ing)?|app|website|services?)\b.{0,60}\b(?:down|outage|crash(?:es|ed)?|stops? working|disrupted)\b|\b(?:cyber ?-?attack|ransomware|data breach|hacked(?! to (?:death|pieces)))\b/i
/** Money news, and a murder by axe ("hacks to death"): not a service that is down. */
const DOWN_FINANCE_RE = /\bhack\w* (?:\w+ ){0,4}to (?:death|pieces)\b|\b(?:jobless|unemployment|sensex|nifty|shares?|stocks?|markets?|profits?|sales|prices?|points|plane|flight|helicopter)\b/i
const CRASH_RE = /\b(?:road|bus|car|truck|train|rail|plane|air|aircraft|helicopter|jet|suv|highway|expressway)\b.{0,40}\b(?:crash(?:es|ed)?|accident|collision|collides?|collided|overturns?|overturned|derail\w*|plunges?|plunged)\b/i
/** A figure for a whole year is not an event. */
const YEARLY_RE = /\b(?:recorded|records?|data|figures|statistics|tally)\b.*\b20\d\d\b|\b20\d\d\b.*\b(?:recorded|records?|data|figures|statistics|tally)\b/i
const SHOOTING_RE = /\b(?:mass shooting|shooting|shot dead|gunmen|gunman|opens? fire|opened fire|gunfire)\b/i
/** A later step of an old case, a match or a film set is not the event. */
const LATER_RE = /\b(?:accused|arrest(?:ed|s)?|charge ?-?sheet|bail|court|convicted|sentenced|verdict|trial|probe|report|anniversary|film|movie|olympics?|world cup|medal)\b/i

export function reachOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

/** The kind that did well on X, from the headlines only, or null. */
export function reachKind(titles: string[]): ReachKind | null {
  const is = (test: (t: string) => boolean) => titles.some(test)
  if (is((t) => DOWN_RE.test(t) && !DOWN_FINANCE_RE.test(t) && !LATER_RE.test(t))) return 'service down'
  if (is((t) => KNOWN_RE.test(t) && DIED_RE.test(t) && !NOT_THEIRS_RE.test(t) && !LATER_RE.test(t))) return 'known person'
  if (is((t) => (CRASH_RE.test(t) || isRailDerailment(t)) && !LATER_RE.test(t) && !YEARLY_RE.test(t))) return 'crash'
  if (is((t) => SHOOTING_RE.test(t) && !LATER_RE.test(t))) return 'shooting'
  return null
}

/** The score with the points of its kind added (at most 100). */
export function withReach(score: ViralScore, kind: ReachKind | null): ViralScore {
  if (!kind) return score
  const points = REACH_POINTS[kind]
  return { score: Math.min(100, score.score + points), reasons: [...score.reasons, `does well on X (${kind}) +${points}`] }
}

/** The day's limit for one story: the ordinary limit, or the full one for a kind that did well. */
export function reachCap(ordinary: number, full: number, kind: ReachKind | null): number {
  return kind ? Math.max(ordinary, full) : ordinary
}
