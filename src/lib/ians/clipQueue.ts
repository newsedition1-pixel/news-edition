/**
 * IANS clips as website articles (owner 31 Dec 2026: "jo video / visual/bytes IANS se aa rhi hai ... iska to article hona chahiye
 * ... vo clip/bytes website me add kr sakte ho", then "trial nhi hai ... clip ki file website me daal sakte ho ... politics,
 * entertainment and others bhi le sakte ho ... PR bna kr live krdo"). Pure and unit-tested (clipQueue.test.ts).
 *
 * The flow:
 *   1. ians/auto.mjs picks a clip for a Reel and tells the site (stage "picked": the clip's Hindi headline and IANS's Hindi text).
 *   2. reel-post.yml, after the Reel went out, puts a small web copy of the Reel (540x960 MP4), its poster and a clean frame of
 *      the clip in the site's Blob store, and tells the site (stage "ready": the files, the Hindi words spoken, the YouTube id).
 *      A clip the YouTube graphic-visuals filter kept off YouTube is never sent: it stays off the website too.
 *   3. The news schedule (lib/ians/clipLane.ts, inside the normal runs) takes the newest ready clip, translates what was said,
 *      and either adds the video to our article on the same event (if one was published in the last 48 hours) or writes a new
 *      article on the statement, with the publishers' reports on the same story for context and the same checks as every article.
 *      Clip articles count inside the daily article limits (8 + 6 UP); they take a slot, they never add one.
 * The queue is one settings row (newest first, at most 40 clips). Each article's video is its own settings row, articleVideo:<id>.
 */
import { isOwnReelBlob } from '@/lib/reel/postPure'

export const CLIP_QUEUE_KEY = 'iansClipQueue'
export const ARTICLE_VIDEO_PREFIX = 'articleVideo:'
export const MAX_QUEUE = 40
/** Tries per clip (a try = one look for a matching story or one written article), at least this far apart. */
export const MAX_TRIES = 4
export const RETRY_GAP_MS = 20 * 60_000

/** What the clip says, in English (lib/ai/clipStatement.ts). Saved on the clip so it is translated once. */
export interface ClipStatement {
  /** Factual English headline, at most 110 characters. */
  headline: string
  speaker: string
  /** The speaker's post or party, only as the material gives it. */
  role: string
  place: string
  summary: string
  /** Sentences actually spoken in the clip, in English, as faithful translations. */
  quotes: string[]
  /** English search words: names, places, topics. */
  keywords: string[]
  /** A named person speaking on the record (not crowd scenes, not a reporter's voice-over only). */
  isStatement: boolean
  /**
   * statement: a named person speaks on the record (a leader, official, police officer, actor, player); event: nobody named speaks
   * but the video shows news (a fire, an accident, weather, a protest, an arrest, a match); none: a celebrity sighting, promotion or
   * filler with no news. Older translations have no kind: read from isStatement.
   */
  kind?: 'statement' | 'event' | 'none'
  /** How much an Indian English news site's readers would want this, 0-100. */
  newsValue: number
  up: boolean
  /** The whole clip in English (the spoken words, then the agency text), the material the article may rely on. */
  material: string
}

export type ClipStatus = 'waiting' | 'ready' | 'published' | 'draft' | 'attached' | 'skipped' | 'expired'

export interface ClipEntry {
  slug: string
  /** IANS file name (no path). */
  name?: string
  /** Hindi headline. */
  title: string
  /** IANS's own Hindi text for the clip, if any. */
  text?: string
  /** When the site first heard of it (ISO). */
  at: string
  readyAt?: string
  video?: string
  poster?: string
  frame?: string
  /** The Hindi words spoken (speech-to-text). */
  transcript?: string
  youtubeId?: string
  duration?: number
  width?: number
  height?: number
  statement?: ClipStatement
  tries: number
  lastTryAt?: string
  status: ClipStatus
  /** The last outcome, for Admin > IANS Video. */
  result?: string
  articleSlug?: string
  doneAt?: string
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max) : '')

export function parseQueue(raw: string | null): ClipEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.filter((e): e is ClipEntry => !!e && typeof e.slug === 'string' && typeof e.status === 'string' && typeof e.at === 'string') : []
  } catch {
    return []
  }
}

