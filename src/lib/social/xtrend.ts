/**
 * Breaking stories that India is talking about, from any desk (owner 24 Dec 2026: "breaking content aisa pick kiya krna jo highest
 * trending / viral hone k chances ho catogery koi bhi like entertainment, politics, election breaking world news breaking etc").
 *
 * Two additions to the rule-based score (xviral.ts), both only points or an extra way in; the freshness rules (xflash.ts), the legal
 * guards (xcare.ts), the score bar and the budget stay as they are:
 *   - Google Trends: a story whose subject India is searching for right now (the Trends feed is already read with the news feeds,
 *     lib/news/feeds.ts, and matched to each story as `trendMatch`) gets 20 to 30 points by search volume; trending only abroad, 10;
 *   - the viral lane: a story that does not have the strict breaking words (lib/news/realBreaking.ts), such as a film star's news, a
 *     sports upset or a big tech launch, may still be alerted when it is trending in India or 3+ trusted publishers carried it within
 *     30 minutes. It then needs the same score as any other alert.
 * AI viral rating points are added in xalertRun.ts (xviralAi.ts). Pure and unit-tested.
 */
import type { Story } from '@/lib/news/cluster'
import type { ViralScore } from './xviral'

export const VIRAL_LANE_QUICK_SOURCES = 3
export const VIRAL_LANE_QUICK_MINUTES = 30

/** Is the story's matched trend searched for in India (a match with no country list is the India feed's)? */
export function trendingInIndia(story: Pick<Story, 'trendMatch' | 'trendGeos'>): boolean {
  if (!story.trendMatch) return false
  return !story.trendGeos?.length || story.trendGeos.includes('IN')
}

/** Points for a trending story: India 20 (any volume), 25 (10K+ searches), 30 (100K+); trending only abroad 10. */
export function trendPoints(story: Pick<Story, 'trendMatch' | 'trendGeos' | 'trendTraffic'>): { points: number; reason: string | null } {
  if (!story.trendMatch) return { points: 0, reason: null }
  if (!trendingInIndia(story)) return { points: 10, reason: `trending abroad ("${story.trendMatch}") +10` }
  const traffic = story.trendTraffic ?? 0
  const points = traffic >= 100_000 ? 30 : traffic >= 10_000 ? 25 : 20
  return { points, reason: `trending in India ("${story.trendMatch}"${traffic ? `, ${traffic >= 1000 ? `${Math.round(traffic / 1000)}K` : traffic}+ searches` : ''}) +${points}` }
}

/** How many publishers carried the story within `minutes` of its first report. */
export function quickSources(story: Pick<Story, 'items'>, minutes = VIRAL_LANE_QUICK_MINUTES): number {
  const times = story.items
    .map((i) => (i.publishedAt ? new Date(i.publishedAt).getTime() : NaN))
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  if (!times.length) return 0
  const keys = new Set(story.items.filter((i) => i.publishedAt && new Date(i.publishedAt).getTime() - times[0] <= minutes * 60_000).map((i) => i.publisherKey))
  return keys.size
}

/**
 * The viral lane: fresh stories without the strict breaking words that India is talking about. `exclude` holds the ids already taken
 * by the breaking and election lanes.
 */
export function viralLaneCandidates(stories: Story[], now: number, minPublishers: number, maxAgeHours: number, exclude: Set<string>): Story[] {
  return stories.filter((s) => {
    if (exclude.has(s.id) || s.isExplainer || !s.newestAt || s.publisherCount < minPublishers) return false
    const age = now - new Date(s.newestAt).getTime()
    if (!Number.isFinite(age) || age > maxAgeHours * 3_600_000) return false
    return trendingInIndia(s) || quickSources(s) >= VIRAL_LANE_QUICK_SOURCES
  })
}

/** The score with the trend points and the AI rating points added (capped at 100). */
export function withViralSignals(score: ViralScore, trend: { points: number; reason: string | null }, ai: { points: number; rating: number | null }): ViralScore {
  const reasons = [...score.reasons]
  let total = score.score
  if (trend.points && trend.reason) {
    total += trend.points
    reasons.push(trend.reason)
  }
  if (ai.points) {
    total += ai.points
    reasons.push(`AI viral rating ${ai.rating}/10 +${ai.points}`)
  }
  return { score: Math.max(0, Math.min(100, total)), reasons }
}
