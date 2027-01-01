/**
 * The Uttar Pradesh desk (owner 23 Dec 2026: "jaise website me state column k ander haryana New's ka topic hai to vaise aap uttar
 * pradesh ka bhi add krdo ... UP k ander latest update (maximum 40 minute) and high growing/trending content artical search krk
 * publish krne hai and kisi ne high vivadapurn quote ho jo viral/trending ban sakta ho to us content ko pick krk article publish kr
 * sakte hai ... aur ye uttar pradesh topic Amit Gautam k byline se jana chahiye").
 *
 * - The section: "Uttar Pradesh" (`uttar-pradesh-news`; "Uttar Pradesh News" until 24 Dec 2026) under State, next to Haryana; the schedule creates it when it is
 *   missing (scheduler.ts `ensureStateSections`). Byline: Amit Gautam (desks.ts).
 * - Its own lane: every run of the schedule (the 30-minute call and the 10-minute breaking watch) looks for UP stories whose every
 *   report is at most UP_MAX_AGE_MIN (40) minutes old, and writes the one most likely to be read. UP articles have their own daily
 *   budget (UP_DAILY_CAP, default 6) on top of NEWS_DAILY_CAP, so they never take the place of the other sections' articles, and
 *   the normal rotation leaves UP stories to this lane.
 * - Service stories (schemes, exams, ration, voter list, weather warnings) get points too since 1 Jan 2027 (SERVICE_POINTS).
 * - Trending and controversial remarks first: the readership score (viewership.ts) plus points for a leader's statement, attack or
 *   row (the kind of remark that goes viral), and for a story that is still gathering reports fast.
 * - Statements are written with care: who said it, when and where; the claim is theirs, never stated as fact; no added judgement,
 *   no abuse repeated, no accusation of a crime unless reported as one; nothing that names a religious or caste group in a
 *   communal story; a story whose reports cast a religious group as attackers or victims is not written at all (the X alert care
 *   rules of PR #80, lib/social/xcare.ts and xalert.ts).
 *
 * Pure functions: no network, no server-only, unit-tested.
 */
import type { Story } from './cluster'
import { isStatementStory } from '../social/xelection'
import { blockReason, careKinds, carePrompt } from '../social/xcare'
import { viewershipScore } from './viewership'
import { allowedSoFar } from './pace'

// Without "News" since 24 Dec 2026 (owner: "Isme News word remove krdo"); the address stays uttar-pradesh-news.
export const UP_CATEGORY_NAME = 'Uttar Pradesh'
export const UP_CATEGORY_DESCRIPTION =
  'Latest Uttar Pradesh news from Lucknow, Noida, Ghaziabad, Kanpur, Varanasi, Prayagraj, Agra and every district: government decisions, politics, leaders\u2019 statements, crime, courts and civic updates.'

/** UP_MAX_AGE_MIN: every report of a UP article is at most this many minutes old (default 40, 20-90). */
export const UP_MAX_AGE_DEFAULT_MIN = 40
export function parseUpMaxAgeMin(raw: string | undefined): number {
  const n = Number((raw ?? '').trim())
  if (!raw || !Number.isFinite(n)) return UP_MAX_AGE_DEFAULT_MIN
  return Math.min(90, Math.max(20, Math.round(n)))
}

/** UP_DAILY_CAP: UP articles a day on top of NEWS_DAILY_CAP (default 6, 0-16; 0 = the UP lane is off). */
export const UP_DAILY_CAP_DEFAULT = 6
export const UP_DAILY_CAP_MAX = 16
export function parseUpDailyCap(raw: string | undefined): number {
  const text = (raw ?? '').trim()
  if (text === '') return UP_DAILY_CAP_DEFAULT
  const n = Number(text)
  return Number.isInteger(n) && n >= 0 && n <= UP_DAILY_CAP_MAX ? n : UP_DAILY_CAP_DEFAULT
}

/** Two UP articles at least this far apart, so the section fills through the day. */
export const UP_MIN_GAP_MS = 60 * 60 * 1000
/** The daily budget is spread over the IST day, with this many articles of room ahead of the even pace (busy mornings). */
export const UP_PACE_HEADROOM = 2

/** UP articles allowed so far today: the cap spread over the IST day plus UP_PACE_HEADROOM, never above the cap. */
export function upAllowedSoFar(now: Date, cap: number): number {
  if (cap <= 0) return 0
  return Math.min(cap, allowedSoFar(now, cap) + UP_PACE_HEADROOM)
}

/** Why the UP lane may not write now, or null when it may. */
export function upLaneBlocked(opts: { now: Date; cap: number; publishedToday: number; lastUpAt: number | null }): string | null {
  if (opts.cap <= 0) return 'UP lane is off (UP_DAILY_CAP=0).'
  if (opts.publishedToday >= opts.cap) return `UP daily cap reached (${opts.publishedToday} of ${opts.cap}).`
  const allowed = upAllowedSoFar(opts.now, opts.cap)
  if (opts.publishedToday >= allowed) return `UP pace: ${opts.publishedToday} UP articles today, ${allowed} allowed by now.`
  if (opts.lastUpAt !== null && opts.now.getTime() - opts.lastUpAt < UP_MIN_GAP_MS) return 'A UP article went out less than 60 minutes ago.'
  return null
}

/** Points for a leader's statement, attack, allegation or row: the remarks the owner wants picked because they go viral. */
export const STATEMENT_POINTS = 12
/** Points for a story that three or more trusted reports carry inside the UP window: it is growing fast. */
export const GROWING_POINTS = 8
export const GROWING_MIN_REPORTS = 3