/** A clip IANS packages or tests never become articles; only single statement clips (ians-… and ians-brk-…). */
export function isArticleClipSlug(slug: string): boolean {
  return SLUG_RE.test(slug) && slug.length <= 120 && slug.startsWith('ians-') && !slug.startsWith('ians-pkg-')
}

export type ClipPost =
  | { stage: 'picked'; slug: string; name: string; title: string; text: string }
  | { stage: 'ready'; slug: string; title: string; video: string; poster: string; frame: string; transcript: string; youtubeId: string; duration: number; width: number; height: number }

/** Reads a POST from the workflows; null with a reason when it is not usable. */
export function readClipPost(body: unknown): { ok: true; post: ClipPost } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>
  const slug = str(b.slug, 120)
  if (!isArticleClipSlug(slug)) return { ok: false, error: 'slug must be an IANS clip slug (ians-…, not a package)' }
  const title = str(b.title, 200)
  if (b.stage === 'picked') {
    if (!title) return { ok: false, error: 'title missing' }
    return { ok: true, post: { stage: 'picked', slug, name: str(b.name, 160), title, text: str(b.text, 4000) } }
  }
  if (b.stage === 'ready') {
    const video = str(b.video, 400)
    const poster = str(b.poster, 400)
    const frame = str(b.frame, 400)
    if (!isOwnReelBlob(video) || !/\.mp4$/.test(new URL(video).pathname)) return { ok: false, error: 'video must be an MP4 in the site’s Blob store' }
    if (poster && !isOwnReelBlob(poster)) return { ok: false, error: 'poster must be in the site’s Blob store' }
    if (frame && !isOwnReelBlob(frame)) return { ok: false, error: 'frame must be in the site’s Blob store' }
    const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0)
    const youtubeId = /^[A-Za-z0-9_-]{6,20}$/.test(str(b.youtubeId, 20)) ? str(b.youtubeId, 20) : ''
    return {
      ok: true,
      post: { stage: 'ready', slug, title, video, poster, frame, transcript: str(b.transcript, 6000), youtubeId, duration: num(b.duration, 0, 600), width: Math.round(num(b.width, 0, 4000)), height: Math.round(num(b.height, 0, 4000)) },
    }
  }
  return { ok: false, error: 'stage must be "picked" or "ready"' }
}

/** The queue with this post merged into its clip (a new clip goes first), at most MAX_QUEUE clips. */
export function mergeClip(queue: ClipEntry[], post: ClipPost, now: Date): ClipEntry[] {
  const i = queue.findIndex((e) => e.slug === post.slug)
  const old: ClipEntry = i >= 0 ? queue[i] : { slug: post.slug, title: post.title, at: now.toISOString(), tries: 0, status: 'waiting' }
  let next: ClipEntry
  if (post.stage === 'picked') next = { ...old, name: post.name || old.name, title: old.title || post.title, text: post.text || old.text }
  else {
    // A clip that is already done keeps its outcome; only a waiting clip becomes ready.
    const done = !['waiting', 'ready'].includes(old.status)
    next = {
      ...old,
      title: old.title || post.title,
      video: post.video,
      poster: post.poster || undefined,
      frame: post.frame || undefined,
      transcript: post.transcript || old.transcript,
      youtubeId: post.youtubeId || old.youtubeId,
      duration: post.duration || undefined,
      width: post.width || undefined,
      height: post.height || undefined,
      readyAt: old.readyAt ?? now.toISOString(),
      status: done ? old.status : 'ready',
    }
  }
  const rest = queue.filter((e) => e.slug !== post.slug)
  return [next, ...rest].slice(0, MAX_QUEUE)
}

export function updateClip(queue: ClipEntry[], slug: string, patch: Partial<ClipEntry>): ClipEntry[] {
  return queue.map((e) => (e.slug === slug ? { ...e, ...patch } : e))
}

const ageMs = (e: ClipEntry, now: number) => now - Date.parse(e.readyAt ?? e.at)

/** Ready or waiting clips older than maxAgeMs are marked expired (they are no longer news). */
export function expireClips(queue: ClipEntry[], now: number, maxAgeMs: number): ClipEntry[] {
  return queue.map((e) =>
    (e.status === 'ready' || e.status === 'waiting') && ageMs(e, now) > maxAgeMs
      ? { ...e, status: 'expired' as const, doneAt: new Date(now).toISOString(), result: e.result ? `${e.result} (then too old)` : 'too old, no article' }
      : e,
  )
}

