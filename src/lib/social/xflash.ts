/**
 * Only news that has just flashed goes out on X as BREAKING (owner decision 18 Dec 2026: "jaise hi flash ho news vo post ho jaaye",
 * then "Vo breaking news break ho jo flash hui ho naa ki koi purani news breaking krk post nhi karni hai").
 *
 * Until now an alert only needed the story's NEWEST report to be under 2 hours old, so a fresh report about an old event (day five of a
 * mine rescue, a third arrest after a shooting, the second report of a trade deal signed the day before) was posted as BREAKING again.
 * The Chinakuri mine blast was alerted about ten times between 14 and 17 Dec 2026. Three tests now decide whether a story is a flash:
 *   1. the FIRST report of the story is recent (`X_FLASH_MAX_AGE_MIN`, default 60 minutes): the clock starts when the story broke;
 *   2. the headlines do not read as a follow-up ("enters fifth day", "toll rises to", "third accused arrested", "a day after" ...);
 *   3. the story is not the same event as an alert of the last 72 hours or one of our articles of the last 48 hours, by a looser match
 *      than the same-story guard: three shared distinctive words, or two shared names (place or person) that both headlines spell with a
 *      capital letter.
 * Pure and unit-tested.
 */
import { distinctiveTokens } from '../news/dedupe'

export const FLASH_MAX_AGE_MIN_DEFAULT = 60
export const FLASH_MAX_AGE_MIN_MIN = 15
export const FLASH_MAX_AGE_MIN_MAX = 180
/** A report dated this far in the future is a clock error, not news from the future: it is ignored. */
const FUTURE_SLACK_MS = 10 * 60 * 1000
/** How far back an earlier alert makes a story "old news". */
export const OLD_EVENT_WINDOW_HOURS = 72

/** `X_FLASH_MAX_AGE_MIN`: minutes after the first report during which a story still counts as a flash (15-180, default 60). */
export function flashMaxAgeMin(raw: string | undefined): number {
  const text = (raw ?? '').trim()
  if (text === '') return FLASH_MAX_AGE_MIN_DEFAULT
  const n = Number(text)
  return Number.isInteger(n) && n >= FLASH_MAX_AGE_MIN_MIN && n <= FLASH_MAX_AGE_MIN_MAX ? n : FLASH_MAX_AGE_MIN_DEFAULT
}

/** When the story broke: the earliest report time (ms), or null when no report has a usable time. */
export function firstReportAt(times: (string | null | undefined)[], now: number): number | null {
  let first: number | null = null
  for (const t of times) {
    if (!t) continue
    const ms = new Date(t).getTime()
    if (!Number.isFinite(ms) || ms - now > FUTURE_SLACK_MS) continue
    if (first === null || ms < first) first = ms
  }
  return first
}

/** Minutes since the story broke, or null when unknown. */
export function minutesSinceBreak(times: (string | null | undefined)[], now: number): number | null {
  const first = firstReportAt(times, now)
  return first === null ? null : Math.max(0, (now - first) / 60_000)
}

/** Did the story break within the window? A story with no dated report is not a flash (we cannot tell, so we do not claim it). */
export function brokeRecently(times: (string | null | undefined)[], now: number, maxAgeMin = FLASH_MAX_AGE_MIN_DEFAULT): boolean {
  const age = minutesSinceBreak(times, now)
  return age !== null && age <= maxAgeMin
}

/**
 * Words that say a headline is about an event that happened earlier: rescue days, rising tolls, later arrests, reactions, probes,
 * anniversaries, explainers. Kept to phrases that rarely open a first report.
 */
const FOLLOW_UP_RE = new RegExp(
  [
    String.raw`\b(enters?|entered|on|into)\s+(its\s+)?(second|third|fourth|fifth|sixth|seventh|\d+(st|nd|rd|th))\s+day\b`,
    String.raw`\bday\s+\d+\b`,
    String.raw`\b(second|third|fourth|fifth|\d+(st|nd|rd|th))\s+day\s+of\b`,
    String.raw`\b(death\s+)?toll\s+(rises|climbs|jumps|mounts|reaches|goes\s+up|touches)\b`,
    String.raw`\b(rises|climbs|jumps|mounts)\s+to\s+\d+`,
    String.raw`\b(second|third|fourth|fifth|another|more)\s+(accused|suspects?|people|persons|men|arrests?)\s+(arrested|held|detained|nabbed)\b`,
    String.raw`\b(a|one|two|three|four|five|several|\d+)\s+(days?|weeks?|months?|years?)\s+(after|since|on from)\b`,
    String.raw`\b(day|week|month|year)\s+after\b`,
    String.raw`\b(anniversary|aftermath|recap|timeline|explained|explainer|what we know|all you need to know|key takeaways)\b`,
    String.raw`\b(rescue|search|relief)\s+(operations?|efforts?|work)\s+(continues?|continue|resumes?|on|enters?)\b`,
    String.raw`\b(still|remain)\s+(trapped|missing|untraced)\b`,
    String.raw`\b(probe|inquiry|investigation)\s+(into|ordered|finds|reveals|report)\b`,
    String.raw`\bfresh\s+(details|twist|claims?)\b`,
    String.raw`\b(reacts?|reaction|condoles?|condolences|pays\s+tribute|tributes\s+pour)\b`,
  ].join('|'),
  'i',
)

