/**
 * One small sender per platform. Each reads its keys from the environment (a platform with no keys
 * is simply not configured and is skipped), takes the fetch function as a parameter so it can be
 * tested without a network, and never throws: the answer is `{ ok, ref | error }`.
 *
 * Telegram     Bot API, a bot that is an admin of the channel.
 * X            POST /2/tweets, OAuth 1.0a with the four keys of the account; a picture or a poll or a video attached.
 * Facebook     Graph API, a Page access token: the cover photo with the text, and the article link as the first
 *              comment (FACEBOOK_POST_STYLE=link brings back the old link post with Facebook's card).
 * Instagram    Graph API, an Instagram professional account linked to the Page: one image post.
 * LinkedIn     REST API (/rest/posts), a Page admin's token with w_organization_social: posts as the company Page.
 * Webhook      Everything as JSON to a Make / Zapier / n8n URL, for any platform not covered above.
 */
import { oauthHeader } from './oauth1'
import type { ComposedPost } from './compose'

export type ChannelName = 'telegram' | 'x' | 'facebook' | 'instagram' | 'linkedin' | 'webhook'

/** Where the feed platforms (Facebook, Instagram) sit in the picture: only top stories go there. */
export const TOP_ONLY: ChannelName[] = ['facebook', 'instagram']

export type XLinkMode = 'always' | 'top' | 'never'

/**
 * photo: the cover photo with the text, the link in the first comment. Facebook shows link posts (posts that send
 * people off Facebook) to very few people: NewsEdition's link posts of 15-21 Dec 2026 reached 1 person each.
 * link: the old link post with Facebook's card.
 */
export type FacebookStyle = 'photo' | 'link'

export interface ChannelConfig {
  telegram?: { token: string; chatId: string }
  x?: { consumerKey: string; consumerSecret: string; token: string; tokenSecret: string }
  facebook?: { pageId: string; token: string }
  instagram?: { accountId: string; token: string }
  /** The LinkedIn company Page (LINKEDIN_ORG_ID) and a Page admin's token (LINKEDIN_ACCESS_TOKEN). */
  linkedin?: { orgId: string; token: string; version: string }
  webhook?: { url: string; secret?: string }
  graphVersion: string
  xLinkMode: XLinkMode
  /** How a story goes to the Facebook Page (FACEBOOK_POST_STYLE, default photo). */
  facebookStyle?: FacebookStyle
}

type Env = Record<string, string | undefined>

export function loadChannelConfig(env: Env): ChannelConfig {
  const v = (k: string) => (env[k] ?? '').trim()
  const cfg: ChannelConfig = {
    graphVersion: v('META_GRAPH_VERSION') || 'v23.0',
    xLinkMode: (['always', 'top', 'never'] as const).find((m) => m === v('X_LINK_MODE')) ?? 'top',
    facebookStyle: v('FACEBOOK_POST_STYLE') === 'link' ? 'link' : 'photo',
  }
  if (v('TELEGRAM_BOT_TOKEN') && v('TELEGRAM_CHAT_ID')) cfg.telegram = { token: v('TELEGRAM_BOT_TOKEN'), chatId: v('TELEGRAM_CHAT_ID') }
  if (v('X_API_KEY') && v('X_API_SECRET') && v('X_ACCESS_TOKEN') && v('X_ACCESS_TOKEN_SECRET')) {
    cfg.x = { consumerKey: v('X_API_KEY'), consumerSecret: v('X_API_SECRET'), token: v('X_ACCESS_TOKEN'), tokenSecret: v('X_ACCESS_TOKEN_SECRET') }
  }
  const metaToken = v('META_PAGE_ACCESS_TOKEN')
  if (metaToken && v('FACEBOOK_PAGE_ID')) cfg.facebook = { pageId: v('FACEBOOK_PAGE_ID'), token: metaToken }
  if (metaToken && v('INSTAGRAM_ACCOUNT_ID')) cfg.instagram = { accountId: v('INSTAGRAM_ACCOUNT_ID'), token: metaToken }
  if (v('LINKEDIN_ACCESS_TOKEN') && (!v('LINKEDIN_ORG_ID') || /^\d+$/.test(v('LINKEDIN_ORG_ID')))) {
    cfg.linkedin = { orgId: v('LINKEDIN_ORG_ID') || '133374707', token: v('LINKEDIN_ACCESS_TOKEN'), version: /^\d{6}$/.test(v('LINKEDIN_API_VERSION')) ? v('LINKEDIN_API_VERSION') : LINKEDIN_VERSION_DEFAULT }
  }
  if (v('SOCIAL_WEBHOOK_URL')) cfg.webhook = { url: v('SOCIAL_WEBHOOK_URL'), secret: v('SOCIAL_WEBHOOK_SECRET') || undefined }
  return cfg
}

