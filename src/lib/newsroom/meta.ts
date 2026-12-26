/**
 * Video uploads to Meta for the AI newsroom, with the Page token the site already uses for link posts
 * (lib/social/channels.ts): the vertical Short as an Instagram Reel, the 16:9 video as a Facebook Page video.
 * Both take a public HTTPS address of the MP4 (the workflow puts the files in the site's Blob store first).
 * Never throws: the answer is `{ ok, ref | error | pending }`.
 */
import type { ChannelConfig, FetchFn } from '../social/channels'

export interface VideoSendResult {
  ok: boolean
  ref?: string
  error?: string
  /** Instagram is still processing the Reel: finish it later with `finishInstagramReel(containerId)`. */
  pending?: string
  /** Facebook only: what became of the custom thumbnail (the post itself went out either way). */
  thumb?: string
}

/**
 * The cover of a Reel or video (owner 26 Dec 2026, "thumbnail ... apne hisaab se best krdo"): a JPEG address in the site's own
 * Blob store (`coverUrl`, Instagram's cover_url, also the Facebook thumbnail), or a moment of the video (`thumbOffsetMs`,
 * Instagram's thumb_offset) when there is no picture. The caller checks that the address is the site's own.
 */
export interface Cover {
  coverUrl?: string
  thumbOffsetMs?: number
}

/** Instagram's cover fields for a Reel container. */
export function igCoverFields(c: Cover | undefined): Record<string, string> {
  if (c?.coverUrl) return { cover_url: c.coverUrl }
  if (c?.thumbOffsetMs && Number.isFinite(c.thumbOffsetMs) && c.thumbOffsetMs > 0) return { thumb_offset: String(Math.round(c.thumbOffsetMs)) }
  return {}
}

/**
 * Sets a JPEG as the preferred thumbnail of a Facebook Page video or Reel (POST /{video-id}/thumbnails). Best effort: Facebook may
 * still be processing the video; the answer says what happened and never throws.
 */
export async function setFacebookThumbnail(cfg: ChannelConfig, videoId: string, coverUrl: string, deps: Deps): Promise<string> {
  const fb = cfg.facebook
  if (!fb) return 'not configured'
  try {
    const pic = await deps.fetch(coverUrl, { signal: AbortSignal.timeout(30_000) })
    if (!pic.ok) return `cover not fetched (${pic.status})`
    const bytes = await pic.arrayBuffer()
    if (bytes.byteLength > 10 * 1024 * 1024) return 'cover too large'
    const body = new FormData()
    body.append('is_preferred', 'true')
    body.append('access_token', fb.token)
    body.append('source', new Blob([bytes], { type: 'image/jpeg' }), 'cover.jpg')
    const r = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${videoId}/thumbnails`, { method: 'POST', body }, 60_000)
    return ok(r) ? 'set' : metaError(r)
  } catch (err) {
    return short(err instanceof Error ? err.message : String(err))
  }
}

interface Deps {
  fetch: FetchFn
  sleep?: (ms: number) => Promise<void>
  /** How long to wait for Instagram to process the video before handing back `pending`. */
  waitMs?: number
}

const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 240)

async function call(deps: Deps, url: string, init: RequestInit, timeoutMs = 30_000): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
  const res = await deps.fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(text) as unknown
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>
  } catch {
    /* not JSON */
  }
  return { status: res.status, body, text }
}

function metaError(r: { status: number; body: Record<string, unknown>; text: string }): string {
  const e = r.body.error as { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } | undefined
  const detail = e?.error_user_msg ? ` ${e.error_user_msg}` : ''
  return short(`Meta ${r.status}: ${e?.message ?? r.text}${detail}${e?.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''})` : ''}`)
}

