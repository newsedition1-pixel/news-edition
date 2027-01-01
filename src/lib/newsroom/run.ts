import 'server-only'
import { withLinkedIn } from '@/lib/social/linkedinAuth'
import { and, desc, eq, gte } from 'drizzle-orm'
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { getSetting, getSocialMode, setSetting } from '@/lib/settings'
import { loadChannelConfig, sendLinkedIn, sendTelegramMedia, sendXVideo } from '@/lib/social/channels'
import { newsroomXText } from './xtext'
import { newsroomShortMax, parseTuning, TUNING_KEY } from '@/lib/youtube/tuning'
import { askJson } from '@/lib/social/xwriter'
import { AI_COVER_LABEL, searchCommonsImage } from '@/lib/news/images'
import type { Message } from '@/lib/social/xcopy'
import { finishInstagramReel, sendFacebookVideo, sendInstagramReel, type VideoSendResult } from './meta'
import { noteStoryVideo } from '@/lib/social/storyRun'
import { fbReserve } from '@/lib/social/fbBudget'
import { igCaption, igNewsroomLangs } from '@/lib/social/igPlan'
import { originalPlanSkip } from '@/lib/social/xoriginal'
import {
  NEWSROOM_MAX_AGE_MS, addNewsroomEntry, buildRetryNote, buildScriptPrompt, checkScript, parseNewsroomLog, parseScript,
  pickNewsroomRows, storyText, uploadWords, type NewsroomLang, type NewsroomLogEntry, type NewsroomRow, type NewsroomScript, type UploadWords,
} from './script'

export { newsroomXText }

export const NEWSROOM_LOG_KEY = 'newsroomLog'

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in').replace(/\/$/, '')

async function loadLog(): Promise<NewsroomLogEntry[]> {
  return parseNewsroomLog(await getSetting(NEWSROOM_LOG_KEY))
}

async function saveEntry(entry: NewsroomLogEntry): Promise<void> {
  await setSetting(NEWSROOM_LOG_KEY, JSON.stringify(addNewsroomEntry(await loadLog(), entry)))
}

export interface NewsroomStory {
  articleId: number
  slug: string
  url: string
  script: NewsroomScript
  words: UploadWords
  /** Licensed or AI pictures for the story, shown full screen in voice-over segments (never a publisher's photo). */
  photos: NewsroomPhoto[]
}

export interface NewsroomPhoto {
  src: string
  /** Attribution for the video description (Wikimedia licences ask for it); empty for an AI illustration. */
  credit: string
  ai: boolean
}

/**
 * Pictures a video may show: the story's cover only when it is the site's own AI illustration (a publisher's photo
 * is someone else's copyright), and a licensed Wikimedia Commons photo found from the story's tags or title.
 */
async function storyPhotos(row: NewsroomRow & { tags?: string[] | null; coverImage?: string | null }): Promise<NewsroomPhoto[]> {
  const photos: NewsroomPhoto[] = []
  const subjects = (row.tags ?? []).filter(Boolean).slice(0, 3)
  const img = await searchCommonsImage(subjects.length ? subjects : [row.title]).catch(() => null)
  if (img && !img.portrait) {
    const author = img.author && img.author !== 'Unknown author' ? ` by ${img.author}` : ''
    photos.push({ src: img.url, credit: `Photo: ${img.title.replace(/^File:/, '').slice(0, 100)}${author}, ${img.license}, via Wikimedia Commons (${img.pageUrl})`, ai: false })
  }
  if (row.coverImage && /^https:/.test(row.coverImage) && row.content.includes(AI_COVER_LABEL)) {
    photos.push({ src: row.coverImage, credit: '', ai: true })
  }
  return photos
}

/**
 * How long one script call may take. A whole Hindi script (about 2,600 tokens) often needs more than the 30 s that
 * askJson allows by default: on 23 Dec 2026 the 19:30 IST slot posted nothing because both stories' calls stopped
 * at 30 s. The story route may run 300 s in all, so the calls also stop in time for the route to answer.
 */