export function configuredChannels(cfg: ChannelConfig): ChannelName[] {
  return (['telegram', 'x', 'facebook', 'instagram', 'linkedin', 'webhook'] as const).filter((c) => !!cfg[c])
}

/** Every secret in the config, so error text can be cleaned before it is stored. */
export function secretsOf(cfg: ChannelConfig): string[] {
  return [
    cfg.telegram?.token, cfg.x?.consumerSecret, cfg.x?.token, cfg.x?.tokenSecret, cfg.x?.consumerKey,
    cfg.facebook?.token, cfg.instagram?.token, cfg.linkedin?.token, cfg.webhook?.secret, cfg.webhook?.url,
  ].filter((s): s is string => !!s)
}

export interface SendResult {
  ok: boolean
  ref?: string
  error?: string
  /** Sent, but not exactly as planned (for example without the picture). */
  note?: string
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>

export interface SendDeps {
  fetch: FetchFn
  sleep?: (ms: number) => Promise<void>
}

const TIMEOUT_MS = 12_000
/**
 * A Facebook link post makes Facebook fetch the (just published, so cold) article page for its preview, which
 * can take longer than 12 s: on 22 Nov 2026 article #1688 was logged as FAILED (aborted due to timeout) although
 * the next article went through. The senders run in parallel, so a longer wait delays nothing else.
 */
export const FACEBOOK_TIMEOUT_MS = 40_000

async function call(deps: SendDeps, url: string, init: RequestInit, timeoutMs = TIMEOUT_MS): Promise<{ status: number; body: Record<string, unknown>; text: string; headers?: Record<string, string> }> {
  const res = await deps.fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const headers: Record<string, string> = {}
  res.headers?.forEach?.((v, k) => { headers[k.toLowerCase()] = v })
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(text) as unknown
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>
  } catch {
    /* not JSON */
  }
  return { status: res.status, body, text, headers }
}

function short(s: string): string {
  return s.replace(/\s+/g, ' ').trim().slice(0, 240)
}

function failure(err: unknown): SendResult {
  return { ok: false, error: short(err instanceof Error ? err.message : String(err)) }
}

function form(params: Record<string, string>): { body: string; headers: Record<string, string> } {
  return { body: new URLSearchParams(params).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
}

// ── Telegram ────────────────────────────────────────────────────────────────

/**
 * `replyTo`: the channel message this one answers (the breaking alert of the same story), so the article sits under it.
 */
export async function sendTelegram(cfg: NonNullable<ChannelConfig['telegram']>, post: ComposedPost, deps: SendDeps, opts: { replyTo?: string; html?: boolean } = {}): Promise<SendResult> {
  const api = (method: string) => `https://api.telegram.org/bot${cfg.token}/${method}`
  const reply = opts.replyTo && /^\d+$/.test(opts.replyTo) ? { reply_parameters: { message_id: Number(opts.replyTo), allow_sending_without_reply: true } } : {}
  const mode = opts.html === false ? {} : { parse_mode: 'HTML' }
  const json = (payload: Record<string, unknown>): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, ...reply }) })
  const messageId = (b: Record<string, unknown>) => String((b.result as { message_id?: number } | undefined)?.message_id ?? '')
  try {
    if (post.imageUrl) {
      const r = await call(deps, api('sendPhoto'), json({ chat_id: cfg.chatId, photo: post.imageUrl, caption: post.text, ...mode }))
      if (r.body.ok === true) return { ok: true, ref: messageId(r.body) }
      // The picture could not be fetched or was refused: send the text (Telegram adds the link preview itself).
    }
    const r = await call(deps, api('sendMessage'), json({ chat_id: cfg.chatId, text: post.text, ...mode }))
    if (r.body.ok === true) return { ok: true, ref: messageId(r.body) }
    return { ok: false, error: short(`Telegram ${r.status}: ${String(r.body.description ?? r.text)}`) }
  } catch (err) {
    return failure(err)
  }
}

