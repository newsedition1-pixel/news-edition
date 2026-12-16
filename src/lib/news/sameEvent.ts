/**
 * Same-event check before an article is written (16 Dec 2026, "Fix repeated and misfiled stories").
 *
 * `findSameStory` (dedupe.ts) compares words. It cannot see that "IndiGo outage triggers mass flight cancellations
 * and chaos at airports" (14 Dec, 07:02 UTC, India) and "IndiGo cancelled flights disrupt travel for thousands after
 * Microsoft Azure outage" (09:02 UTC, Technology) are one event: a second report brings new words (the cause, a
 * higher count), and the share of words in common stays under the threshold. Lowering the threshold would also
 * block real pairs such as the November retail (CPI) and wholesale (WPI) inflation stories of the same day.
 *
 * So the words only pick candidates here (loosely), and a short model call decides whether the new story is the same
 * event as one of our recent articles. Pure functions in this file: candidates, prompt, parsing and the decision.
 * The model call is in lib/ai/sameEvent.ts, the database read and the wiring in sameEventDb.ts.
 */
import { distinctiveTokens } from './dedupe'

/** Our articles of this window are compared (the same window as `findSameStory`). */
export const SAME_EVENT_WINDOW_MS = 48 * 60 * 60 * 1000
/** Inside this window even a story with a new development is a repeat: the earlier article is still the news. */
export const REPEAT_WINDOW_MS = 12 * 60 * 60 * 1000
/** At most this many of our articles go to the model. */
export const MAX_CANDIDATES = 3
/** A candidate shares at least this many distinctive words with the story's headlines... */
export const MIN_SHARED_WORDS = 2

export interface RecentOwn {
  slug: string
  title: string
  excerpt: string | null
  tags: string[] | null
  createdAt: Date
}

export interface StoryForCheck {
  /** Every publisher headline of the story cluster. */
  titles: string[]
  /** The lead report's feed summary, if any. */
  summary?: string | null
}

/**
 * Our recent articles that could be the same event: at least `MIN_SHARED_WORDS` distinctive words (as word bases)
 * shared between the story's headlines and our headline + excerpt + tags, and at least one of them in our headline.
 * Loose on purpose: the model decides. Most shared words first, at most `MAX_CANDIDATES`.
 */
export function sameEventCandidates(story: StoryForCheck, recent: RecentOwn[], now: number): RecentOwn[] {
  const storyWords = new Set(distinctiveTokens(story.titles.join(' ')))
  if (storyWords.size === 0) return []
  return recent
    .filter((own) => now - own.createdAt.getTime() <= SAME_EVENT_WINDOW_MS)
    .map((own) => {
      const ownTitle = new Set(distinctiveTokens(own.title))
      const ownAll = new Set(distinctiveTokens([own.title, own.excerpt ?? '', ...(own.tags ?? [])].join(' ')))
      const shared = [...storyWords].filter((w) => ownAll.has(w))
      const inTitle = shared.some((w) => ownTitle.has(w))
      return { own, shared: shared.length, inTitle }
    })
    .filter((x) => x.shared >= MIN_SHARED_WORDS && x.inTitle)
    .sort((a, b) => b.shared - a.shared || b.own.createdAt.getTime() - a.own.createdAt.getTime())
    .slice(0, MAX_CANDIDATES)
    .map((x) => x.own)
}

export function buildSameEventSystemPrompt(): string {
  return [
    'You check whether a news story has already been published on a news website.',
    'You get the headlines of a NEW story from several publishers, and a numbered list of articles the website published recently.',
    'Decide for the new story:',
    '- "same": it reports the same event as one of the listed articles (the same incident, announcement, data release, verdict, match or statement), even if the wording, the angle or some figures differ.',
    '- "development": it is the same event, but the reports carry a major new development since that article (for example a much higher death toll, an arrest, an official decision, a result).',
    '- "different": it is a different event, even if it involves the same people, company, place or topic (for example retail inflation and wholesale inflation are two different data releases).',
    'Answer with JSON only: {"verdict":"same"|"development"|"different","article":<number of the listed article, or 0>,"reason":"<one short sentence>"}',
  ].join('\n')
}

export function buildSameEventUserPrompt(story: StoryForCheck, candidates: RecentOwn[], now: number): string {
  const lines = ['NEW STORY - publisher headlines:', ...story.titles.slice(0, 6).map((t) => `- ${t}`)]
  if (story.summary) lines.push(`Summary: ${story.summary.slice(0, 400)}`)
  lines.push('', 'PUBLISHED ON THE WEBSITE:')
  candidates.forEach((c, i) => {
    const hours = Math.max(0, Math.round((now - c.createdAt.getTime()) / 3_600_000))
    lines.push(`${i + 1}. (${hours} h ago) ${c.title}`)
    if (c.excerpt) lines.push(`   ${c.excerpt.slice(0, 300)}`)
  })
  return lines.join('\n')
}

export type SameEventVerdict = 'same' | 'development' | 'different'

export interface SameEventAnswer {
  verdict: SameEventVerdict
  /** 0-based index into the candidates, or -1. */
  index: number
  reason: string
}

/** Reads the model's JSON. Anything malformed is null, and null never blocks a story. */
export function parseSameEventJson(raw: string, candidateCount: number): SameEventAnswer | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const d = data as { verdict?: unknown; article?: unknown; reason?: unknown }
  const verdict = d.verdict
  if (verdict !== 'same' && verdict !== 'development' && verdict !== 'different') return null
  const n = typeof d.article === 'number' ? d.article : Number(d.article)
  const index = Number.isInteger(n) && n >= 1 && n <= candidateCount ? n - 1 : -1
  // "same" or "development" without a valid article number cannot be acted on.
  if (verdict !== 'different' && index < 0) return null
  return { verdict, index, reason: typeof d.reason === 'string' ? d.reason.slice(0, 200) : '' }
}

/**
 * The earlier article this story repeats, or null. "same" is always a repeat. "development" is a repeat while the
 * earlier article is younger than `REPEAT_WINDOW_MS`; after that a real new development may get its own article.
 */
export function repeatedArticle(answer: SameEventAnswer | null, candidates: RecentOwn[], now: number): RecentOwn | null {
  if (!answer || answer.verdict === 'different') return null
  const earlier = candidates[answer.index]
  if (!earlier) return null
  if (answer.verdict === 'same') return earlier
  return now - earlier.createdAt.getTime() < REPEAT_WINDOW_MS ? earlier : null
}