/** The ready clips that may be tried now, newest first. */
export function readyClips(queue: ClipEntry[], now: number, maxAgeMs: number): ClipEntry[] {
  return queue
    .filter((e) => e.status === 'ready' && e.video && ageMs(e, now) <= maxAgeMs && e.tries < MAX_TRIES)
    .filter((e) => !e.lastTryAt || now - Date.parse(e.lastTryAt) >= RETRY_GAP_MS)
    .sort((a, b) => Date.parse(b.readyAt ?? b.at) - Date.parse(a.readyAt ?? a.at))
}

/** The newest ready clip that may be tried now, or null. */
export function nextReadyClip(queue: ClipEntry[], now: number, maxAgeMs: number): ClipEntry | null {
  return readyClips(queue, now, maxAgeMs)[0] ?? null
}

export function clipKind(st: Pick<ClipStatement, 'kind' | 'isStatement'>): 'statement' | 'event' | 'none' {
  return st.kind ?? (st.isStatement ? 'statement' : 'none')
}

/**
 * Why a translated clip cannot become an article, or null when it can (owner 31 Dec 2026: "entertainment ya others section bhi le
 * sakte ho ... jo growth k liye ho"): a statement by any named person, or a news event the publishers report; never a sighting or
 * filler, never a clip under the news-value bar.
 */
export function clipNotEligible(st: Pick<ClipStatement, 'kind' | 'isStatement' | 'newsValue'>, minValue: number): string | null {
  if (clipKind(st) === 'none') return 'no statement and no news event (a sighting or filler)'
  if (st.newsValue < minValue) return `news value ${st.newsValue} under ${minValue}`
  return null
}

/** How the clips are ordered for an article: the readership score of their best story (0-100+) and half their news value. */
export function clipRank(newsValue: number, storyScore: number): number {
  return Math.round((storyScore + newsValue / 2) * 10) / 10
}

/** Clip articles published since dayStart. */
export function clipArticlesSince(queue: ClipEntry[], dayStart: Date): number {
  return queue.filter((e) => e.status === 'published' && e.doneAt && Date.parse(e.doneAt) >= dayStart.getTime()).length
}

/** IANS_ARTICLE_DAILY_CAP: clip articles a day, inside the normal limits (default 6, 0-14; 0 = none). */
export function parseClipDailyCap(raw: string | undefined): number {
  const n = Number(raw)
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(n)) return 6
  return Math.max(0, Math.min(14, Math.round(n)))
}

/** IANS_ARTICLE_MAX_AGE_MIN: how long a clip stays news (default 360 minutes, 60-720). */
export function parseClipMaxAgeMin(raw: string | undefined): number {
  const n = Number(raw)
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(n)) return 360
  return Math.max(60, Math.min(720, Math.round(n)))
}

/** IANS_ARTICLE_MIN_VALUE: the news value a clip needs (default 40, 0-100). */
export function parseClipMinValue(raw: string | undefined): number {
  const n = Number(raw)
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(n)) return 40
  return Math.max(0, Math.min(100, Math.round(n)))
}

/** IANS_ARTICLES=off (site env) stops the clip lane; the workflows' own switch is the repository variable IANS_SITE_ARTICLES=off. */
export function clipLaneOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

// ─── The video on an article page ───────────────────────────────────────────────

export interface ArticleVideo {
  video: string
  poster?: string
  youtubeId?: string
  duration?: number
  width?: number
  height?: number
  /** English headline of the clip, for the caption and the video's structured data. */
  title: string
  at: string
  clipSlug: string
}

export function articleVideoKey(articleId: number): string {
  return `${ARTICLE_VIDEO_PREFIX}${articleId}`
}

