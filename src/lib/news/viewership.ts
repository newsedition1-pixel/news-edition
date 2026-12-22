/**
 * Which fresh story to write next: the one most people are likely to read (owner, 22 Dec 2026: "Article vo choose kro jo jyada
 * jyada viewership de").
 *
 * Until now the scheduled run took the category that had waited longest and wrote that category's best story, so a minor
 * entertainment item could go out while a story the whole country was searching for waited its turn. Now every fresh story gets
 * an expected-readership score, and the run writes the highest first. The score adds up three signals:
 *   - reader reach (0-100): the same rule of thumb that picks X alerts (lib/social/xviral.ts): how many trusted publishers carry
 *     it and how fast, how grave it is, whether it reaches a national or world audience; process news, verbal spats and small
 *     local incidents lose points;
 *   - search demand: a story that matches a Google Trends term gets 10 points, up to 25 for terms with a million searches, and
 *     +5 for each further country where the term is trending (max +10). Trends are read for India and the largest English-reading
 *     countries (publishers.ts TREND_GEOS), because the site's readers are global (owner, 22 Dec 2026);
 *   - global audience: the X alert rule takes 10 points off a foreign story with no India angle; for the site, whose readers are
 *     global, those points are given back;
 *   - the site's own readers: the average views per article of each category on newsedition.in (articles.viewCount, counted by
 *     /api/views since this change) scale the score from 0.7x to 1.5x once a category has enough data. Until then it is 1x.
 * Two guards keep the site balanced: a category with no article in 24 hours gets a bonus (every category still gets one a
 * day), and the category of the last article gets a small penalty (no three cricket stories in a row).
 * The freshness window (NEWS_MAX_AGE_MIN) and every other check stay as they were. Pure and unit-tested.
 */
import { viralScore } from '../social/xviral'
import type { Story } from './cluster'

/** Points for a Trends match at 1,000 searches or with no volume given; +5 for every tenfold more, up to TREND_MAX. */
export const TREND_BASE = 10
export const TREND_MAX = 25
/** Extra points for each further country where the term is trending, and their ceiling. */
export const TREND_PER_GEO = 5
export const TREND_GEO_MAX = 10
/** The X alert rule's penalty for a foreign story with no India angle, given back for the site's global readers. */
export const NO_INDIA_ANGLE_POINTS = 10
/** Bonus for a category that has had no article in 24 hours. */
export const OVERDUE_BONUS = 15
/** Penalty for the category of the most recent AI article. */
export const REPEAT_PENALTY = 10
export const APPETITE_MIN = 0.7
export const APPETITE_MAX = 1.5
/** A category needs this many counted articles, and the site this many views in all, before its own numbers are used. */
export const APPETITE_MIN_ARTICLES = 5
export const APPETITE_MIN_TOTAL_VIEWS = 300

export function trendPoints(trendMatch: string | null, traffic: number | undefined, geos: string[] = []): number {
  if (!trendMatch) return 0
  const t = traffic && traffic > 1000 ? traffic : 1000
  const volume = Math.min(TREND_MAX, Math.round(TREND_BASE + 5 * Math.log10(t / 1000)))
  return volume + Math.min(TREND_GEO_MAX, Math.max(0, geos.length - 1) * TREND_PER_GEO)
}

export interface CategoryViews {
  slug: string
  /** Counted articles (published long enough ago to have been read). */
  articles: number
  views: number
}

/**
 * Per category, how much better or worse its articles are read than the site's average, as a multiplier from APPETITE_MIN to
 * APPETITE_MAX. A category with too little data, or a site with too few views in all, gets 1.
 */
export function appetiteFromViews(rows: CategoryViews[]): Record<string, number> {
  const out: Record<string, number> = {}
  const totalViews = rows.reduce((n, r) => n + r.views, 0)
  const totalArticles = rows.reduce((n, r) => n + r.articles, 0)
  for (const r of rows) out[r.slug] = 1
  if (totalViews < APPETITE_MIN_TOTAL_VIEWS || totalArticles === 0) return out
  const siteAvg = totalViews / totalArticles
  for (const r of rows) {
    if (r.articles < APPETITE_MIN_ARTICLES) continue
    const ratio = r.views / r.articles / siteAvg
    out[r.slug] = Math.round(Math.min(APPETITE_MAX, Math.max(APPETITE_MIN, ratio)) * 100) / 100
  }
  return out
}

