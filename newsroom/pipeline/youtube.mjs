/**
 * YouTube upload for the AI newsroom (YouTube Data API v3, resumable upload).
 * Access: normally a one-hour token from the site (/api/newsroom/youtube-token, after the owner connected the
 * channel once at /api/newsroom/youtube). GitHub secrets YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and
 * YOUTUBE_REFRESH_TOKEN also work, if set.
 * Every upload is declared as containing realistic AI-generated content (status.containsSyntheticMedia), because
 * the anchor is an AI presenter.
 */
import { readFileSync, statSync } from 'node:fs'
import { youtubeGraphicGate } from './graphic.mjs'
import { fetchRetry } from './netretry.mjs'
import { assertPassed } from './quality.mjs'

export function youtubeConfigured(env = process.env) {
  return !!(env.YOUTUBE_CLIENT_ID && env.YOUTUBE_CLIENT_SECRET && env.YOUTUBE_REFRESH_TOKEN)
}

export async function accessToken(env = process.env) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      refresh_token: env.YOUTUBE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.access_token) throw new Error(`YouTube sign-in failed (${res.status}): ${j.error_description ?? j.error ?? 'no token'}`)
  return j.access_token
}

/**
 * The snippet and status YouTube gets with an upload. publishAt (ISO time in UTC) schedules the video: it is uploaded
 * private and YouTube makes it public at that time (the daily Reels go up when their Instagram slot does).
 * textLang is the language of the title and description when it differs from the spoken language (lang).
 */
/**
 * The YouTube "altered or synthetic" answer from REEL_SYNTHETIC (owner 1 Jan 2027, "Sabhi jagah hta do"): 'false' only for a video
 * whose pictures are real footage, plain text or plainly graphic and whose voice, if any, is a generic narrator (no AI person, no
 * altered footage, no realistic made-up scene). Anything else, or not set, is true, so an anchor or AI scene added later stays labelled.
 */
export const syntheticFromEnv = (raw) => String(raw ?? '').trim().toLowerCase() !== 'false'

export function uploadMeta({ title, description, tags = [], lang, textLang, privacy = 'private', publishAt, synthetic = true }) {
  // synthetic: false only for uploads with no AI-made picture, voice or person (the statement cards: a real photo, the leader's
  // own words in text, music composed in code), so YouTube does not put the "altered or synthetic" label on them.
  const status = { privacyStatus: publishAt ? 'private' : privacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: synthetic !== false, embeddable: true }
  if (publishAt) status.publishAt = publishAt
  return {
    snippet: {
      title: title.slice(0, 100),
      description: description.slice(0, 4900),
      tags: tags.slice(0, 15),
      categoryId: '25', // News & Politics
      defaultLanguage: textLang ?? lang,
      defaultAudioLanguage: lang,
    },
    status,
  }
}

/**
 * Uploads one MP4 and returns its video id.
 * privacy: 'private' | 'unlisted' | 'public'. Note: until Google audits the API project, YouTube keeps
 * every API upload private, whatever is asked here.
 * Every upload first passes the graphic-visuals filter (graphic.mjs; owner 31 Dec 2026 "filter lagao"): frames with blood,
 * injured people, dead bodies or clear violence throw GraphicSkip (err.graphicSkip) and nothing is uploaded. graphicCheck: false
 * only for the statement cards (a licensed portrait and text, no footage). source names the path in the Admin log.
 * A public (or scheduled) upload must have passed the quality gate in this run (quality.mjs, owner 1 Jan 2027): call qualityGate
 * on the very file first. Private and unlisted uploads, which only the owner sees, need no pass.
 */
export async function uploadToYouTube(file, { title, description, tags = [], lang, textLang, privacy = 'private', publishAt, synthetic, token: given, graphicCheck = true, source = '' }, env = process.env) {
  if (privacy === 'public' || publishAt) assertPassed(file)
  if (graphicCheck) await youtubeGraphicGate(file, { title, description, source }, env)
  const token = given ?? (await accessToken(env))
  const size = statSync(file).size
  const meta = uploadMeta({ title, description, tags, lang, textLang, privacy, publishAt, synthetic })
  const start = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify(meta),
  })
  const location = start.headers.get('location')
  if (!start.ok || !location) throw new Error(`YouTube upload could not start (${start.status}): ${(await start.text()).slice(0, 300)}`)
  const put = await fetch(location, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size) },
    body: readFileSync(file),
  })
  const j = await put.json().catch(() => ({}))
  if (!put.ok || !j.id) throw new Error(`YouTube upload failed (${put.status}): ${JSON.stringify(j.error ?? j).slice(0, 300)}`)
  return { id: j.id, privacy: j.status?.privacyStatus ?? privacy, publishAt: j.status?.publishAt ?? publishAt ?? null }
}