const form = (params: Record<string, string>) => ({ body: new URLSearchParams(params).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
const ok = (r: { status: number }) => r.status >= 200 && r.status < 300

/** The 16:9 video on the Facebook Page. */
export async function sendFacebookVideo(cfg: ChannelConfig, video: { url: string; title: string; description: string; coverUrl?: string }, deps: Deps): Promise<VideoSendResult> {
  const fb = cfg.facebook
  if (!fb) return { ok: false, error: 'not configured' }
  try {
    const r = await call(deps, `https://graph-video.facebook.com/${cfg.graphVersion}/${fb.pageId}/videos`, {
      method: 'POST',
      ...form({ file_url: video.url, title: video.title.slice(0, 250), description: video.description, access_token: fb.token }),
    }, 120_000)
    const id = r.body.id
    if (!ok(r) || typeof id !== 'string') return { ok: false, error: metaError(r) }
    return video.coverUrl ? { ok: true, ref: id, thumb: await setFacebookThumbnail(cfg, id, video.coverUrl, deps) } : { ok: true, ref: id }
  } catch (err) {
    return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
  }
}

/** Publishes a Reel whose container is ready, or reports that it is still processing. */
export async function finishInstagramReel(cfg: ChannelConfig, containerId: string, deps: Deps): Promise<VideoSendResult> {
  const ig = cfg.instagram
  if (!ig) return { ok: false, error: 'not configured' }
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)))
  const deadline = Date.now() + (deps.waitMs ?? 150_000)
  try {
    let status = ''
    for (;;) {
      const s = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${containerId}?fields=status_code&access_token=${encodeURIComponent(ig.token)}`, { method: 'GET' })
      status = String(s.body.status_code ?? '')
      if (status === 'FINISHED') break
      if (status === 'ERROR' || status === 'EXPIRED') return { ok: false, error: `Instagram could not process the video (status ${status})` }
      if (Date.now() >= deadline) return { ok: false, pending: containerId }
      await sleep(8000)
    }
    const published = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${ig.accountId}/media_publish`, {
      method: 'POST',
      ...form({ creation_id: containerId, access_token: ig.token }),
    })
    const id = published.body.id
    return ok(published) && typeof id === 'string' ? { ok: true, ref: id } : { ok: false, error: metaError(published) }
  } catch (err) {
    return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
  }
}

/** Creates the Instagram Reel container only (nothing is published yet): `ref` is the container id. */
export async function startInstagramReel(cfg: ChannelConfig, video: { url: string; caption: string; cover?: Cover }, deps: Deps): Promise<VideoSendResult> {
  const ig = cfg.instagram
  if (!ig) return { ok: false, error: 'not configured' }
  try {
    const created = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${ig.accountId}/media`, {
      method: 'POST',
      ...form({ media_type: 'REELS', video_url: video.url, caption: video.caption, share_to_feed: 'true', ...igCoverFields(video.cover), access_token: ig.token }),
    })
    const containerId = created.body.id
    if (ok(created) && typeof containerId === 'string') return { ok: true, ref: containerId }
    // A refused cover never costs the Reel: once more without it.
    if (Object.keys(igCoverFields(video.cover)).length) return startInstagramReel(cfg, { url: video.url, caption: video.caption }, deps)
    return { ok: false, error: metaError(created) }
  } catch (err) {
    return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
  }
}

/** Waits until Instagram has processed a container (FINISHED), without publishing it: for a test run. */
export async function checkInstagramContainer(cfg: ChannelConfig, containerId: string, deps: Deps): Promise<VideoSendResult> {
  const ig = cfg.instagram
  if (!ig) return { ok: false, error: 'not configured' }
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)))
  const deadline = Date.now() + (deps.waitMs ?? 150_000)
  try {
    for (;;) {
      const s = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${containerId}?fields=status_code&access_token=${encodeURIComponent(ig.token)}`, { method: 'GET' })
      const status = String(s.body.status_code ?? '')
      if (status === 'FINISHED') return { ok: true, ref: containerId }
      if (status === 'ERROR' || status === 'EXPIRED') return { ok: false, error: `Instagram could not process the video (status ${status})` }
      if (!ok(s)) return { ok: false, error: metaError(s) }
      if (Date.now() >= deadline) return { ok: false, pending: containerId }
      await sleep(8000)
    }
  } catch (err) {
    return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
  }
}

/** The vertical Short as an Instagram Reel (also shown in the feed). */
export async function sendInstagramReel(cfg: ChannelConfig, video: { url: string; caption: string; cover?: Cover }, deps: Deps): Promise<VideoSendResult> {
  const started = await startInstagramReel(cfg, video, deps)
  if (!started.ok || !started.ref) return started
  return finishInstagramReel(cfg, started.ref, deps)
}