/** Telegram's limit for a file it fetches from a URL; a bigger video is downloaded here and uploaded (up to 50 MB). */
const TELEGRAM_URL_VIDEO_MAX = 20 * 1024 * 1024
const TELEGRAM_UPLOAD_MAX = 50 * 1024 * 1024

/**
 * A picture or a video (a statement card, a Short) with a plain-text caption (at most 1024 characters, Telegram's limit).
 * Telegram fetches the file from its URL; when it refuses a video (too big for a URL), the file is downloaded and uploaded.
 */
export async function sendTelegramMedia(cfg: NonNullable<ChannelConfig['telegram']>, media: { kind: 'photo' | 'video'; url: string; caption: string }, deps: SendDeps): Promise<SendResult> {
  const api = (method: string) => `https://api.telegram.org/bot${cfg.token}/${method}`
  const method = media.kind === 'photo' ? 'sendPhoto' : 'sendVideo'
  const caption = Array.from(media.caption).slice(0, 1024).join('')
  const messageId = (b: Record<string, unknown>) => String((b.result as { message_id?: number } | undefined)?.message_id ?? '')
  const extra = media.kind === 'video' ? { supports_streaming: true } : {}
  try {
    const r = await call(deps, api(method), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: cfg.chatId, [media.kind]: media.url, caption, ...extra }) }, TIMEOUT_MS * 5)
    if (r.body.ok === true) return { ok: true, ref: messageId(r.body) }
    const first = short(`Telegram ${r.status}: ${String(r.body.description ?? r.text)}`)
    if (media.kind !== 'video') return { ok: false, error: first }
    const res = await deps.fetch(media.url, { signal: AbortSignal.timeout(TIMEOUT_MS * 5) })
    if (!res.ok) return { ok: false, error: `${first}; video download answered ${res.status}` }
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > TELEGRAM_UPLOAD_MAX) return { ok: false, error: `${first}; the video is ${Math.round(bytes.byteLength / 1024 / 1024)} MB` }
    const fd = new FormData()
    fd.append('chat_id', cfg.chatId)
    fd.append('caption', caption)
    fd.append('supports_streaming', 'true')
    fd.append('video', new Blob([bytes as unknown as BlobPart], { type: 'video/mp4' }), 'video.mp4')
    const up = await call(deps, api('sendVideo'), { method: 'POST', body: fd }, TIMEOUT_MS * 10)
    if (up.body.ok === true) return { ok: true, ref: messageId(up.body), ...(bytes.byteLength > TELEGRAM_URL_VIDEO_MAX ? {} : { note: 'uploaded after the URL was refused' }) }
    return { ok: false, error: short(`Telegram ${up.status}: ${String(up.body.description ?? up.text)}`) }
  } catch (err) {
    return failure(err)
  }
}

// ── X ───────────────────────────────────────────────────────────────────────

const X_TWEETS = 'https://api.x.com/2/tweets'
export const X_IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const X_VIDEO_MAX_BYTES = 25 * 1024 * 1024
const X_VIDEO_CHUNK = 4 * 1024 * 1024

type XKeys = NonNullable<ChannelConfig['x']>

function xError(r: { status: number; body: Record<string, unknown>; text: string }): string {
  const why = r.status === 402 ? 'X API credits are used up (buy credits in the X developer console)' : String(r.body.detail ?? r.body.title ?? r.text)
  return short(`X ${r.status}: ${why}`)
}

const signed = (cfg: XKeys, method: string, url: string, params?: Record<string, string>) => oauthHeader({ method, url, params, ...cfg })

/** Downloads a picture or video for upload; a string is the reason it cannot be used. */
async function download(deps: SendDeps, url: string, kind: 'image' | 'video'): Promise<{ bytes: Uint8Array; type: string } | string> {
  const res = await deps.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS * (kind === 'video' ? 3 : 1)) })
  if (!res.ok) return `${kind} download answered ${res.status}`
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const allowed = kind === 'image' ? /^image\/(jpeg|png|gif|webp)$/ : /^video\/mp4$/
  if (!allowed.test(type)) return `${kind} has the type "${type || 'unknown'}"`
  const bytes = new Uint8Array(await res.arrayBuffer())
  const max = kind === 'image' ? X_IMAGE_MAX_BYTES : X_VIDEO_MAX_BYTES
  if (bytes.byteLength === 0) return `${kind} is empty`
  if (bytes.byteLength > max) return `${kind} is larger than ${Math.round(max / 1024 / 1024)} MB`
  return { bytes, type }
}

