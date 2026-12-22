/**
 * The state-election lane for X alerts (owner decision 22 Dec 2026: "jo bhi breaking / update news hogi vo sirf hindi me post hogi",
 * for the coming assembly elections in Uttar Pradesh, Punjab, Uttarakhand, Goa and Manipur; "agr jaroorat ho to post limit badha bhi
 * dena; lakin dhyaan rhe ki breaking jaldi se jaldi ho").
 *
 *   - A story about the election in one of these five states is alerted in HINDI only, never in English (`alertLanguageOf`).
 *   - Election news rarely uses the strict breaking words (killed, blast ...), so a fresh election update counts too: results, leads,
 *     poll dates, phases, candidate lists, defections, seat-sharing, exit polls (`isElectionUpdate`). Freshness, the score bar
 *     (`X_VIRAL_MIN_SCORE`), the sensitive-story guards and the one-alert-per-story rule stay exactly as for every other alert.
 *   - Election alerts have their own budget (`X_ELECTION_DAILY_CAP`, `X_ELECTION_HOURLY_CAP`), so they never use up, or wait for, the
 *     ordinary alert budget, and the evening reserve does not hold them. A story in the lane gets `ELECTION_POINTS` on its score.
 *   - `X_ALERT_HINDI_ELECTIONS=off` switches the whole lane off (election stories are then ordinary English alerts again).
 * Pure and unit-tested.
 */
import type { Story } from '../news/cluster'

export type AlertLang = 'en' | 'hi'

/** The five states (English and Hindi names, and the capitals that election headlines use). */
const STATE_WORDS_RE = /\b(uttar pradesh|punjab|uttarakhand|goa|manipur|lucknow|dehradun|panaji|imphal)\b|उत्तर प्रदेश|यूपी|पंजाब|उत्तराखंड|उत्तराखण्ड|गोवा|मणिपुर|लखनऊ|देहरादून/i
/** "UP" and "U.P." in capitals only, so the word "up" never counts. */
const UP_RE = /(?<![A-Za-z.])(?:UP|U\.P\.)(?![A-Za-z])/
/** "Five states" go to the polls together: a story about all of them names no single state in its headline. */
const FIVE_STATES_RE = /\b(five|5|five poll-bound|poll-bound) states\b|पांच राज्य|पाँच राज्य/i
/** Pakistan has a Punjab too: its elections are not ours. */
const PAKISTAN_RE = /\b(pakistan|pakistani|lahore|rawalpindi|maryam nawaz|pml-?n|imran khan)\b/i

/** Words that make a story about an election (not just about the state). */
const ELECTION_RE =
  /\b(elections?|electoral|polls?|polling|poll-bound|vot(?:e|es|ed|ing|ers?)|assembly (?:polls|elections?)|vidhan sabha|chunav|candidates?|nominations?|manifesto|election campaign|poll campaign|campaign trail|campaigning|election commission|eci|model code|evms?|exit polls?|counting|constituenc(?:y|ies)|seat-sharing|seat sharing|bypolls?|by-elections?|ticket distribution)\b|चुनाव|मतदान|वोट|विधानसभा|प्रत्याशी|उम्मीदवार|नामांकन|घोषणापत्र|मतगणना|एग्जिट पोल|आचार संहिता|चुनाव आयोग/i

/** A fresh turn in an election race: the update an election follower wants at once. */
const ELECTION_UPDATE_RE =
  /\b(results?|wins?|won|winning|leads?|leading|trails?|trailing|landslide|majority|counting|sworn in|oath|schedule|dates? announced|announces? (?:poll|election)|phases?|polling (?:begins|ends|underway|concludes|starts)|voting (?:begins|ends|underway|concludes|starts|today)|votes? today|turnout|candidates? list|list of (?:\d+ )?candidates|releases? (?:its |the )?(?:first |second |third |final )?list|first list|second list|names? candidates?|fields?|files? nomination|nominations? (?:filed|rejected)|manifesto|seat-sharing|seat sharing|alliance|ties? up|joins?|joined|quits?|resigns?|resignation|defects?|switches to|ticket|denied ticket|cm face|chief ministerial (?:face|candidate)|exit polls?|evms?|model code|re-?poll|repolling|countermanded|disqualified|clean sweep|hung assembly)\b|नतीजे|परिणाम|जीत|बढ़त|मतगणना|शपथ|तारीख|चरण|मतदान|सूची|नामांकन|गठबंधन|इस्तीफा|शामिल|एग्जिट पोल/i

/** Is the lane switched on? On unless `X_ALERT_HINDI_ELECTIONS=off`. */
export function hindiElectionsOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