/** A picture (a statement card) as a Facebook Page photo post. */
export async function sendFacebookPhoto(cfg: ChannelConfig, photo: { url: string; message: string }, deps: Deps): Promise<VideoSendResult> {
  const fb = cfg.facebook
  if (!fb) return { ok: false, error: 'not configured' }
  try {
    const r = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${fb.pageId}/photos`, {
      method: 'POST',
      ...form({ url: photo.url, message: photo.message, access_token: fb.token }),
    }, 60_000)
    const id = typeof r.body.post_id === 'string' ? r.body.post_id : r.body.id
    return ok(r) && typeof id === 'string' ? { ok: true, ref: id } : { ok: false, error: metaError(r) }
  } catch (err) {
    return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
  }
}

/** A picture (a statement card) as an Instagram feed post. */
export async function sendInstagramImage(cfg: ChannelConfig, photo: { url: string; caption: string }, deps: Deps): Promise<VideoSendResult> {
  const ig = cfg.instagram
  if (!ig) return { ok: false, error: 'not configured' }
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)))
  try {
    const created = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${ig.accountId}/media`, {
      method: 'POST',
      ...form({ image_url: photo.url, caption: photo.caption, access_token: ig.token }),
    })
    const containerId = created.body.id
    if (!ok(created) || typeof containerId !== 'string') return { ok: false, error: metaError(created) }
    let status = ''
    for (let i = 0; i < 8; i++) {
      const s = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${containerId}?fields=status_code&access_token=${encodeURIComponent(ig.token)}`, { method: 'GET' })
      status = String(s.body.status_code ?? '')
      if (status === 'FINISHED' || status === 'ERROR' || status === 'EXPIRED') break
      await sleep(2000)
    }
    if (status !== 'FINISHED') return { ok: false, error: `Instagram did not accept the picture (status ${status || 'unknown'})` }
    const published = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${ig.accountId}/media_publish`, {
      method: 'POST',
      ...form({ creation_id: containerId, access_token: ig.token }),
    })
    const id = published.body.id
    return ok(published) && typeof id === 'string' ? { ok: true, ref: id } : { ok: false, error: metaError(published) }
  } catch (err) {
    return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
  }
}

/** Posts the Instagram account published through the API in the last 24 hours (Instagram's own count), or null if it would not say. */
export async function instagramPublishingUsage(cfg: ChannelConfig, deps: Deps): Promise<number | null> {
  const ig = cfg.instagram
  if (!ig) return null
  try {
    const r = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${ig.accountId}/content_publishing_limit?fields=quota_usage&access_token=${encodeURIComponent(ig.token)}`, { method: 'GET' })
    const data = (r.body.data as { quota_usage?: number }[] | undefined)?.[0]
    return ok(r) && typeof data?.quota_usage === 'number' ? data.quota_usage : null
  } catch {
    return null
  }
}

/**
 * A vertical clip (a statement card's Reel) as a Facebook Page Reel, through the Reels publishing API: start an upload, let Facebook
 * fetch the MP4 from its public address, then publish it with the caption.
 */
export async function sendFacebookReel(cfg: ChannelConfig, video: { url: string; description: string; coverUrl?: string }, deps: Deps): Promise<VideoSendResult> {
  const fb = cfg.facebook
  if (!fb) return { ok: false, error: 'not configured' }
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)))
  try {
    const base = `https://graph.facebook.com/${cfg.graphVersion}/${fb.pageId}/video_reels`
    const start = await call(deps, base, { method: 'POST', ...form({ upload_phase: 'start', access_token: fb.token }) })
    const videoId = start.body.video_id
    if (!ok(start) || typeof videoId !== 'string') return { ok: false, error: metaError(start) }
    const up = await call(deps, `https://rupload.facebook.com/video-upload/${cfg.graphVersion}/${videoId}`, {
      method: 'POST',
      headers: { Authorization: `OAuth ${fb.token}`, file_url: video.url },
    }, 120_000)
    if (!ok(up)) return { ok: false, error: metaError(up) }
    const finish = await call(deps, base, {
      method: 'POST',
      ...form({ upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: video.description, access_token: fb.token }),
    }, 60_000)
    if (!ok(finish)) return { ok: false, error: metaError(finish) }
    // Facebook processes the Reel after the finish call; a short look says whether it was refused outright.
    for (let i = 0; i < 6; i++) {
      await sleep(5000)
      const s = await call(deps, `https://graph.facebook.com/${cfg.graphVersion}/${videoId}?fields=status&access_token=${encodeURIComponent(fb.token)}`, { method: 'GET' })
      const st = s.body.status as { video_status?: string; processing_phase?: { status?: string; error?: { message?: string } } } | undefined
      if (st?.video_status === 'error' || st?.processing_phase?.status === 'error') return { ok: false, error: short(`Facebook could not process the Reel: ${st?.processing_phase?.error?.message ?? 'error'}`) }
      if (st?.video_status === 'ready' || st?.video_status === 'published') break
    }
    return video.coverUrl ? { ok: true, ref: videoId, thumb: await setFacebookThumbnail(cfg, videoId, video.coverUrl, deps) } : { ok: true, ref: videoId }
  } catch (err) {
    return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
  }
}