/** A headline that reports a development of an older event, not a new one. */
export function isFollowUpHeadline(title: string): boolean {
  return FOLLOW_UP_RE.test(title)
}

/** The story reads as a follow-up when its lead headline does, or most of its headlines do. */
export function isFollowUp(titles: string[]): boolean {
  const list = titles.filter((t) => t.trim() !== '')
  if (list.length === 0) return false
  if (isFollowUpHeadline(list[0])) return true
  return list.filter(isFollowUpHeadline).length * 2 > list.length
}

/** Capitalised words of at least 4 letters, not at the start of the headline: names of places, people and organisations. */
export function nameTokens(title: string): Set<string> {
  const words = title.replace(/[“”"‘’'`()[\]:;,.!?|]/g, ' ').split(/\s+/).filter(Boolean)
  const out = new Set<string>()
  words.forEach((w, i) => {
    if (i === 0) return
    if (/^[A-Z][a-zA-Z-]{3,}$/.test(w)) out.add(w.toLowerCase())
  })
  return out
}

/** Common capitalised words that are not names (titles, days, generic institutions). */
const NOT_NAMES = new Set([
  'india', 'indian', 'indians', 'government', 'minister', 'chief', 'police', 'court', 'supreme', 'high', 'state', 'union', 'national',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'breaking', 'news', 'live', 'updates', 'president', 'prime',
  'army', 'party', 'congress', 'world', 'city', 'district', 'village', 'after', 'over', 'amid', 'with', 'from', 'this', 'that', 'says',
])

/**
 * Are two headlines about the same event, looser than the same-story guard of the article schedule? Three shared distinctive words, or
 * two shared names. Used only to keep older events from being posted as BREAKING again, so a false match costs one alert, never a wrong one.
 */
export function sameEventLoose(a: string, b: string): boolean {
  const wa = new Set(distinctiveTokens(a))
  const shared = distinctiveTokens(b).filter((w) => wa.has(w))
  if (shared.length >= 3) return true
  const na = nameTokens(a)
  const names = [...nameTokens(b)].filter((n) => na.has(n) && !NOT_NAMES.has(n))
  return names.length >= 2
}

export interface EarlierStory {
  /** Headlines of an earlier alert (its publishers' titles and the line we posted) or of one of our articles. */
  titles: string[]
  /** When it went out (ISO); used for the window. */
  at: string
}

/** The earlier alert or article that this story repeats, or null. `windowHours` limits how far back an earlier story counts. */
export function earlierCoverage(titles: string[], earlier: EarlierStory[], now: number, windowHours = OLD_EVENT_WINDOW_HOURS): EarlierStory | null {
  const cutoff = now - windowHours * 3_600_000
  for (const e of earlier) {
    const at = new Date(e.at).getTime()
    if (!Number.isFinite(at) || at < cutoff) continue
    for (const t of titles) for (const old of e.titles) if (sameEventLoose(t, old)) return e
  }
  return null
}

export type FlashVerdict = { flash: true; ageMin: number } | { flash: false; reason: string }

/** All three tests together, with the reason a story is not a flash (written into the runtime log). */
export function flashVerdict(
  story: { titles: string[]; times: (string | null | undefined)[] },
  earlier: EarlierStory[],
  now: number,
  maxAgeMin = FLASH_MAX_AGE_MIN_DEFAULT,
): FlashVerdict {
  const age = minutesSinceBreak(story.times, now)
  if (age === null) return { flash: false, reason: 'no report time, so it cannot be shown to be new' }
  if (age > maxAgeMin) return { flash: false, reason: `broke ${Math.round(age)} min ago (flash window ${maxAgeMin} min)` }
  if (isFollowUp(story.titles)) return { flash: false, reason: 'a follow-up of an earlier event' }
  const old = earlierCoverage(story.titles, earlier, now)
  if (old) return { flash: false, reason: `already covered: ${old.titles[0]?.slice(0, 60) ?? 'an earlier story'}` }
  return { flash: true, ageMin: Math.round(age) }
}

/**
 * The cheap part of the flash test, for an article the schedule is about to publish (lib/news/scheduler.ts): it broke within the window and
 * is not a follow-up. X then treats the article as breaking news only when this holds (lib/social/share.ts).
 */
export function isFlashStory(titles: string[], times: (string | null | undefined)[], now: number, maxAgeMin = FLASH_MAX_AGE_MIN_DEFAULT): boolean {
  return brokeRecently(times, now, maxAgeMin) && !isFollowUp(titles)
}