export function parseArticleVideo(raw: string | null): ArticleVideo | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<ArticleVideo>
    if (typeof v.video !== 'string' || !isOwnReelBlob(v.video) || typeof v.title !== 'string') return null
    return {
      video: v.video,
      poster: typeof v.poster === 'string' && isOwnReelBlob(v.poster) ? v.poster : undefined,
      youtubeId: typeof v.youtubeId === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(v.youtubeId) ? v.youtubeId : undefined,
      duration: typeof v.duration === 'number' && v.duration > 0 ? v.duration : undefined,
      width: typeof v.width === 'number' && v.width > 0 ? v.width : undefined,
      height: typeof v.height === 'number' && v.height > 0 ? v.height : undefined,
      title: v.title,
      at: typeof v.at === 'string' ? v.at : new Date(0).toISOString(),
      clipSlug: typeof v.clipSlug === 'string' ? v.clipSlug : '',
    }
  } catch {
    return null
  }
}

export function videoFromClip(e: ClipEntry, title: string, now: Date): ArticleVideo | null {
  if (!e.video) return null
  return { video: e.video, poster: e.poster, youtubeId: e.youtubeId, duration: e.duration, width: e.width, height: e.height, title, at: now.toISOString(), clipSlug: e.slug }
}

/** ISO 8601 duration, e.g. PT1M5S. */
export function isoDuration(sec: number | undefined): string | undefined {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return undefined
  const s = Math.round(sec)
  const m = Math.floor(s / 60)
  return `PT${m ? `${m}M` : ''}${s % 60}S`
}

/** schema.org VideoObject for the article page (Google video results). */
export function videoJsonLd(v: ArticleVideo, opts: { description: string; fallbackThumb?: string | null; publishedAt?: Date | string | null }) {
  const thumb = v.poster ?? opts.fallbackThumb ?? undefined
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: v.title.slice(0, 110),
    description: (opts.description || v.title).slice(0, 300),
    ...(thumb ? { thumbnailUrl: [thumb] } : {}),
    uploadDate: new Date(opts.publishedAt ?? v.at).toISOString(),
    contentUrl: v.video,
    ...(v.youtubeId ? { embedUrl: `https://www.youtube.com/embed/${v.youtubeId}` } : {}),
    ...(isoDuration(v.duration) ? { duration: isoDuration(v.duration) } : {}),
  }
}

// ─── Finding the publishers' stories on the same statement ─────────────────────────

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'was', 'with', 'by', 'at', 'from', 'as', 'says', 'said', 'say', 'over', 'after', 'his', 'her', 'their', 'its', 'this', 'that', 'be', 'has', 'have', 'not', 'will', 'new', 'india', 'indian', 'news', 'leader', 'party', 'minister', 'chief', 'state', 'government', 'up', 'uttar', 'pradesh'])

export function clipTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t))
}

export interface StoryLike {
  items: { title: string; summary?: string | null }[]
}

/**
 * Stories that may be about the clip, best first (at most `max`). Two kinds count (31 Dec 2026: the first statement clip, Mohammed
 * Shami on Jayant Chaudhary's wife entering politics, found only one Shami story and no article):
 *   - a story naming the speaker (surname) with at least one topic word of the clip;
 *   - a story on the matter the speaker talks about, without the speaker: at least two topic words.
 * The speaker's own name is never a topic word, so "X's birthday" is no match for a statement by X. A model then decides which
 * story, if any, covers the same statement, or the same event or decision the speaker reacts to (lib/ians/clipPrompt.ts).
 */
export function clipStoryCandidates<S extends StoryLike>(st: Pick<ClipStatement, 'speaker' | 'keywords' | 'headline'>, stories: S[], max = 5): { story: S; hits: number }[] {
  const speaker = new Set(clipTokens(st.speaker))
  const surname = clipTokens(st.speaker).slice(-1)[0] ?? ''
  const wanted = new Set([...clipTokens(st.keywords.join(' ')), ...clipTokens(st.headline)].filter((w) => !speaker.has(w)))
  if (wanted.size === 0) return []
  const out: { story: S; hits: number; named: boolean }[] = []
  for (const story of stories) {
    const bag = new Set(story.items.flatMap((i) => clipTokens(`${i.title} ${i.summary ?? ''}`)))
    const named = !!surname && bag.has(surname)
    let hits = 0
    for (const w of wanted) if (bag.has(w)) hits++
    if ((named && hits >= 1) || hits >= 2) out.push({ story, hits, named })
  }
  // A story naming the speaker counts one word more.
  return out
    .sort((a, b) => b.hits + Number(b.named) - (a.hits + Number(a.named)))
    .slice(0, max)
    .map(({ story, hits }) => ({ story, hits }))
}