/**
 * Which file of a newsroom slot goes to YouTube. One upload per story: the channel used to get the 16:9 video and
 * a Short of the same story seconds apart, which YouTube can read as repetitive content, and the two split the
 * views (owner 23 Dec 2026: "ek story ek hi baar"). format 'short' (the default) sends the first Short, because the
 * channel's Hindi Shorts get far more views than its 16:9 videos; 'long' sends the 16:9 video. With no Short
 * rendered, the video goes.
 */
export function youtubePick(format, shortCount) {
  const asked = String(format ?? '').trim().toLowerCase() === 'long' ? 'long' : 'short'
  return asked === 'short' && shortCount > 0 ? 'short' : 'long'
}

/** The statement-card Shorts carry the leader's words in curly quotes in the title: `Name: “words” #Shorts`. */
// A long quote is cut at 92 characters, so its closing mark may be missing: the opening mark after the name is enough.
export const QUOTE_TITLE = /:\s*“/

/**
 * The start of the current YouTube quota day (it resets at midnight Pacific time) as epoch ms.
 * Pacific is UTC-8, or UTC-7 from the second Sunday of March to the first Sunday of November.
 */
export function quotaDayStart(now = new Date()) {
  const y = now.getUTCFullYear()
  const nthSunday = (month, n) => {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay()
    return 1 + ((7 - first) % 7) + (n - 1) * 7
  }
  const dstStart = Date.UTC(y, 2, nthSunday(2, 2), 10) // 2 AM PST = 10:00 UTC
  const dstEnd = Date.UTC(y, 10, nthSunday(10, 1), 9) // 2 AM PDT = 09:00 UTC
  const offsetH = now.getTime() >= dstStart && now.getTime() < dstEnd ? 7 : 8
  const local = new Date(now.getTime() - offsetH * 3_600_000)
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + offsetH * 3_600_000
}

/** How many of these uploads (playlistItems of the channel's uploads list) are statement-card Shorts of this quota day. */
export function quoteShortsToday(items, now = new Date()) {
  const start = quotaDayStart(now)
  return items.filter((it) => {
    const s = it?.snippet ?? {}
    const at = Date.parse(it?.contentDetails?.videoPublishedAt ?? s.publishedAt ?? '')
    return Number.isFinite(at) && at >= start && QUOTE_TITLE.test(s.title ?? '')
  }).length
}

/** When the latest statement-card Short of these uploads (playlistItems) went up, as epoch ms, or null. */
export function lastQuoteShortAt(items) {
  let last = null
  for (const it of items) {
    const s = it?.snippet ?? {}
    const at = Date.parse(it?.contentDetails?.videoPublishedAt ?? s.publishedAt ?? '')
    if (Number.isFinite(at) && QUOTE_TITLE.test(s.title ?? '') && (last === null || at > last)) last = at
  }
  return last
}

/**
 * Why a statement card does not go up as a Short now, or null when it may (owner 25 Dec 2026, "bus growth do": on 24 Dec the
 * day's first five statement Shorts got 437-1,049 views and every later one 0-4). perDay and gapMin come from the daily tuner
 * through the card; cap is the QUOTE_CARDS_YT_PER_DAY ceiling. The card still goes to every other handle.
 */
export function quoteShortWait({ done, lastAt, perDay, gapMin, cap, now = Date.now() }) {
  const limit = Math.min(cap, Number.isFinite(perDay) && perDay > 0 ? perDay : cap)
  if (done >= limit) return `${done} statement Shorts already this YouTube day (limit ${limit})`
  if (lastAt !== null && Number.isFinite(gapMin) && gapMin > 0 && now - lastAt < gapMin * 60_000) {
    return `last statement Short ${Math.round((now - lastAt) / 60_000)} min ago (gap ${gapMin} min)`
  }
  return null
}

/** The line a statement Short's YouTube description gets before the site address: why to subscribe, and a question to answer. */
export const QUOTE_SHORT_CTA = ['ऐसे ही नेताओं के ताज़ा बयान रोज़ देखने के लिए NewsEdition को सब्सक्राइब करें।', 'आप इस बयान से सहमत हैं? कमेंट में अपनी राय लिखिए।']

