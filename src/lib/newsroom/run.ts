import 'server-only'
import { and, desc, eq, gte } from 'drizzle-orm'
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { getSetting, getSocialMode, setSetting } from '@/lib/settings'
import { loadChannelConfig } from '@/lib/social/channels'
import { askJson } from '@/lib/social/xwriter'
import type { Message } from '@/lib/social/xcopy'
import { finishInstagramReel, sendFacebookVideo, sendInstagramReel, type VideoSendResult } from './meta'
import {
  NEWSROOM_MAX_AGE_MS, addNewsroomEntry, buildRetryNote, buildScriptPrompt, checkScript, parseNewsroomLog, parseScript,
  pickNewsroomRows, storyText, uploadWords, type NewsroomLang, type NewsroomLogEntry, type NewsroomRow, type NewsroomScript, type UploadWords,
} from './script'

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
}

/** A checked script for one story: the model writes it, the checks read it, and it gets one try to fix what they found. */
async function writeScript(row: NewsroomRow, lang: NewsroomLang): Promise<{ script: NewsroomScript | null; issues: string[] }> {
  const text = storyText(row.content)
  const prompt = buildScriptPrompt({ title: row.title, text, categoryName: row.categoryName }, lang)
  const messages: Message[] = [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }]
  let issues: string[] = []
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await askJson(messages, 2600)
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
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, new Date(now.getTime() - NEWSROOM_MAX_AGE_MS))))
    .orderBy(desc(articles.publishedAt))
    .limit(80)
  const log = await loadLog()
  const picks = pickNewsroomRows(rows, log, now)
  if (picks.length === 0) return { skip: 'no recent story that suits a video' }
  const tried: string[] = []
  for (const row of picks) {
    const { script, issues } = await writeScript(row, lang)
    if (!script) {
      tried.push(`${row.slug}: ${issues.slice(0, 3).join('; ')}`)
      continue
    }
    const url = `${siteUrl()}/article/${row.slug}`
    if (!opts.test) await saveEntry({ articleId: row.id, slug: row.slug, lang, at: now.toISOString(), title: script.title })
    return { story: { articleId: row.id, slug: row.slug, url, script, words: uploadWords(script, url) } }
  }
  return { skip: `no script passed the checks (${tried.join(' | ').slice(0, 600)})` }
}

/** A one-hour token that lets the workflow put one MP4 at `newsroom/...` in the site's Blob store. */
export async function newsroomUploadToken(pathname: string): Promise<string | null> {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token) return null
  return generateClientTokenFromReadWriteToken({
    token,
    pathname,
    allowedContentTypes: ['video/mp4'],
    maximumSizeInBytes: 300 * 1024 * 1024,
    validUntil: Date.now() + 60 * 60 * 1000,
    addRandomSuffix: false,
    allowOverwrite: true,
  })
}

export const isNewsroomPath = (p: string) => /^newsroom\/\d{4}-\d{2}-\d{2}\/[a-z0-9-]{1,120}-(long|short)\.mp4$/.test(p)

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
  /** Public Blob addresses of the two MP4s. */
  longUrl?: string
  shortUrl?: string
  /** What the workflow already uploaded to YouTube, recorded in the log. */
  youtube?: { long?: string; short?: string; privacy?: string }
  /** Finish an Instagram Reel that was still processing on the first call. */
  instagramContainer?: string
  /** The video title and the caption with the AI disclosure, as the story answer gave them. */
  title?: string
  caption?: string
}

type Results = Record<string, { ok: boolean; ref?: string; error?: string; skipped?: string; pending?: string }>

/**
 * Posts the videos to Facebook and Instagram when social posting is on (in preview mode nothing is sent),
 * and records every platform's result in the newsroom log.
 */
export async function newsroomPublish(input: PublishInput): Promise<{ results: Results }> {
  const log = await loadLog()
  const entry = log.find((e) => e.articleId === input.articleId && e.lang === input.lang)
  const results: Results = { ...(entry?.results ?? {}) }
  if (input.youtube?.long) results.youtube = { ok: true, ref: input.youtube.long, skipped: input.youtube.privacy === 'public' ? undefined : `uploaded as ${input.youtube.privacy ?? 'private'}` }
  if (input.youtube?.short) results.youtubeShort = { ok: true, ref: input.youtube.short, skipped: input.youtube.privacy === 'public' ? undefined : `uploaded as ${input.youtube.privacy ?? 'private'}` }

  const cfg = loadChannelConfig(process.env)
  const mode = await getSocialMode()
  const deps = { fetch: (u: string, i?: RequestInit) => fetch(u, i) }
  const record = (name: string, r: VideoSendResult) => {
    results[name] = r.pending ? { ok: false, pending: r.pending, skipped: 'still processing' } : { ok: r.ok, ref: r.ref, error: r.error }
  }

  if (input.instagramContainer) {
    if (cfg.instagram && mode === 'on') record('instagram', await finishInstagramReel(cfg, input.instagramContainer, deps))
  } else if (mode !== 'on') {
    const why = mode === 'dry' ? 'preview mode: nothing sent' : 'social posting is off'
    results.facebook = { ok: false, skipped: why }
    results.instagram = { ok: false, skipped: why }
  } else {
    const aiNote = input.lang === 'hi' ? 'इस वीडियो में एंकर AI से बनाई गई है (AI-generated presenter)।' : 'The presenter in this video is AI-generated.'
    // The caption always carries the AI disclosure, even if the workflow sent a caption without it.
    const caption = (input.caption && /AI/.test(input.caption) ? input.caption : `${input.caption ?? entry?.title ?? ''}\n\n${aiNote}`).slice(0, 2000)
    const title = (input.title || entry?.title || 'NewsEdition').slice(0, 250)
    if (!cfg.facebook) results.facebook = { ok: false, skipped: 'Facebook is not set up' }
    else if (!input.longUrl || !isOwnBlob(input.longUrl)) results.facebook = { ok: false, skipped: 'no video file' }
    else record('facebook', await sendFacebookVideo(cfg, { url: input.longUrl, title, description: caption }, deps))
    if (!cfg.instagram) results.instagram = { ok: false, skipped: 'Instagram is not set up' }
    else if (!input.shortUrl || !isOwnBlob(input.shortUrl)) results.instagram = { ok: false, skipped: 'no video file' }
    else record('instagram', await sendInstagramReel(cfg, { url: input.shortUrl, caption }, { ...deps, waitMs: 150_000 }))
  }

  if (entry) await saveEntry({ ...entry, results })
  return { results }
}

/** The newest newsroom videos, for the admin and for checks. */
export async function newsroomLog(): Promise<NewsroomLogEntry[]> {
  return loadLog()
}