function multipart(fields: Record<string, string>, file: { name: string; bytes: Uint8Array; type: string }): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  fd.append('media', new Blob([file.bytes as unknown as BlobPart], { type: file.type }), file.name)
  return fd
}

/**
 * Uploads a picture and returns its media id. X is moving media upload to /2/media/upload and says
 * the old v1.1 endpoint will go, so the new one is tried first and the old one is the fallback.
 * (A multipart body is not part of the OAuth 1.0a signature.)
 */
async function uploadXImage(cfg: XKeys, imageUrl: string, deps: SendDeps): Promise<{ id: string } | { error: string }> {
  const img = await download(deps, imageUrl, 'image')
  if (typeof img === 'string') return { error: img }
  const attempts: { url: string; fields: Record<string, string>; id: (b: Record<string, unknown>) => string | undefined }[] = [
    { url: 'https://api.x.com/2/media/upload', fields: { media_category: 'tweet_image', media_type: img.type }, id: (b) => (b.data as { id?: string } | undefined)?.id },
    { url: 'https://upload.twitter.com/1.1/media/upload.json', fields: { media_category: 'tweet_image' }, id: (b) => (typeof b.media_id_string === 'string' ? b.media_id_string : undefined) },
  ]
  const errors: string[] = []
  for (const at of attempts) {
    const r = await call(deps, at.url, { method: 'POST', headers: { Authorization: signed(cfg, 'POST', at.url) }, body: multipart(at.fields, { name: 'cover', bytes: img.bytes, type: img.type }) })
    const id = at.id(r.body)
    if (r.status >= 200 && r.status < 300 && id) return { id: String(id) }
    errors.push(xError(r))
  }
  return { error: errors.join(' | ') }
}

export async function sendX(cfg: XKeys, post: ComposedPost, deps: SendDeps): Promise<SendResult> {
  try {
    const payload: Record<string, unknown> = { text: post.text }
    let note: string | undefined
    if (post.poll && post.poll.options.length >= 2) {
      // A tweet carries a poll or media, never both.
      payload.poll = { options: post.poll.options.slice(0, 4), duration_minutes: Math.min(10080, Math.max(5, Math.round(post.poll.durationMinutes))) }
    } else if (post.imageUrl) {
      const media = await uploadXImage(cfg, post.imageUrl, deps)
      if ('id' in media) payload.media = { media_ids: [media.id] }
      else note = `posted without the picture: ${media.error}`
    }
    const send = (body: Record<string, unknown>) =>
      call(deps, X_TWEETS, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: signed(cfg, 'POST', X_TWEETS) }, body: JSON.stringify(body) })
    let r = await send(payload)
    if (r.status === 400 && payload.media) {
      // X refused the attachment: the story still goes out, as text.
      const { media: _dropped, ...textOnly } = payload
      void _dropped
      note = `posted without the picture: ${xError(r)}`
      r = await send(textOnly)
    }
    const id = (r.body.data as { id?: string } | undefined)?.id
    if (r.status >= 200 && r.status < 300 && id) return note ? { ok: true, ref: id, note: short(note) } : { ok: true, ref: id }
    return { ok: false, error: xError(r) }
  } catch (err) {
    return failure(err)
  }
}

/**
 * A tweet with a video: chunked upload (initialize, append, finalize, wait for X to process it),
 * then the tweet. The video is given as bytes (the daily X video, rendered by the x-video workflow) or as a public URL.
 * Not covered by live tests: run it once by hand and read the result before relying on it.
 */