export const SCRIPT_CALL_MS = 75_000
export const STORY_BUDGET_MS = 270_000
const MIN_CALL_MS = 20_000

/** A checked script for one story: the model writes it, the checks read it, and it gets one try to fix what they found. */
async function writeScript(row: NewsroomRow, lang: NewsroomLang, deadline: number): Promise<{ script: NewsroomScript | null; issues: string[] }> {
  const text = storyText(row.content)
  const prompt = buildScriptPrompt({ title: row.title, text, categoryName: row.categoryName }, lang)
  const messages: Message[] = [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }]
  let issues: string[] = []
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline - Date.now()
    if (left < MIN_CALL_MS) return { script: null, issues: [...issues, 'no time left for the script writer'] }
    const raw = await askJson(messages, 2600, Math.min(SCRIPT_CALL_MS, left))
    if (!raw) return { script: null, issues: ['the script writer did not answer'] }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = null
    }
    const script = parseScript(parsed, lang)
    issues = script ? checkScript(script, { text, content: row.content }) : ['the answer was not a script']
    if (script && issues.length === 0) return { script, issues }
    messages.push({ role: 'assistant', content: raw }, { role: 'user', content: buildRetryNote(issues) })
  }
  return { script: null, issues }
}

/**
 * The next story and its script for one video slot, or why there is none. A real run reserves the story in
 * the newsroom log, so the next slot picks another one even if this upload fails; a test run reserves nothing.
 */
export async function newsroomStory(lang: NewsroomLang, opts: { test?: boolean; now?: Date } = {}): Promise<{ skip: string } | { story: NewsroomStory }> {
  const now = opts.now ?? new Date()
  if (!process.env.OPENAI_API_KEY) return { skip: 'OPENAI_API_KEY is not set' }
  const rows: NewsroomRow[] = await db
    .select({
      id: articles.id, slug: articles.slug, title: articles.title, excerpt: articles.excerpt, content: articles.content,
      isBreaking: articles.isBreaking, isFeatured: articles.isFeatured, publishedAt: articles.publishedAt,
      categorySlug: categories.slug, categoryName: categories.name,
      tags: articles.tags, coverImage: articles.coverImage,
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, new Date(now.getTime() - NEWSROOM_MAX_AGE_MS))))
    .orderBy(desc(articles.publishedAt))
    .limit(80)
  const log = await loadLog()
  const picks = pickNewsroomRows(rows, log, now, undefined, lang)
  if (picks.length === 0) return { skip: 'no recent story that suits a video' }
  const tried: string[] = []
  const deadline = Date.now() + STORY_BUDGET_MS
  for (const row of picks) {
    if (deadline - Date.now() < MIN_CALL_MS) break
    const { script, issues } = await writeScript(row, lang, deadline)
    if (!script) {
      tried.push(`${row.slug}: ${issues.slice(0, 3).join('; ')}`)
      continue
    }
    const url = `${siteUrl()}/article/${row.slug}`
    if (!opts.test) await saveEntry({ articleId: row.id, slug: row.slug, lang, at: now.toISOString(), title: script.title })
    const photos = await storyPhotos(row)
    return { story: { articleId: row.id, slug: row.slug, url, script, words: uploadWords(script, url, newsroomShortMax(parseTuning(await getSetting(TUNING_KEY)))), photos } }
  }
  return { skip: `no script passed the checks (${tried.join(' | ').slice(0, 600)})` }
}

/** A one-hour token that lets the workflow put one MP4 (or the package's cover JPEG) at `newsroom/...` in the site's Blob store. */
export async function newsroomUploadToken(pathname: string): Promise<string | null> {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token) return null
  return generateClientTokenFromReadWriteToken({
    token,
    pathname,
    allowedContentTypes: pathname.endsWith('.jpg') ? ['image/jpeg'] : ['video/mp4'],
    maximumSizeInBytes: pathname.endsWith('.jpg') ? 8 * 1024 * 1024 : 300 * 1024 * 1024,
    validUntil: Date.now() + 60 * 60 * 1000,
    addRandomSuffix: false,
    allowOverwrite: true,
  })
}