/**
 * Points for a service story: one a reader in UP can act on (a scheme's status or last date, ration, pension, exam or result, school
 * closure, voter list, weather warning). Weekly improvement round, 1 Jan 2027: the UP bulletins that grow fastest open with these,
 * other news sites write a guide for each, and we had two stories on the state's women's scheme and none on how to check it.
 */
export const SERVICE_POINTS = 14
const SERVICE_RE = /\b(yojana|scheme|ration|pension|scholarship|last date|deadline to apply|apply online|application status|registration|admit card|result declared|results? (?:out|declared)|exam (?:date|dates|schedule|postponed)|recruitment|vacanc(?:y|ies)|school(?:s)? (?:closed|shut|timings?|holiday)|winter vacation|voter list|electoral roll|power cut|helpline|e-?kyc|ayushman|free (?:electricity|gas|cylinder|tablet|smartphone)|orange alert|red alert|cold wave|dense fog|traffic (?:advisory|diversion))\b/i

export function isServiceStory(titles: string[]): boolean {
  return !isStatementStory(titles) && titles.some((t) => SERVICE_RE.test(t))
}

/** Writing rules for a service story: what the reader has to do, only as official sources give it. */
export const SERVICE_RULES: string[] = [
  'This is a service story: a reader in Uttar Pradesh should be able to act on it. Near the top say in plain words who it applies to, what changed, from or until when, and what to do.',
  'Where the official document or the reports give steps, write them as a short numbered list, and name the official department or portal. Give a fee, an amount, a date or a helpline number only as the material prints it; where it is not given, leave it out and never guess.',
]

/** Words that mark a remark as controversial or viral in a headline (on top of the plain statement words). */
const CONTROVERSY_RE = /\b(controvers(?:y|ial)|row|backlash|outrage|uproar|viral|remark|remarks|jibe|dig|barb|swipe|slur|apolog(?:y|i[sz]es?)|fir against|notice to|sparks?|triggers?)\b/i

export function isControversialStatement(titles: string[]): boolean {
  return isStatementStory(titles) && titles.some((t) => CONTROVERSY_RE.test(t))
}

export interface UpCandidate {
  story: Story
  score: number
  reasons: string[]
  statement: boolean
}

/**
 * The UP stories to try, best first: the readership score, plus STATEMENT_POINTS for a statement story (twice for one already
 * called a row or controversy), plus GROWING_POINTS for a story carried by GROWING_MIN_REPORTS or more fresh reports. A story whose
 * reports cast a religious group as attackers or victims is left out (`blockReason`).
 */
export function rankUpStories(stories: Story[], now: number, appetite = 1): UpCandidate[] {
  const out: (UpCandidate & { index: number })[] = []
  stories.forEach((story, index) => {
    const titles = story.items.map((i) => i.title)
    const text = `${titles.join(' ')} ${story.lead.summary ?? ''}`
    if (blockReason(text)) return
    const v = viewershipScore({ story, slug: 'uttar-pradesh-news', now, appetite })
    let score = v.score
    const reasons = [...v.reasons]
    const statement = isStatementStory(titles)
    if (statement) {
      const pts = isControversialStatement(titles) ? STATEMENT_POINTS * 2 : STATEMENT_POINTS
      score += pts
      reasons.push(`leader's statement or row +${pts}`)
    }
    if (isServiceStory(titles)) {
      score += SERVICE_POINTS
      reasons.push(`service story +${SERVICE_POINTS}`)
    }
    if (story.publisherCount >= GROWING_MIN_REPORTS) {
      score += GROWING_POINTS
      reasons.push(`${story.publisherCount} reports in the window +${GROWING_POINTS}`)
    }
    out.push({ story, score: Math.round(score * 10) / 10, reasons, statement, index })
  })
  return out.sort((a, b) => b.score - a.score || a.index - b.index).map((c) => ({ story: c.story, score: c.score, reasons: c.reasons, statement: c.statement }))
}

/** Writing rules for a statement story, the same care the X election alerts take (lib/social/xalert.ts). */
export const STATEMENT_RULES: string[] = [
  'This story is about what a person said. Say who said it, in what capacity, when and where, exactly as the reports give it. Make it plain these are their words ("X said ...", "X alleged ...", "X accused Y of ..."). Never state the claim itself as fact.',
  'Quote the remark word for word only as a report prints it; never reconstruct, sharpen or translate it into stronger words. If the reports give it only in paraphrase, paraphrase it too.',
  'Report the remark plainly. Add no judgement of your own ("slammed", "destroyed", "shameful"), do not repeat an abusive word, slur or personal insult even if it was said, and do not repeat an accusation of a crime unless the reports give it as an accusation, and then only as one.',
  'Where the reports carry a reply or denial from the person or party the remark is about, give it. Where they say none was available, say so. Do not speculate about motives.',
]

/** Extra writing rules for one UP story: statement care, and the care rules for communal, sexual-violence, child-victim and suicide stories. */
export function upStoryRules(story: Story): string[] {
  const titles = story.items.map((i) => i.title)
  const text = `${titles.join(' ')} ${story.lead.summary ?? ''}`
  return [...(isStatementStory(titles) ? STATEMENT_RULES : []), ...(isServiceStory(titles) ? SERVICE_RULES : []), ...carePrompt(careKinds(text))]
}