export async function sendXVideo(cfg: XKeys, input: { text: string; videoUrl?: string; video?: { bytes: Uint8Array; type: string } }, deps: SendDeps): Promise<SendResult> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const base = 'https://api.x.com/2/media/upload'
  try {
    let video: { bytes: Uint8Array; type: string }
    if (input.video) {
      if (input.video.bytes.byteLength === 0 || input.video.bytes.byteLength > X_VIDEO_MAX_BYTES) return { ok: false, error: 'video is empty or too large' }
      video = input.video
    } else if (input.videoUrl) {
      const got = await download(deps, input.videoUrl, 'video')
      if (typeof got === 'string') return { ok: false, error: short(got) }
      video = got
    } else {
      return { ok: false, error: 'no video given' }
    }
    const init = await call(deps, `${base}/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: signed(cfg, 'POST', `${base}/initialize`) },
      body: JSON.stringify({ media_type: video.type, total_bytes: video.bytes.byteLength, media_category: 'tweet_video' }),
    })
    const mediaId = (init.body.data as { id?: string } | undefined)?.id
    if (init.status < 200 || init.status >= 300 || !mediaId) return { ok: false, error: xError(init) }

    const appendUrl = `${base}/${mediaId}/append`
    for (let i = 0, at = 0; at < video.bytes.byteLength; i++, at += X_VIDEO_CHUNK) {
      const chunk = video.bytes.subarray(at, Math.min(at + X_VIDEO_CHUNK, video.bytes.byteLength))
      const r = await call(deps, appendUrl, { method: 'POST', headers: { Authorization: signed(cfg, 'POST', appendUrl) }, body: multipart({ segment_index: String(i) }, { name: 'reel.mp4', bytes: chunk, type: video.type }) })
      if (r.status < 200 || r.status >= 300) return { ok: false, error: xError(r) }
    }

    const finUrl = `${base}/${mediaId}/finalize`
    const fin = await call(deps, finUrl, { method: 'POST', headers: { Authorization: signed(cfg, 'POST', finUrl) } })
    if (fin.status < 200 || fin.status >= 300) return { ok: false, error: xError(fin) }
    let info = (fin.body.data as { processing_info?: { state?: string; check_after_secs?: number } } | undefined)?.processing_info
    for (let tries = 0; info && info.state !== 'succeeded' && tries < 10; tries++) {
      if (info.state === 'failed') return { ok: false, error: 'X could not process the video' }
      await sleep(Math.min(Math.max(info.check_after_secs ?? 2, 1), 5) * 1000)
      const params = { command: 'STATUS', media_id: mediaId }
      const statusUrl = `${base}?command=STATUS&media_id=${mediaId}`
      const st = await call(deps, statusUrl, { method: 'GET', headers: { Authorization: signed(cfg, 'GET', base, params) } })
      info = (st.body.data as { processing_info?: { state?: string; check_after_secs?: number } } | undefined)?.processing_info
    }
    if (info && info.state !== 'succeeded') return { ok: false, error: 'X is still processing the video; try again later' }

    const r = await call(deps, X_TWEETS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: signed(cfg, 'POST', X_TWEETS) },
      body: JSON.stringify({ text: input.text, media: { media_ids: [mediaId] } }),
    })
    const id = (r.body.data as { id?: string } | undefined)?.id
    if (r.status >= 200 && r.status < 300 && id) return { ok: true, ref: id }
    return { ok: false, error: xError(r) }
  } catch (err) {
    return failure(err)
  }
}

// ── Facebook Page ───────────────────────────────────────────────────────────

function graph(cfg: ChannelConfig, path: string): string {
  return `https://graph.facebook.com/${cfg.graphVersion}/${path}`
}

function metaError(r: { status: number; body: Record<string, unknown>; text: string }): string {
  const e = r.body.error as { message?: string; code?: number } | undefined
  return short(`Meta ${r.status}: ${e?.message ?? r.text}${e?.code ? ` (code ${e.code})` : ''}`)
}

/** The line a photo post carries, since its link is in the first comment. */
export const FACEBOOK_LINK_NOTE = 'Full story: link in the first comment.'

export async function sendFacebook(all: ChannelConfig, post: ComposedPost, deps: SendDeps): Promise<SendResult> {
  const cfg = all.facebook
  if (!cfg) return { ok: false, error: 'not configured' }
  try {
    if ((all.facebookStyle ?? 'photo') === 'photo' && post.imageUrl && post.link) {
      const photo = await facebookPhoto(all, cfg, post, deps)
      if (photo.ok) return photo
      // The photo was refused (for example the picture could not be fetched): post the link as before.
      const fallback = await facebookLink(all, cfg, post, deps)
      return fallback.ok ? { ...fallback, note: `posted as a link post: ${photo.error ?? 'the photo was refused'}` } : fallback
    }
    return await facebookLink(all, cfg, post, deps)
  } catch (err) {
    return failure(err)
  }
}

async function facebookLink(all: ChannelConfig, cfg: NonNullable<ChannelConfig['facebook']>, post: ComposedPost, deps: SendDeps): Promise<SendResult> {
  const f = form({ message: post.text, ...(post.link ? { link: post.link } : {}), access_token: cfg.token })
  const r = await call(deps, graph(all, `${cfg.pageId}/feed`), { method: 'POST', ...f }, FACEBOOK_TIMEOUT_MS)
  const id = r.body.id
  if (r.status >= 200 && r.status < 300 && typeof id === 'string') return { ok: true, ref: id }
  return { ok: false, error: metaError(r) }
}

async function facebookPhoto(all: ChannelConfig, cfg: NonNullable<ChannelConfig['facebook']>, post: ComposedPost, deps: SendDeps): Promise<SendResult> {
  const message = `${post.text}\n\n${FACEBOOK_LINK_NOTE}`
  const r = await call(deps, graph(all, `${cfg.pageId}/photos`), { method: 'POST', ...form({ url: post.imageUrl!, message, access_token: cfg.token }) }, FACEBOOK_TIMEOUT_MS)
  const postId = typeof r.body.post_id === 'string' ? r.body.post_id : typeof r.body.id === 'string' ? `${cfg.pageId}_${r.body.id}` : ''
  if (r.status < 200 || r.status >= 300 || !postId) return { ok: false, error: metaError(r) }
  const c = await call(deps, graph(all, `${postId}/comments`), { method: 'POST', ...form({ message: `Read the full story: ${post.link}`, access_token: cfg.token }) })
  if (c.status >= 200 && c.status < 300 && typeof c.body.id === 'string') return { ok: true, ref: postId }
  return { ok: true, ref: postId, note: `the link comment was refused: ${metaError(c)}` }
}

/** A plain text post on the Page (a breaking alert: no picture, no link). */
export async function sendFacebookText(all: ChannelConfig, text: string, deps: SendDeps): Promise<SendResult> {
  const cfg = all.facebook
  if (!cfg) return { ok: false, error: 'not configured' }
  try {
    const r = await call(deps, graph(all, `${cfg.pageId}/feed`), { method: 'POST', ...form({ message: text, access_token: cfg.token }) }, FACEBOOK_TIMEOUT_MS)
    if (r.status >= 200 && r.status < 300 && typeof r.body.id === 'string') return { ok: true, ref: r.body.id }
    return { ok: false, error: metaError(r) }
  } catch (err) {
    return failure(err)
  }
}

/** A comment by the Page under one of its posts (the article's link under the breaking alert of the same story). */
export async function commentFacebook(all: ChannelConfig, postId: string, message: string, deps: SendDeps): Promise<SendResult> {
  const cfg = all.facebook
  if (!cfg) return { ok: false, error: 'not configured' }
  if (!/^[0-9_]+$/.test(postId)) return { ok: false, error: 'not a Facebook post id' }
  try {
    const r = await call(deps, graph(all, `${postId}/comments`), { method: 'POST', ...form({ message, access_token: cfg.token }) })
    if (r.status >= 200 && r.status < 300 && typeof r.body.id === 'string') return { ok: true, ref: r.body.id }
    return { ok: false, error: metaError(r) }
  } catch (err) {
    return failure(err)
  }
}

// ── Instagram ───────────────────────────────────────────────────────────────

export async function sendInstagram(all: ChannelConfig, post: ComposedPost, deps: SendDeps): Promise<SendResult> {
  const cfg = all.instagram
  if (!cfg) return { ok: false, error: 'not configured' }
  if (!post.imageUrl) return { ok: false, error: 'the article has no cover image' }
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)))
  try {
    const created = await call(deps, graph(all, `${cfg.accountId}/media`), {
      method: 'POST',
      ...form({ image_url: post.imageUrl, caption: post.text, access_token: cfg.token }),
    })
    const containerId = created.body.id
    if (created.status < 200 || created.status >= 300 || typeof containerId !== 'string') return { ok: false, error: metaError(created) }

    // An image is usually ready at once; wait briefly for the rest.
    let status = ''
    for (let i = 0; i < 6; i++) {
      const s = await call(deps, graph(all, `${containerId}?fields=status_code&access_token=${encodeURIComponent(cfg.token)}`), { method: 'GET' })
      status = String(s.body.status_code ?? '')
      if (status === 'FINISHED' || status === 'ERROR' || status === 'EXPIRED') break
      await sleep(2000)
    }
    if (status !== 'FINISHED') return { ok: false, error: `Instagram did not accept the image (status ${status || 'unknown'})` }

    const published = await call(deps, graph(all, `${cfg.accountId}/media_publish`), {
      method: 'POST',
      ...form({ creation_id: containerId, access_token: cfg.token }),
    })
    const id = published.body.id
    if (published.status >= 200 && published.status < 300 && typeof id === 'string') return { ok: true, ref: id }
    return { ok: false, error: metaError(published) }
  } catch (err) {
    return failure(err)
  }
}

