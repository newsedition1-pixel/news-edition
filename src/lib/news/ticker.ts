/**
 * What the home page's breaking ticker shows (owner request, 23 Dec 2026: the ticker was showing breaking news that was days old;
 * fresh breaking news belongs in the ticker, feature stories in the feature slot). Pure and unit-tested; the rows come from
 * `tickerDb.ts`.
 *
 * Two sources, both fresh only:
 *   1. The breaking alerts the site's X account sent (settings rows `xAlert:*`, see social/xalert.ts) in the last
 *      `TICKER_ALERT_HOURS`. These are the fastest flashes the site has. When our own article on the same story is out, the item
 *      links to it; until then it links to the post on X.
 *   2. Our own articles flagged breaking, published in the last `BREAKING_HOURS` (the same window after which the flag is taken off).
 *      An explainer or analysis headline ("Why ...", "... explained", "key details") is never breaking, whoever flagged it.
 *
 * Nothing older ever shows: when nothing is fresh the ticker is hidden instead of repeating old news.
 */
import { findSameStory } from './dedupe'
import { BREAKING_HOURS, isFeatureHeadline } from './placement'

const HOUR = 3_600_000

/** An X alert stays in the ticker this long. */
export const TICKER_ALERT_HOURS = 3
/** Items shown at most. */
export const TICKER_MAX_ITEMS = 8
/** Our article on an alert's story must be out within this long of the alert for the alert to link to it. */
export const TICKER_LINK_HOURS = 12

export interface TickerAlert {
  at: string
  status: string
  dry: boolean
  lang?: string
  text?: string
  tweetId?: string
  titles: string[]
}

export interface TickerArticle {
  id: number
  title: string
  slug: string
  excerpt: string | null
  tags: string[] | null
  isBreaking: boolean
  publishedAt: Date | null
}

export interface TickerItem {
  key: string
  text: string
  href: string
  /** The link leaves the site (a post on X). */
  external: boolean
  at: Date
}

/** The fact line of an alert post: no "BREAKING:" prefix, no hashtags, no helpline line. */
export function alertLineOf(text: string): string {
  const first = text.split(/\n\s*\n/)[0] ?? ''
  return first.replace(/^\s*(BREAKING|ब्रेकिंग)\s*:\s*/i, '').replace(/\s+/g, ' ').trim()
}

/** A breaking flag still counts: set, and the article is less than `BREAKING_HOURS` old. */
export function isFreshBreaking(a: { isBreaking: boolean; publishedAt: Date | string | null }, now = new Date()): boolean {
  if (!a.isBreaking || !a.publishedAt) return false
  const t = new Date(a.publishedAt).getTime()
  return Number.isFinite(t) && t <= now.getTime() + 5 * 60_000 && now.getTime() - t < BREAKING_HOURS * HOUR
}

export function buildTicker(input: { alerts: TickerAlert[]; articles: TickerArticle[]; now?: Date }): TickerItem[] {
  const now = input.now ?? new Date()
  const items: TickerItem[] = []
  const usedArticles = new Set<number>()
  const recentArticles = input.articles.filter((a) => a.publishedAt && now.getTime() - new Date(a.publishedAt).getTime() < TICKER_LINK_HOURS * HOUR)

  const alerts = input.alerts
    .filter((r) => !r.dry && r.status === 'sent' && !!r.text)
    // The site is in English: a Hindi-only alert (the state-election lane) stays on X.
    .filter((r) => (r.lang ?? 'en') === 'en')
    .filter((r) => {
      const t = new Date(r.at).getTime()
      return Number.isFinite(t) && now.getTime() - t < TICKER_ALERT_HOURS * HOUR && t <= now.getTime() + 5 * 60_000
    })
    .sort((a, b) => b.at.localeCompare(a.at))

  for (const r of alerts) {
    const line = alertLineOf(r.text ?? '')
    if (line.length < 20) continue
    const at = new Date(r.at)
    const pool = recentArticles.filter((a) => !usedArticles.has(a.id) && new Date(a.publishedAt as Date).getTime() >= at.getTime() - TICKER_LINK_HOURS * HOUR)
    const match = findSameStory({ titles: [...r.titles, line] }, pool)
    const own = match ? pool.find((a) => a === match) ?? null : null
    if (own) {
      usedArticles.add(own.id)
      items.push({ key: `a${own.id}`, text: line, href: `/article/${own.slug}`, external: false, at })
    } else if (r.tweetId && /^\d+$/.test(r.tweetId)) {
      items.push({ key: `x${r.tweetId}`, text: line, href: `https://x.com/i/web/status/${r.tweetId}`, external: true, at })
    }
  }

  for (const a of input.articles) {
    if (usedArticles.has(a.id) || !isFreshBreaking(a, now) || isFeatureHeadline(a.title)) continue
    // Already in the ticker through its X alert under another headline?
    if (items.some((it) => findSameStory({ titles: [it.text] }, [a]))) continue
    usedArticles.add(a.id)
    items.push({ key: `a${a.id}`, text: a.title, href: `/article/${a.slug}`, external: false, at: new Date(a.publishedAt as Date) })
  }

  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, TICKER_MAX_ITEMS)
}
