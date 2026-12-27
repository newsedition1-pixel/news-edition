/**
 * Which article fills the home page's feature slot (owner request, 23 Dec 2026: feature stories go to the feature slot, and the slot
 * must not keep an old story). Pure and unit-tested.
 *
 *   1. The newest article flagged featured (placement.ts) in the last `HERO_HOURS`.
 *   2. If none is that fresh: the best feature-worthy article of the last `HERO_HOURS`: a real photo (not an AI illustration), a full
 *      article, not a fresh breaking flash (those are in the ticker). Explainer and analysis headlines come first, then the newest.
 *   3. If there is none of those either: the newest featured article, however old (the slot is never left empty).
 */
import { isFeatureHeadline } from './placement'
import { isFreshBreaking } from './ticker'

const HOUR = 3_600_000

export const HERO_HOURS = 24
export const HERO_FALLBACK_MIN_WORDS = 500

/** The note the pipeline puts under an AI illustration (images.ts AI_COVER_LABEL); kept in step by a test. */
export const AI_COVER_MARK = 'Cover image: AI-generated illustration'

export interface HeroCandidate {
  id: number
  title: string
  coverImage: string | null
  content: string
  isFeatured: boolean
  isBreaking: boolean
  publishedAt: Date | null
}

export function wordCountOf(html: string): number {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ')
  return text.split(/\s+/).filter(Boolean).length
}

function ageMs(a: { publishedAt: Date | null }, now: Date): number {
  return a.publishedAt ? now.getTime() - new Date(a.publishedAt).getTime() : Infinity
}

/**
 * `featured`: articles flagged featured, newest first (any age). `recent`: published articles of the last `HERO_HOURS`, newest first.
 * Returns the article for the slot, or null when there is none.
 */
export function pickHero<T extends HeroCandidate>(featured: T[], recent: T[], now = new Date()): T | null {
  const window = HERO_HOURS * HOUR
  const freshFeatured = featured.find((a) => ageMs(a, now) < window)
  if (freshFeatured) return freshFeatured

  const worthy = recent
    .filter((a) => ageMs(a, now) < window)
    .filter((a) => !!a.coverImage && !a.content.includes(AI_COVER_MARK))
    .filter((a) => !isFreshBreaking(a, now))
    .map((a) => ({ a, words: wordCountOf(a.content), feature: isFeatureHeadline(a.title) }))
    .filter((x) => x.words >= HERO_FALLBACK_MIN_WORDS)
    .sort((x, y) => Number(y.feature) - Number(x.feature))
  if (worthy[0]) return worthy[0].a

  return featured[0] ?? null
}