// ── LinkedIn ────────────────────────────────────────────────────────────────

/** LinkedIn's versioned REST API wants a YYYYMM version header; a version is served for about a year (LINKEDIN_API_VERSION overrides). */
export const LINKEDIN_VERSION_DEFAULT = '202510'
const LI = 'https://api.linkedin.com/rest'
/** LinkedIn's commentary is "little text": these characters must be escaped, or the post is refused or cut. */
const LI_RESERVED = /[\\|{}@\[\]()<>#*_~]/g

/** Text for a LinkedIn post: reserved characters escaped, at most 3,000 characters. */
export function linkedInText(text: string): string {
  return Array.from(text.replace(LI_RESERVED, (c) => `\\${c}`)).slice(0, 3000).join('')
}

type LinkedInCfg = NonNullable<ChannelConfig['linkedin']>

function liHeaders(cfg: LinkedInCfg, json = true): Record<string, string> {
  return { Authorization: `Bearer ${cfg.token}`, 'LinkedIn-Version': cfg.version, 'X-Restli-Protocol-Version': '2.0.0', ...(json ? { 'Content-Type': 'application/json' } : {}) }
}

function liError(r: { status: number; body: Record<string, unknown>; text: string }): string {
  const why = r.status === 401 ? 'the LinkedIn token is invalid or expired (make a new one)' : String(r.body.message ?? r.text)
  return short(`LinkedIn ${r.status}: ${why}`)
}

/** Uploads a picture or a video to LinkedIn for the Page and returns its URN (urn:li:image:… / urn:li:video:…). */
async function uploadLinkedIn(cfg: LinkedInCfg, url: string, kind: 'image' | 'video', deps: SendDeps): Promise<{ urn: string } | { error: string }> {
  const owner = `urn:li:organization:${cfg.orgId}`
  const res = await deps.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS * 5) })
  if (!res.ok) return { error: `${kind} download answered ${res.status}` }
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.byteLength === 0) return { error: `${kind} is empty` }
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim() || (kind === 'image' ? 'image/jpeg' : 'video/mp4')
  if (kind === 'image') {
    const init = await call(deps, `${LI}/images?action=initializeUpload`, { method: 'POST', headers: liHeaders(cfg), body: JSON.stringify({ initializeUploadRequest: { owner } }) })
    const v = init.body.value as { uploadUrl?: string; image?: string } | undefined
    if (init.status >= 300 || !v?.uploadUrl || !v.image) return { error: liError(init) }
    const put = await deps.fetch(v.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': type }, body: bytes as unknown as BodyInit, signal: AbortSignal.timeout(TIMEOUT_MS * 5) })
    if (!put.ok) return { error: `LinkedIn picture upload answered ${put.status}` }
    return { urn: v.image }
  }
  const init = await call(deps, `${LI}/videos?action=initializeUpload`, {
    method: 'POST',
    headers: liHeaders(cfg),
    body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: bytes.byteLength, uploadCaptions: false, uploadThumbnail: false } }),
  })
  const v = init.body.value as { video?: string; uploadToken?: string; uploadInstructions?: { uploadUrl: string; firstByte: number; lastByte: number }[] } | undefined
  if (init.status >= 300 || !v?.video || !v.uploadInstructions?.length) return { error: liError(init) }
  const etags: string[] = []
  for (const part of v.uploadInstructions) {
    const chunk = bytes.subarray(part.firstByte, part.lastByte + 1)
    const put = await deps.fetch(part.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: chunk as unknown as BodyInit, signal: AbortSignal.timeout(TIMEOUT_MS * 5) })
    if (!put.ok) return { error: `LinkedIn video upload answered ${put.status}` }
    etags.push(put.headers.get('etag') ?? '')
  }
  const fin = await call(deps, `${LI}/videos?action=finalizeUpload`, {
    method: 'POST',
    headers: liHeaders(cfg),
    body: JSON.stringify({ finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken ?? '', uploadedPartIds: etags } }),
  })
  if (fin.status >= 300) return { error: liError(fin) }
  // Wait (up to about a minute) until LinkedIn has processed the video; a post with a video still processing is refused.
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  for (let i = 0; i < 12; i++) {
    const st = await call(deps, `${LI}/videos/${encodeURIComponent(v.video)}`, { method: 'GET', headers: liHeaders(cfg, false) })
    const status = String(st.body.status ?? '')
    if (status === 'AVAILABLE') return { urn: v.video }
    if (status === 'PROCESSING_FAILED') return { error: 'LinkedIn could not process the video' }
    await sleep(5000)
  }
  return { urn: v.video }
}