export const isNewsroomPath = (p: string) => /^newsroom\/\d{4}-\d{2}-\d{2}\/[a-z0-9-]{1,120}-((long|short-[1-4])\.mp4|cover(-h)?\.jpg)$/.test(p)

/** Only files from the site's own Blob store are handed to Meta. */
function isOwnBlob(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname.endsWith('.public.blob.vercel-storage.com') && u.pathname.startsWith('/newsroom/')
  } catch {
    return false
  }
}

export interface PublishInput {
  articleId: number
  lang: NewsroomLang
  /**
   * facebook: post `url` (the 16:9 video) to the Page · instagram: post `url` (a vertical clip) as a Reel ·
   * finish: publish an Instagram Reel `container` that was still processing · record: only note `youtube` uploads ·
   * x / telegram / linkedin: post `url` (one vertical clip per story, owner 23 Dec 2026: every video on every handle) ·
   * story: the posted vertical package `url`, `seconds` long, may become one of the day's stories (lib/social/stories.ts).
   */
  target: 'facebook' | 'instagram' | 'finish' | 'record' | 'x' | 'telegram' | 'linkedin' | 'story'
  /** Name of this upload in the log, e.g. "instagram-2". */
  key: string
  url?: string
  container?: string
  title?: string
  caption?: string
  /** YouTube uploads the workflow made, recorded in the log: key -> video id and privacy. */
  youtube?: Record<string, { id: string; privacy: string }>
  /** false: the video has no AI presenter, so the caption gets no AI-presenter note (3D packages, 1 Jan 2027). */
  aiNote?: boolean
  /** The package's cover JPEG in the site's Blob store: the Instagram Reel cover and the Facebook video thumbnail. */
  cover?: string
  /** 'haryana': a Haryana slot told in 3D; it takes one of the packages' places on Facebook, not the newsroom video's. */
  desk?: 'haryana'
  /** Length of the file, for `story`. */
  seconds?: number
}

type Results = Record<string, { ok: boolean; ref?: string; error?: string; skipped?: string; pending?: string; thumb?: string }>

/**
 * The caption's AI-presenter note, added when the workflow sent none. aiNote false (the 3D packages, 1 Jan 2027): no AI presenter in
 * the video, so no note.
 */
export function withAiNote(caption: string, lang: NewsroomLang, aiNote = true): string {
  return (!aiNote || /AI/.test(caption) ? caption : `${caption}\n\n${AI_NOTE[lang]}`).slice(0, 2000)
}

const AI_NOTE = { hi: 'इस वीडियो में एंकर AI से बनाई गई है (AI-generated presenter)।', en: 'The presenter in this video is AI-generated.' }

/**
 * One upload to Facebook or Instagram (only when the site's social posting is on; in preview mode nothing is
 * sent), or a note of YouTube uploads. Every result goes into the newsroom log entry of the story.
 */
