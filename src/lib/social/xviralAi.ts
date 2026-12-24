/**
 * A quick AI guess of how likely a fresh story is to spread on Indian social media in the next hours (owner 24 Dec 2026: "jo highest
 * trending / viral hone k chances ho"). It only adds points to the rule-based score (xviral.ts); it never lets a story past the legal
 * guards (xcare.ts), the freshness rules (xflash.ts) or the budget. Pure and unit-tested; the call is in xalertRun.ts.
 */
import type { Message } from './xwriter'

/** At most this many new stories are rated in one run, so a busy news hour cannot run up the bill. */
export const AI_RATINGS_PER_RUN = 8
/** A rating this high lets a story from any desk (entertainment, sports, tech, business) count as breaking. */
export const AI_VIRAL_LANE_RATING = 8

export function viralAiPrompt(story: { titles: string[]; summary?: string }): Message[] {
  return [
    {
      role: 'system',
      content: [
        'You judge breaking news for an Indian news site that posts on X and Facebook.',
        'Rate from 0 to 10 how likely this just-published story is to be widely shared and talked about on Indian social media in the next few hours.',
        '10: everyone in India will talk about it (a top star or leader, a shock result, a national event). 5: a normal news day story. 0: of interest to almost no one.',
        'Judge only the reach and interest of the event, not whether it is good or bad news. Use only the text given.',
        'Return JSON: {"rating": number}.',
      ].join('\n'),
    },
    { role: 'user', content: `Headlines:\n${story.titles.slice(0, 4).map((t) => `- ${t}`).join('\n')}${story.summary ? `\nSummary: ${story.summary.slice(0, 300)}` : ''}` },
  ]
}

/** The rating in an answer, 0-10, or null. */
export function parseViralRating(raw: string | null): number | null {
  if (!raw) return null
  try {
    const v = (JSON.parse(raw) as { rating?: unknown }).rating
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
    return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n) : null
  } catch {
    return null
  }
}

/** Points on the viral score for a rating (0 to 20). */
export function ratingPoints(rating: number | null): number {
  if (rating === null) return 0
  if (rating >= 9) return 20
  if (rating >= 8) return 16
  if (rating >= 7) return 12
  if (rating >= 6) return 8
  if (rating >= 5) return 4
  return 0
}