/**
 * One post as the company Page: text, and a picture, a video or an article link (with its cover as thumbnail).
 * When the picture cannot be uploaded the post still goes out with the link or as text.
 */
export async function sendLinkedIn(
  all: ChannelConfig,
  post: { text: string; link?: string | null; title?: string; imageUrl?: string | null; videoUrl?: string | null },
  deps: SendDeps,
): Promise<SendResult> {
  const cfg = all.linkedin
  if (!cfg) return { ok: false, error: 'not configured' }
  try {
    let content: Record<string, unknown> | undefined
    let note: string | undefined
    if (post.videoUrl) {
      const up = await uploadLinkedIn(cfg, post.videoUrl, 'video', deps)
      if ('error' in up) return { ok: false, error: short(up.error) }
      content = { media: { id: up.urn, title: (post.title ?? 'NewsEdition').slice(0, 200) } }
    } else if (post.link) {
      let thumbnail: string | undefined
      if (post.imageUrl) {
        const up = await uploadLinkedIn(cfg, post.imageUrl, 'image', deps)
        if ('urn' in up) thumbnail = up.urn
        else note = `posted without the picture: ${up.error}`
      }
      content = { article: { source: post.link, title: (post.title ?? '').slice(0, 400) || 'NewsEdition', ...(thumbnail ? { thumbnail } : {}) } }
    } else if (post.imageUrl) {
      const up = await uploadLinkedIn(cfg, post.imageUrl, 'image', deps)
      if ('urn' in up) content = { media: { id: up.urn, ...(post.title ? { altText: post.title.slice(0, 4000) } : {}) } }
      else note = `posted without the picture: ${up.error}`
    }
    const r = await call(deps, `${LI}/posts`, {
      method: 'POST',
      headers: liHeaders(cfg),
      body: JSON.stringify({
        author: `urn:li:organization:${cfg.orgId}`,
        commentary: linkedInText(post.text),
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(content ? { content } : {}),
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      }),
    }, TIMEOUT_MS * 3)
    const id = r.headers?.['x-restli-id'] || (typeof r.body.id === 'string' ? r.body.id : '')
    if (r.status >= 200 && r.status < 300) return { ok: true, ref: id || 'posted', ...(note ? { note: short(note) } : {}) }
    return { ok: false, error: liError(r) }
  } catch (err) {
    return failure(err)
  }
}

