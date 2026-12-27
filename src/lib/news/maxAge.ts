/**
 * Only the latest news becomes an article (owner 21 Dec 2026: "jo News pick kro vo maximum 90 minutes purani honi chahiye ..
 * latest article publish hona chahiye").
 *
 * Before this, the scheduler took any report of the last 48 hours (cluster.ts `buildStories`), and a report whose feed gave no
 * publish time counted as fresh. Now every report an article is written from must have been published by its publisher no more
 * than NEWS_MAX_AGE_MIN minutes ago (default 90), judged by the publisher's own time in its feed (pubDate / published / updated):
 *
 * - at pick time, with a few minutes kept free for writing (`WRITE_MARGIN_MIN`), so a story is still inside the limit when it goes out;
 * - again just before the article is saved, because writing, the fact check and the cover picture take minutes.
 *
 * A report with no publish time, an unreadable one, or one dated in the future (a feed with a wrong time zone) is not trusted as
 * fresh and is left out. Older reports of the same story are dropped from it; the story stays if at least one fresh report is left.
 * Pure functions: no network, no server-only, unit-tested. The X alerts (lib/social) and the admin candidate list keep their own
 * windows; the newsroom videos pick from our own published articles (lib/newsroom/run.ts) and are not changed by this.
 */
import type { Story, StoryItem } from './cluster'

export const NEWS_MAX_AGE_DEFAULT_MIN = 90
export const NEWS_MAX_AGE_MIN_MIN = 30
export const NEWS_MAX_AGE_MAX_MIN = 360
/** Minutes kept free at pick time for writing and checking the article (one attempt takes about two minutes). */
export const WRITE_MARGIN_MIN = 5
/** A feed time this far ahead of our clock is a feed error, not a fresh report. */
export const FUTURE_SLACK_MIN = 10

/** NEWS_MAX_AGE_MIN: minutes, 30-360, default 90. Anything else falls back to the default. */
export function parseMaxAgeMin(raw: string | undefined): number {
  const n = Number((raw ?? '').trim())
  if (!raw || !Number.isFinite(n)) return NEWS_MAX_AGE_DEFAULT_MIN
  return Math.min(NEWS_MAX_AGE_MAX_MIN, Math.max(NEWS_MAX_AGE_MIN_MIN, Math.round(n)))
}

/** Minutes since the publisher published the report, or null when its time is missing, unreadable or in the future. */
export function reportAgeMin(publishedAt: string | null, now: number): number | null {
  if (!publishedAt) return null
  const t = new Date(publishedAt).getTime()
  if (!Number.isFinite(t)) return null
  const ageMin = (now - t) / 60_000
  if (ageMin < -FUTURE_SLACK_MIN) return null
  return Math.max(0, ageMin)
}

export function isWithinMaxAge(item: Pick<StoryItem, 'publishedAt'>, now: number, maxAgeMin: number): boolean {
  const age = reportAgeMin(item.publishedAt, now)
  return age !== null && age <= maxAgeMin
}

/**
 * The story with only its reports that are at most `maxAgeMin` old, or null when none is. Lead, publishers, count and newest
 * time are worked out again from the reports that are left, so the article is written from fresh reports only.
 */
export function onlyFreshReports(story: Story, now: number, maxAgeMin: number): Story | null {
  const items = story.items.filter((i) => isWithinMaxAge(i, now, maxAgeMin))
  if (items.length === 0) return null
  if (items.length === story.items.length) return story
  const keep = new Set(items.map((i) => i.link))
  const lead = items.includes(story.lead) ? story.lead : [...items].sort((a, b) => b.summary.length - a.summary.length)[0]
  const newestAt = items.map((i) => i.publishedAt).filter((d): d is string => !!d).sort().pop() ?? null
  return {
    ...story,
    lead,
    items,
    publishers: story.publishers.filter((p) => keep.has(p.url)),
    publisherCount: items.length,
    newestAt,
  }
}

/** Stories to pick from: fresh reports only, with `WRITE_MARGIN_MIN` kept free for writing. Order is kept. */
export function freshStories(stories: Story[], now: number, maxAgeMin: number): Story[] {
  const pickLimit = Math.max(1, maxAgeMin - WRITE_MARGIN_MIN)
  return stories.map((s) => onlyFreshReports(s, now, pickLimit)).filter((s): s is Story => s !== null)
}

/**
 * Just before saving: the age in minutes of the oldest report the article was written from, and whether it is still inside the
 * limit. Every report must be; a report with no trusted time fails.
 */
export function stillFresh(story: Story, now: number, maxAgeMin: number): { ok: boolean; oldestMin: number | null } {
  let oldest: number | null = null
  for (const i of story.items) {
    const age = reportAgeMin(i.publishedAt, now)
    if (age === null) return { ok: false, oldestMin: null }
    oldest = oldest === null ? age : Math.max(oldest, age)
  }
  return { ok: oldest !== null && oldest <= maxAgeMin, oldestMin: oldest === null ? null : Math.round(oldest) }
}