export async function newsroomPublish(input: PublishInput): Promise<{ result?: Results[string]; results: Results }> {
  const log = await loadLog()
  const entry = log.find((e) => e.articleId === input.articleId && e.lang === input.lang)
  const results: Results = { ...(entry?.results ?? {}) }
  for (const [k, v] of Object.entries(input.youtube ?? {})) {
    results[k] = { ok: true, ref: v.id, skipped: v.privacy === 'public' ? undefined : `uploaded as ${v.privacy}` }
  }
  let result: Results[string] | undefined
  if (input.target !== 'record') {
    const cfg = await withLinkedIn(loadChannelConfig(process.env))
    const mode = await getSocialMode()
    const deps = { fetch: (u: string, i?: RequestInit) => fetch(u, i) }
    const toResult = (r: VideoSendResult): Results[string] => (r.pending ? { ok: false, pending: r.pending, skipped: 'still processing' } : { ok: r.ok, ref: r.ref, error: r.error, ...(r.thumb ? { thumb: r.thumb } : {}) })
    // The caption always carries the AI disclosure, even if the workflow sent one without it.
    const caption = withAiNote(input.caption ?? entry?.title ?? '', input.lang, input.aiNote !== false)
    const title = (input.title || entry?.title || 'NewsEdition').slice(0, 250)
    let fbSlot: { ok: boolean; reason: string } = { ok: true, reason: '' }
    const xSkip = originalPlanSkip('newsroom', process.env)
    const coverUrl = input.cover && isOwnBlob(input.cover) && /\.jpg$/.test(new URL(input.cover).pathname) ? input.cover : undefined
    if (input.target === 'story') {
      // Only the 3D packages: a video with an AI presenter says so in its caption, and a story has none.
      const noted = mode !== 'on' || input.aiNote !== false || !input.url || !isOwnBlob(input.url)
        ? 'no story'
        : await noteStoryVideo({ id: `newsroom-${input.articleId}`, kind: 'package', title, caption, video: input.url, seconds: input.seconds, cover: coverUrl, posts: { instagram: results['instagram-1'], facebook: results.facebook } })
      return { result: { ok: true, skipped: noted }, results }
    }
    if (mode !== 'on') result = { ok: false, skipped: mode === 'dry' ? 'preview mode: nothing sent' : 'social posting is off' }
    else if (input.target === 'finish') result = input.container ? toResult(await finishInstagramReel(cfg, input.container, { ...deps, waitMs: 200_000 })) : { ok: false, error: 'no container' }
    else if (!input.url || !isOwnBlob(input.url)) result = { ok: false, skipped: 'no video file' }
    // Original-posts plan (31 Dec 2026, lib/social/xoriginal.ts): the AI newsroom videos stay off X; every other handle still gets them.
    else if (input.target === 'x' && xSkip) result = { ok: false, skipped: xSkip }
    else if (input.target === 'x') result = cfg.x ? toResult(await sendXVideo(cfg.x, { text: newsroomXText(title), videoUrl: input.url }, deps)) : { ok: false, skipped: 'X is not set up' }
    else if (input.target === 'telegram') result = cfg.telegram ? toResult(await sendTelegramMedia(cfg.telegram, { kind: 'video', url: input.url, caption }, deps)) : { ok: false, skipped: 'Telegram is not set up' }
    else if (input.target === 'linkedin') result = cfg.linkedin ? toResult(await sendLinkedIn(cfg, { text: caption, title, videoUrl: input.url }, deps)) : { ok: false, skipped: 'LinkedIn is not set up' }
    else if (input.target === 'facebook' && !cfg.facebook) result = { ok: false, skipped: 'Facebook is not set up' }
    // Facebook budget (fbBudget.ts, 29 Dec 2026): 1 newsroom or package video a day by default, within 10 Facebook items in all.
    else if (input.target === 'facebook' && !(fbSlot = await fbReserve(input.desk === 'haryana' ? 'package' : 'video')).ok) result = { ok: false, skipped: fbSlot.reason }
    else if (input.target === 'facebook') result = toResult(await sendFacebookVideo(cfg, { url: input.url, title, description: caption, coverUrl }, deps))
    // Instagram (owner 25 Dec 2026, lib/social/igPlan.ts): Hindi newsroom Reels only by default (English ones got 2 to 27 views),
    // with a question and a follow line in the caption.
    else if (!igNewsroomLangs(process.env.NEWSROOM_IG_LANGS).includes(input.lang)) result = { ok: false, skipped: `${input.lang} newsroom Reels do not go to Instagram (NEWSROOM_IG_LANGS)` }
    else result = cfg.instagram ? toResult(await sendInstagramReel(cfg, { url: input.url, caption: igCaption(caption, process.env.INSTAGRAM_CTA), cover: coverUrl ? { coverUrl } : undefined }, { ...deps, waitMs: 200_000 })) : { ok: false, skipped: 'Instagram is not set up' }
    results[input.key] = result
  }
  if (entry) await saveEntry({ ...entry, results })
  return { result, results }
}

/** The newest newsroom videos, for the admin and for checks. */
export async function newsroomLog(): Promise<NewsroomLogEntry[]> {
  return loadLog()
}