export interface ViewershipInput {
  story: Story
  slug: string
  now: number
  /** Multiplier from appetiteFromViews; 1 when unknown. */
  appetite?: number
  /** The category has had no article in 24 hours. */
  overdue?: boolean
  /** The most recent AI article was in this category. */
  lastCategory?: boolean
}

export interface ViewershipScore {
  score: number
  reasons: string[]
}

export function viewershipScore(input: ViewershipInput): ViewershipScore {
  const { story } = input
  const reach = viralScore({
    titles: story.items.map((i) => i.title),
    summary: story.lead.summary,
    publisherCount: story.publisherCount,
    times: story.items.map((i) => i.publishedAt),
    now: input.now,
  })
  const reasons = [`reach ${reach.score}`]
  let score = reach.score
  if (reach.reasons.some((r) => r.startsWith('foreign, small, no India angle'))) {
    score += NO_INDIA_ANGLE_POINTS
    reasons.push(`global readers: no India-only penalty +${NO_INDIA_ANGLE_POINTS}`)
  }
  const geos = story.trendGeos ?? []
  const trend = trendPoints(story.trendMatch, story.trendTraffic, geos)
  if (trend) {
    score += trend
    reasons.push(`searched "${story.trendMatch}"${story.trendTraffic ? ` (${story.trendTraffic.toLocaleString('en-IN')}+)` : ''}${geos.length ? ` in ${geos.join('/')}` : ''} +${trend}`)
  }
  const appetite = input.appetite ?? 1
  if (appetite !== 1) {
    score *= appetite
    reasons.push(`${input.slug} readers x${appetite}`)
  }
  if (input.overdue) {
    score += OVERDUE_BONUS
    reasons.push(`no ${input.slug} article in 24 h +${OVERDUE_BONUS}`)
  }
  if (input.lastCategory) {
    score -= REPEAT_PENALTY
    reasons.push(`last article was ${input.slug} -${REPEAT_PENALTY}`)
  }
  return { score: Math.round(score * 10) / 10, reasons }
}

export interface Candidate {
  story: Story
  slug: string
  score: number
  reasons: string[]
}

/**
 * Every (story, category) pair the run may write, highest expected readership first. A story is offered under its own category.
 * It is offered under a category it fits second best (`alternatives`) only when that category is overdue and has no fresh story
 * of its own, as the old rotation did (first live run, 22 Dec 2026: with the overdue bonus a West Bank raid ranked under Business,
 * ahead of its own World desk). Each story appears once, under whichever of those scores higher. Ties keep the discovery order.
 */
export function rankCandidates(opts: {
  stories: Story[]
  slugOf: Map<Story, string>
  alternatives: Map<Story, string[]>
  usable: Set<string>
  overdue: Set<string>
  appetite: Record<string, number>
  lastSlug: string | null
  now: number
}): Candidate[] {
  const out: (Candidate & { index: number })[] = []
  const withOwn = new Set(opts.stories.map((s) => opts.slugOf.get(s)).filter((s): s is string => !!s))
  opts.stories.forEach((story, index) => {
    const own = opts.slugOf.get(story)
    const slugs = [own, ...(opts.alternatives.get(story) ?? []).filter((s) => opts.overdue.has(s) && !withOwn.has(s))].filter(
      (s, i, all): s is string => !!s && opts.usable.has(s) && all.indexOf(s) === i
    )
    let best: (Candidate & { index: number }) | null = null
    for (const slug of slugs) {
      const v = viewershipScore({
        story,
        slug,
        now: opts.now,
        appetite: opts.appetite[slug] ?? 1,
        overdue: opts.overdue.has(slug),
        lastCategory: opts.lastSlug === slug,
      })
      if (!best || v.score > best.score) best = { story, slug, score: v.score, reasons: v.reasons, index }
    }
    if (best) out.push(best)
  })
  return out.sort((a, b) => b.score - a.score || a.index - b.index).map((c) => ({ story: c.story, slug: c.slug, score: c.score, reasons: c.reasons }))
}
