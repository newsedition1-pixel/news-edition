/**
 * Stories through Meta's Graph API (checked against Meta's own pages, 1 Jan 2027). Same manners as lib/newsroom/meta.ts: `fetch` is
 * handed in, nothing throws, the answer is { ok, ref | error | pending }.
 *  - Instagram: a container with media_type STORIES and image_url or video_url, then media_publish. No caption, link or sticker.
 *  - Facebook picture: the photo is uploaded unpublished (/photos, published=false), then /photo_stories takes its id.
 *  - Facebook video: /video_stories start, the file fetched by Facebook from its address, then finish. Media of a published post
 *    cannot be used again, so the file is always handed over anew.
 */
import { finishInstagramReel, type VideoSendResult } from '../newsroom/meta'
import type { ChannelConfig, FetchFn } from './channels'
import type { StoryNet } from './stories'

interface Deps {
  fetch: FetchFn
  sleep?: (ms: number) => Promise<void>
  waitMs?: number
}
type Answer = { status: number; body: Record<string, unknown>; text: string }

const short = (s: string) => s.replace(/access_token=[^&\s"']+/gi, 'access_token=***').replace(/\s+/g, ' ').trim().slice(0, 240)
const ok = (r: Answer) => r.status >= 200 && r.status < 300
const form = (params: Record<string, string>) => ({ body: new URLSearchParams(params).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })

async function call(deps: Deps, url: string, init: RequestInit, timeoutMs = 30_000): Promise<Answer> {
  const res = await deps.fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    const v = JSON.parse(text) as unknown
    if (v && typeof v === 'object') body = v as Record<string, unknown>
  } catch { /* not JSON */ }
  return { status: res.status, body, text }
}

function metaError(r: Answer): string {
  const e = r.body.error as { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } | undefined
  return short(`Meta ${r.status}: ${e?.message ?? r.text}${e?.error_user_msg ? ` ${e.error_user_msg}` : ''}${e?.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''})` : ''}`)
}
const failure = (err: unknown): VideoSendResult => ({ ok: false, error: short(err instanceof Error ? err.message : String(err)) })

export interface StoryMedia {
  kind: 'video' | 'picture'
  url: string
}

export async function sendInstagramStory(cfg: ChannelConfig, media: StoryMedia, deps: Deps): Promise<VideoSendResult> {
  const ig = cfg.instagram
  if (!ig) return { ok: false, error: 'not configured' }
  try {
    const made = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${ig.accountId}/media`, {
      method: 'POST',
      ...form({ media_type: 'STORIES', [media.kind === 'video' ? 'video_url' : 'image_url']: media.url, access_token: ig.token }),
    })
    const id = made.body.id
    if (!ok(made) || typeof id !== 'string') return { ok: false, error: metaError(made) }
    return await finishInstagramStory(cfg, id, deps)
  } catch (err) {
    return failure(err)
  }
}

/** Waits for Instagram to work the file through, then publishes it: the same two calls as for a Reel. */
export const finishInstagramStory = finishInstagramReel

export async function sendFacebookStory(cfg: ChannelConfig, media: StoryMedia, deps: Deps): Promise<VideoSendResult> {
  const fb = cfg.facebook
  if (!fb) return { ok: false, error: 'not configured' }
  const page = `https://graph.facebook.com/${cfg.graphVersion}/${fb.pageId}`
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)))
  const done = (r: Answer, fallback: string): VideoSendResult => (ok(r) && r.body.success !== false ? { ok: true, ref: String(r.body.post_id ?? fallback) } : { ok: false, error: metaError(r) })
  try {
    if (media.kind === 'picture') {
      const up = await call(deps, `${page}/photos`, { method: 'POST', ...form({ url: media.url, published: 'false', access_token: fb.token }) }, 60_000)
      if (!ok(up) || typeof up.body.id !== 'string') return { ok: false, error: metaError(up) }
      return done(await call(deps, `${page}/photo_stories`, { method: 'POST', ...form({ photo_id: up.body.id, access_token: fb.token }) }, 60_000), up.body.id)
    }
    const start = await call(deps, `${page}/video_stories`, { method: 'POST', ...form({ upload_phase: 'start', access_token: fb.token }) })
    const videoId = start.body.video_id
    if (!ok(start) || typeof videoId !== 'string') return { ok: false, error: metaError(start) }
    // Only Facebook's own upload host gets the token, whatever address the answer names.
    const given = typeof start.body.upload_url === 'string' ? start.body.upload_url : ''
    const target = /^https:\/\/rupload\.facebook\.com\//.test(given) ? given : `https://rupload.facebook.com/video-upload/${cfg.graphVersion}/${videoId}`
    const up = await call(deps, target, { method: 'POST', headers: { Authorization: `OAuth ${fb.token}`, file_url: media.url } }, 120_000)
    if (!ok(up)) return { ok: false, error: metaError(up) }
    const end = done(await call(deps, `${page}/video_stories`, { method: 'POST', ...form({ upload_phase: 'finish', video_id: videoId, access_token: fb.token }) }, 60_000), videoId)
    if (!end.ok) return end
    // Facebook works the video through after the finish call; a short look says whether it was refused.
    for (let i = 0; i < 6; i++) {
      await sleep(5000)
      const s = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${videoId}?fields=status&access_token=${encodeURIComponent(fb.token)}`, { method: 'GET' }).catch(() => null)
      const st = s?.body.status as { video_status?: string; processing_phase?: { status?: string; error?: { message?: string } } } | undefined
      if (st?.video_status === 'error' || st?.processing_phase?.status === 'error') return { ok: false, error: short(`Facebook could not process the story: ${st?.processing_phase?.error?.message ?? 'error'}`) }
      if (st?.video_status === 'ready') break
    }
    return end
  } catch (err) {
    return failure(err)
  }
}

export interface PostLook {
  /** The post was taken down (by the owner, or swapped for a better version): it must not come back as a story. */
  gone: boolean
  likes?: number
  comments?: number
}

/** Is the post still up, and how do people like it? When Meta does not answer clearly the post counts as up. */
export async function lookAtPost(cfg: ChannelConfig, net: StoryNet, ref: string, deps: Deps): Promise<PostLook> {
  const keys = net === 'instagram' ? cfg.instagram : cfg.facebook
  if (!keys || !/^[0-9_]+$/.test(ref)) return { gone: false }
  const ask = (fields: string) => call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${ref}?fields=${fields}&access_token=${encodeURIComponent(keys.token)}`, { method: 'GET' }, 15_000)
  try {
    const r = await ask(net === 'instagram' ? 'id,like_count,comments_count' : 'id')
    if (ok(r)) return { gone: false, ...(typeof r.body.like_count === 'number' ? { likes: r.body.like_count } : {}), ...(typeof r.body.comments_count === 'number' ? { comments: r.body.comments_count } : {}) }
    // 100/33: "Object with ID ... does not exist".
    const e = r.body.error as { code?: number; error_subcode?: number } | undefined
    return { gone: e?.code === 100 && e.error_subcode === 33 }
  } catch {
    return { gone: false }
  }
}
