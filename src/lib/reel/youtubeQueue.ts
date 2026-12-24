/**
 * The YouTube part of the daily Reels, sent through the site's own YouTube connection (owner 24 Dec 2026: "Wahi Reel bhejo").
 * The Reel tasks (Claude routines outside this repo) keep posting the Reel to Instagram and Facebook through Metricool, whose
 * YouTube connection kept hitting its daily upload limit (22, 23 and 24 Dec 2026). Instead of Metricool's YouTube provider, a
 * task calls GET /api/reel-youtube with the article slug, the Drive file id of the rendered MP4, the YouTube title and the slot
 * time; the site starts reel-youtube.yml, which downloads that file and uploads it to the channel, scheduled for the slot.
 * Pure and unit-tested.
 */

import { createHash } from 'node:crypto'

export const REEL_YT_PREFIX = 'reelYt:'
export const MIN_REEL_KEY_LENGTH = 32

export type ReelYoutubeRequest = {
  slug: string
  file: string
  /** YouTube title, at most 100 characters; '' = the site builds one from the article. */
  title: string
  /** The slot as an ISO time in UTC, or '' to go public at once. */
  publishAt: string
}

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
  return { ok: true, value: { slug, file, title: cleanTitle(params.get('title')), publishAt: publishAtFor(params.get('at'), now) } }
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
