/**
 * Article view counting (22 Dec 2026). articles.viewCount existed and was shown on cards, but nothing ever added to it, so the
 * site had no record of which stories its readers open. The article page now sends one beacon per visit (ViewBeacon) to
 * /api/views, which adds one. The counts tell the news automation which categories readers want most
 * (lib/news/viewership.ts). Pure helpers, unit-tested.
 */

/** Crawlers, previews, monitors and headless browsers are not readers. */
const BOT_RE = /bot\b|bot\/|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|lighthouse|pagespeed|pingdom|uptime|monitor|curl\/|wget|python-|axios|node-fetch|go-http|java\/|httpclient|okhttp|scrapy|phantom|puppeteer|playwright|vercel/i

export function isLikelyBot(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? '').trim()
  return ua.length < 20 || BOT_RE.test(ua)
}

/** Article slugs are lower-case words (Latin or Devanagari) joined by hyphens; anything else is not counted. */
export function validSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const slug = raw.trim()
  return /^[\p{Ll}\p{Lo}\p{N}\p{M}]+(?:-[\p{Ll}\p{Lo}\p{N}\p{M}]+)*$/u.test(slug) && slug.length <= 600 ? slug : null
}
