/**
 * The YouTube part of the daily Reels, sent through the site's own YouTube connection (owner 24 Dec 2026: "Wahi Reel bhejo").
 * The Reel tasks (Claude routines outside this repo) keep posting the Reel to Instagram and Facebook through Metricool, whose
 * YouTube connection kept hitting its daily upload limit (22, 23 and 24 Dec 2026). Instead of Metricool's YouTube provider, a
 * task calls GET /api/reel-youtube with the article slug, the Drive file id of the rendered MP4, the YouTube title and the slot
 * time; the site starts reel-youtube.yml, which downloads that file and uploads it to the channel, scheduled for the slot.
 * Pure and unit-tested.
 */

import { createHash } from 'node:crypto'
import { cleanCaption } from './postPure'

export const REEL_YT_PREFIX = 'reelYt:'
export const MIN_REEL_KEY_LENGTH = 32

export type ReelYoutubeRequest = {
  slug: string
  file: string
  /** YouTube title, at most 100 characters; '' = the site builds one from the article. */
  title: string
  /** The slot as an ISO time in UTC, or '' to go public at once. */
  publishAt: string
  /** social=1 (owner 26 Dec 2026, no Metricool): the site also posts the Reel on Instagram and Facebook at the slot. */
  social: boolean
  /** With social: the caption for Instagram and Facebook, as the Reel task wrote it. */
  caption: string
  /** topic=1 (owner 27 Dec 2026): a Reel about a trending topic that has no NewsEdition article; the slug is `topic-...`. */
  topic: boolean
  /** With topic: the site section (one of REEL_SECTIONS) the YouTube description points to; '' = the home page. */
  section: string
  /** test=1 (needs social=1): the workflow runs as a test (nothing is posted) and the site keeps no record. */
  test: boolean
}

/** A topic Reel's slug starts with this, so it can never be taken for an article's. */
export const TOPIC_SLUG_PREFIX = 'topic-'

/** The site sections a topic Reel may point to (the paths of /llms.txt); anything else gives the home page. */
export const REEL_SECTIONS = [
  'haryana-news', 'india', 'uttar-pradesh-news', 'world', 'delhi-news', 'politics', 'business', 'maharashtra-news',
  'entertainment', 'karnataka-news', 'governance', 'tamil-nadu-news', 'technology', 'kerala-news', 'state', 'sports',
] as const

const SLUG_RX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const FILE_RX = /^[A-Za-z0-9_-]{20,100}$/

/** Plain one-line text: no control characters, no links, no angle brackets (YouTube refuses < and > in titles). */
export function cleanTitle(raw: string | null | undefined): string {
  const t = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t || /https?:\/\/|www\./i.test(t)) return ''
  return t.length > 100 ? t.slice(0, 100).replace(/\s+\S*$/, '').trim() : t
}

/**
 * The slot time for YouTube's publishAt: an ISO time with a zone (e.g. 2026-12-24T19:00:00+05:30). A slot less than
 * 15 minutes ahead, in the past or more than 48 hours ahead gives '' (the Short goes public at once).
 */
