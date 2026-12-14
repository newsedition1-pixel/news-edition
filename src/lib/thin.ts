import { wordCountOf } from '@/lib/seo'

/**
 * Thin articles (AdSense "Low-value content", 14 Dec 2026). An article whose stored HTML has fewer than
 * `THIN_ARTICLE_WORDS` words (default 400) stays on the site but is `noindex` and left out of the sitemaps,
 * so Google and the AdSense review judge the site by its fuller stories. Set `THIN_ARTICLE_WORDS=0` to turn it off.
 * The page and the sitemap count the same text (the whole stored HTML, tags removed), so they agree.
 */
export const DEFAULT_THIN_WORDS = 400

/** `THIN_ARTICLE_WORDS` from the environment: a whole number 0..2000 (0 = off), else the default. */
export function parseThinWords(raw: string | undefined): number {
  if (raw == null || raw.trim() === '') return DEFAULT_THIN_WORDS
  const n = Number(raw.trim())
  return Number.isInteger(n) && n >= 0 && n <= 2000 ? n : DEFAULT_THIN_WORDS
}

export function thinWordLimit(): number {
  return parseThinWords(process.env.THIN_ARTICLE_WORDS)
}

export function isThinArticle(html: string | null | undefined, limit = thinWordLimit()): boolean {
  return limit > 0 && wordCountOf(html) < limit
}