/** A statement card's caption as a YouTube description: the card's own caption with the subscribe line and question added. */
export function quoteShortDescription(caption) {
  const lines = String(caption ?? '').split('\n')
  const i = lines.findIndex((l) => l.startsWith('ताज़ा खबरें'))
  if (i >= 0) lines.splice(i, 0, ...QUOTE_SHORT_CTA)
  else lines.splice(Math.min(2, lines.length), 0, '', ...QUOTE_SHORT_CTA)
  return lines.join('\n')
}

/** Search tags of a statement Short: the leader's name in both scripts and what viewers search for. */
export function quoteShortTags(card) {
  return [...new Set(['NewsEdition', card?.name, card?.nameEn, 'Hindi News', 'हिंदी समाचार', 'ताज़ा खबर', 'नेताओं के बयान', 'बयान', 'राजनीति'].filter(Boolean))]
}

/** True when one of these uploads (playlistItems) already carries this article's link in its description: one story, one upload. */
export function hasArticleUpload(items, slug) {
  const link = `/article/${slug}`
  return items.some((it) => {
    const d = String(it?.snippet?.description ?? '')
    const i = d.indexOf(link)
    return i >= 0 && !/[a-z0-9-]/.test(d.charAt(i + link.length))
  })
}

/** The channel's latest uploads (2 quota units: the channel, then one page of its uploads list). */
export async function latestUploads(token, max = 50) {
  const ch = await fetchRetry('https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true', { headers: { Authorization: `Bearer ${token}` } })
  const cj = await ch.json().catch(() => ({}))
  const list = cj.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
  if (!ch.ok || !list) throw new Error(`YouTube channel lookup failed (${ch.status})`)
  const q = new URLSearchParams({ part: 'snippet,contentDetails', playlistId: list, maxResults: String(max) })
  const res = await fetchRetry(`https://www.googleapis.com/youtube/v3/playlistItems?${q}`, { headers: { Authorization: `Bearer ${token}` } })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`YouTube uploads list failed (${res.status})`)
  return j.items ?? []
}

/**
 * A statement Short's title: `Name: “words” #Shorts`, at most 100 characters. A long quote is cut at a word with "…" inside the
 * quotation marks (24 Dec 2026: titles were cut in the middle of a word), so the title still reads as a whole.
 */
export function quoteShortTitle(name, quote, max = 100) {
  const tail = ' #Shorts'
  const full = `${name}: “${quote}”`
  if (full.length + tail.length <= max) return full + tail
  const room = max - tail.length - `${name}: “…”`.length
  let cut = quote.slice(0, Math.max(0, room))
  const sp = cut.lastIndexOf(' ')
  if (sp > room * 0.5) cut = cut.slice(0, sp)
  return `${name}: “${cut.replace(/[\s,.;:–-]+$/, '')}…”${tail}`
}

/**
 * Adds a video to the channel's public playlist with this exact title, making the playlist first if it is not there (the IANS
 * category playlists, ians/category.mjs, 31 Dec 2026). Needs the YouTube "manage" permission; a 403 throws with err.status 403.
 * Returns { playlistId, made }.
 */
export async function addToPlaylist(token, { title, description }, videoId) {
  const call = async (path, init = {}) => {
    // Reads may be tried again on a failed connection; a write is sent once, so a video is never added twice.
    const headers = { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) }
    const res = init.method === 'POST'
      ? await fetch(`https://www.googleapis.com/youtube/v3/${path}`, { ...init, headers, signal: AbortSignal.timeout(30_000) })
      : await fetchRetry(`https://www.googleapis.com/youtube/v3/${path}`, { ...init, headers, timeoutMs: 30_000 })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(`YouTube ${path.split('?')[0]} ${res.status}: ${j.error?.message ?? ''}`.slice(0, 240)), { status: res.status })
    return j
  }
  let pl = null
  let page = ''
  for (let i = 0; i < 4 && !pl; i++) {
    const j = await call(`playlists?part=snippet&mine=true&maxResults=50${page ? `&pageToken=${page}` : ''}`)
    pl = (j.items ?? []).find((x) => x.snippet?.title === title) ?? null
    if (!j.nextPageToken) break
    page = j.nextPageToken
  }
  let made = false
  if (!pl) {
    pl = await call('playlists?part=snippet,status', { method: 'POST', body: JSON.stringify({ snippet: { title, description, defaultLanguage: 'hi' }, status: { privacyStatus: 'public' } }) })
    made = true
  }
  await call('playlistItems?part=snippet', { method: 'POST', body: JSON.stringify({ snippet: { playlistId: pl.id, resourceId: { kind: 'youtube#video', videoId } } }) })
  return { playlistId: pl.id, made }
}