/** A comment by the Page under one of its posts (the article's link under the breaking alert of the same story). */
export async function commentLinkedIn(all: ChannelConfig, postUrn: string, text: string, deps: SendDeps): Promise<SendResult> {
  const cfg = all.linkedin
  if (!cfg) return { ok: false, error: 'not configured' }
  if (!/^urn:li:(share|ugcPost):\d+$/.test(postUrn)) return { ok: false, error: 'not a LinkedIn post id' }
  try {
    const actor = `urn:li:organization:${cfg.orgId}`
    const r = await call(deps, `${LI}/socialActions/${encodeURIComponent(postUrn)}/comments`, {
      method: 'POST',
      headers: liHeaders(cfg),
      body: JSON.stringify({ actor, object: postUrn, message: { text } }),
    })
    if (r.status >= 200 && r.status < 300) return { ok: true, ref: r.headers?.['x-restli-id'] || 'commented' }
    return { ok: false, error: liError(r) }
  } catch (err) {
    return failure(err)
  }
}

// ── Webhook ─────────────────────────────────────────────────────────────────

export async function sendWebhook(cfg: NonNullable<ChannelConfig['webhook']>, payload: unknown, deps: SendDeps): Promise<SendResult> {
  try {
    const r = await call(deps, cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cfg.secret ? { Authorization: `Bearer ${cfg.secret}` } : {}) },
      body: JSON.stringify(payload),
    })
    if (r.status >= 200 && r.status < 300) return { ok: true }
    return { ok: false, error: short(`Webhook ${r.status}: ${r.text}`) }
  } catch (err) {
    return failure(err)
  }
}