export function publishAtFor(raw: string | null | undefined, now: Date = new Date()): string {
  const s = String(raw ?? '').trim()
  if (!s || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(s)) return ''
  const at = Date.parse(s)
  if (!Number.isFinite(at)) return ''
  const ahead = at - now.getTime()
  if (ahead < 15 * 60_000 || ahead > 48 * 3_600_000) return ''
  return new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export function parseReelRequest(params: URLSearchParams, now: Date = new Date()): { ok: true; value: ReelYoutubeRequest } | { ok: false; error: string } {
  const slug = (params.get('slug') ?? '').trim().toLowerCase()
  const file = (params.get('file') ?? '').trim()
  if (!slug || slug.length > 200 || !SLUG_RX.test(slug)) return { ok: false, error: 'slug is missing or not a valid article slug' }
  if (!FILE_RX.test(file)) return { ok: false, error: 'file is missing or not a Google Drive file id' }
  const social = params.get('social') === '1'
  const caption = social ? cleanCaption(params.get('caption')) : ''
  if (social && caption.length < 20) return { ok: false, error: 'caption is required with social=1' }
  const title = cleanTitle(params.get('title'))
  const topic = params.get('topic') === '1'
  if (topic && !slug.startsWith(TOPIC_SLUG_PREFIX)) return { ok: false, error: `a topic slug starts with ${TOPIC_SLUG_PREFIX}` }
  if (topic && !title) return { ok: false, error: 'title is required with topic=1' }
  const section = topic ? ((REEL_SECTIONS as readonly string[]).includes(params.get('section') ?? '') ? (params.get('section') as string) : '') : ''
  const test = params.get('test') === '1'
  if (test && !social) return { ok: false, error: 'test=1 needs social=1' }
  const publishAt = social ? socialSlot(publishAtFor(params.get('at'), now), now) : publishAtFor(params.get('at'), now)
  return { ok: true, value: { slug, file, title, publishAt, social, caption, topic, section, test } }
}

/** reel-post.yml waits at most 3 hours for the slot (a GitHub job runs at most 6). */
export const SOCIAL_MAX_AHEAD_MS = 2 * 3_600_000 + 50 * 60_000

/**
 * With social=1 the site posts Instagram and Facebook when the workflow's wait ends, and YouTube goes public at publishAt. A slot more
 * than 2 h 50 min ahead (a late run that picked tomorrow morning's slot) would split them: Instagram and Facebook after 3 hours, at
 * night, and YouTube at the slot. Such a slot becomes now + 40 minutes, rounded up to 5 minutes, so all three go out together.
 */
export function socialSlot(publishAt: string, now: Date = new Date()): string {
  if (!publishAt || Date.parse(publishAt) - now.getTime() <= SOCIAL_MAX_AHEAD_MS) return publishAt
  const step = 5 * 60_000
  const at = Math.ceil((now.getTime() + 40 * 60_000) / step) * step
  return new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/** The YouTube description: the headline, the article link, the AI note and the hashtags (English, like the Reel's caption). */
export function reelDescription(headline: string, slug: string, siteUrl = 'https://newsedition.in'): string {
  return [
    headline.trim(),
    '',
    `Read the full story: ${siteUrl.replace(/\/$/, '')}/article/${slug}`,
    'This article was prepared with the help of AI tools. The Hindi voiceover is AI text-to-speech.',
    '',
    '#NewsEdition #IndiaNews #HindiNews #NewsToday #Shorts',
  ].join('\n')
}

/**
 * The YouTube description of a topic Reel (no article of its own): the headline, a link to the site's section (or the home page),
 * the AI note and the hashtags. It carries no `/article/` link, because there is none.
 */
export function reelTopicDescription(headline: string, section: string, siteUrl = 'https://newsedition.in'): string {
  const base = siteUrl.replace(/\/$/, '')
  const path = (REEL_SECTIONS as readonly string[]).includes(section) ? `/${section}` : ''
  return [
    headline.trim(),
    '',
    `More news: ${base}${path}`,
    'This video was prepared with the help of AI tools. The Hindi voiceover is AI text-to-speech.',
    '',
    '#NewsEdition #IndiaNews #HindiNews #NewsToday #Shorts',
  ].join('\n')
}

/** The settings key of a story's record (settings.key holds 100 characters; a long slug is hashed). */
export function reelKey(slug: string): string {
  return REEL_YT_PREFIX + (slug.length <= 92 ? slug : createHash('sha1').update(slug).digest('hex'))
}

export type ReelYtState = { state: 'started' | 'uploaded' | 'skipped' | 'failed'; file: string; at: string; videoId?: string; note?: string }

/** A request for a slug that already has a record is a duplicate, unless the earlier run failed (then it may start again). */
export function mayStart(existing: ReelYtState | null): boolean {
  return !existing || existing.state === 'failed'
}

export function parseState(value: string | null | undefined): ReelYtState | null {
  if (!value) return null
  try {
    const v = JSON.parse(value)
    return v && typeof v === 'object' && typeof v.state === 'string' ? (v as ReelYtState) : null
  } catch {
    return null
  }
}

/** YouTube is Hindi only (owner 23 Dec 2026): a Reel whose title has no Hindi gets a Hindi headline written first, or no upload. */
export const HAS_HINDI = /[\u0900-\u097f]/

export function hindiTitlePrompt(headline: string): { system: string; user: string } {
  return {
    system:
      'You write YouTube Shorts titles for a Hindi news channel. Translate the English news headline into one natural Hindi headline ' +
      'in Devanagari, at most 70 characters. Keep every number, name and fact exactly; add nothing, no opinion, no clickbait, no emoji, ' +
      'no hashtags, no quotation marks. Reply as JSON: {"title": "..."}',
    user: headline.slice(0, 300),
  }
}

/** The model's Hindi headline, or null when it is not Hindi, too long or short, or drops a number from the English headline. */
export function parseHindiTitle(raw: string | null, headline: string): string | null {
  if (!raw) return null
  let t = ''
  try {
    t = String((JSON.parse(raw) as { title?: unknown }).title ?? '')
  } catch {
    return null
  }
  t = t.replace(/[#"“”]/g, '').replace(/\s+/g, ' ').trim()
  if (!HAS_HINDI.test(t) || t.length < 10 || t.length > 80) return null
  const numbers = headline.match(/\d+(?:[.,]\d+)*/g) ?? []
  if (numbers.some((n) => !t.includes(n))) return null
  return t
}
