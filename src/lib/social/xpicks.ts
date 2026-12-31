/**
 * Fewer and better breaking alerts on X (owner 31 Dec 2026: "Tumko CEO banaya hai tum dekho kaise growth krna hai"). X analytics, 683
 * posts of 4 to 31 Dec 2026: with 17 to 20 posts a day a post was seen 32 to 81 times (middle value of the day), with 31 to 55 posts 18
 * to 40 times, and the day's total mostly stayed at 1.3-1.7K. X says the same of its ranking: each further post of an author is multiplied by
 * a falling factor. Three changes, for the alerts only:
 *
 * 1. No "trending" points. The Google Trends match gave 20 to 30 points, and for a trend in an Indian script it was often false: the
 *    match falls back to the trend's news headlines, whose only Latin word may be "2026" (a Tamil trend for "employee" went to a story
 *    about steel imports). Nine alerts with an Indian-script match on 28 to 30 Dec were seen 15 times (middle value; all English alerts of those days: 34).
 *    X's automation rules also forbid posting automatically about trending topics. The viral lane then needs 3+ publishers within 30
 *    minutes; a trend alone no longer opens it.
 * 2. Ordinary English alerts: 8 a day instead of 12. The kinds that readers open (xreach.ts) may still use the places up to
 *    X_ALERT_DAILY_CAP, and the Hindi election lane keeps its own limits.
 * 3. One event, one alert, also inside one run: "Pranav V won the World Rapid Championship" went out twice in the same minute on 28 Dec,
 *    because the check against earlier alerts ran before the first of the two was sent.
 *
 * The alerts are as fast as before. X_PICKS=off undoes all three. Pure and unit-tested.
 */
import type { Story } from '@/lib/news/cluster'
import { quickSources, trendPoints, VIRAL_LANE_QUICK_SOURCES } from './xtrend'

export const PICKS_ALERT_CAP = 8

type Env = Record<string, string | undefined>

export function picksOn(env: Env): boolean {
  return (env.X_PICKS ?? '').trim().toLowerCase() !== 'off'
}

/** Ordinary English alerts a day. A number set by hand in X_ORIGINAL_ALERT_CAP wins. */
export function picksAlertCap(cap: number, env: Env): number {
  if (!picksOn(env) || /^\d+$/.test((env.X_ORIGINAL_ALERT_CAP ?? '').trim())) return cap
  return Math.min(cap, PICKS_ALERT_CAP)
}

/** The trend points of a story: none while the picks are on. */
export function picksTrend(story: Pick<Story, 'trendMatch' | 'trendGeos' | 'trendTraffic'>, on: boolean): { points: number; reason: string | null } {
  return on ? { points: 0, reason: null } : trendPoints(story)
}

/** The viral lane without the stories that only a trend match let in. */
export function picksViralLane<S extends Pick<Story, 'items'>>(stories: S[], on: boolean): S[] {
  return on ? stories.filter((s) => quickSources(s) >= VIRAL_LANE_QUICK_SOURCES) : stories
}