/** A story about the election in Uttar Pradesh, Punjab, Uttarakhand, Goa or Manipur. */
export function isStateElectionText(text: string): boolean {
  if (!ELECTION_RE.test(text)) return false
  const state = STATE_WORDS_RE.test(text) || UP_RE.test(text) || FIVE_STATES_RE.test(text)
  if (!state) return false
  // Pakistan's Punjab: only when no other of the five states (or "UP") is named.
  if (PAKISTAN_RE.test(text)) {
    const others = (text.match(new RegExp(STATE_WORDS_RE.source, 'gi')) ?? []).filter((w) => !/^(punjab|पंजाब)$/i.test(w))
    if (!others.length && !UP_RE.test(text) && !FIVE_STATES_RE.test(text)) return false
  }
  return true
}

/** The language an alert about this story goes out in: Hindi for the five-state elections (when the lane is on), English otherwise. */
export function alertLanguageOf(text: string, raw: string | undefined = process.env.X_ALERT_HINDI_ELECTIONS): AlertLang {
  return hindiElectionsOn(raw) && isStateElectionText(text) ? 'hi' : 'en'
}

/** An election headline that reports a fresh turn (results, poll dates, candidate list, defection ...). */
export function isElectionUpdate(titles: string[]): boolean {
  return titles.some((t) => ELECTION_UPDATE_RE.test(t))
}

const storyTitles = (s: Story) => [s.lead.title, ...s.items.map((i) => i.title).filter((t) => t !== s.lead.title)]
const storyText = (s: Story) => [...storyTitles(s), s.lead.summary].join(' . ')

/** The story belongs to the election lane: about the five-state elections, and its headline reports a fresh update. */
export function isElectionUpdateStory(story: Story): boolean {
  return isStateElectionText(storyText(story)) && isElectionUpdate(storyTitles(story))
}

/**
 * The election stories of a discovery run that may be alerted: fresh (newest report within `maxAgeHours`), carried by enough trusted
 * publishers, not an explainer, and an election update. The same filters as `breakingCandidates` except the urgent-word test.
 */
export function electionCandidates(stories: Story[], now: number, minPublishers: number, maxAgeHours: number): Story[] {
  return stories.filter((s) => {
    if (s.publisherCount < minPublishers || s.isExplainer || !s.newestAt) return false
    const age = now - new Date(s.newestAt).getTime()
    if (!Number.isFinite(age) || age > maxAgeHours * 3_600_000) return false
    return isElectionUpdateStory(s)
  })
}

// ── the lane's own budget ───────────────────────────────────────────────────

/** Points an election-lane story gets on its viral score (an election update rarely has deaths or disasters to score with). */
export const ELECTION_POINTS = 15

/** Election alerts in one IST day (`X_ELECTION_DAILY_CAP`, 0-40, default 20; 0 = none), on top of the ordinary alert budget. */
export const ELECTION_DAILY_CAP_DEFAULT = 20
export const ELECTION_DAILY_CAP_MAX = 40
/** Election alerts in any 60 minutes (`X_ELECTION_HOURLY_CAP`, 1-15, default 6): a counting day moves fast. */
export const ELECTION_HOURLY_CAP_DEFAULT = 6
export const ELECTION_HOURLY_CAP_MAX = 15
/** Election alerts in one run (every 2 minutes), apart from the ordinary `ALERTS_PER_RUN`. */
export const ELECTION_ALERTS_PER_RUN = 3

function capOf(raw: string | undefined, def: number, min: number, max: number): number {
  const text = (raw ?? '').trim()
  if (text === '') return def
  const n = Number(text)
  return Number.isInteger(n) && n >= min && n <= max ? n : def
}

export const electionDailyCap = (raw: string | undefined) => capOf(raw, ELECTION_DAILY_CAP_DEFAULT, 0, ELECTION_DAILY_CAP_MAX)
export const electionHourlyCap = (raw: string | undefined) => capOf(raw, ELECTION_HOURLY_CAP_DEFAULT, 1, ELECTION_HOURLY_CAP_MAX)

/** May one more election alert go out now? Only the lane's own daily and hourly caps; no evening reserve. */
export function electionBudgetAllows(b: { sentToday: number; sentLastHour: number; dailyCap: number; hourlyCap: number }): { ok: true } | { ok: false; reason: string } {
  if (b.sentToday >= b.dailyCap) return { ok: false, reason: `election daily cap reached (${b.sentToday}/${b.dailyCap})` }
  if (b.sentLastHour >= b.hourlyCap) return { ok: false, reason: `election hourly cap reached (${b.sentLastHour} in the last hour)` }
  return { ok: true }
}
