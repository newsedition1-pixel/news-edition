#!/usr/bin/env node
/**
 * Daily YouTube tuner (owner 24 Dec 2026: "YouTube par konsi video/shorts home par aani chahiye ye tum khud automatic adjust krte
 * rha krna ... followers / views highest growth k liye jo kr sakte kro"). YouTube decides its own Home feed; this run steers what we
 * control, within the owner's rules (YouTube Hindi only, licensed photos, at most 20 statement Shorts a day):
 *  1. reads the channel's uploads of the last 14 days with their public counts (YouTube Data API, a few quota units);
 *  2. sends them to the site (/api/youtube/tuning), which turns them into weights: leaders whose statement Shorts do well come
 *     first in the card picker, and the newsroom cuts shorter Shorts while its long ones lag (src/lib/youtube/tuning.ts);
 *  3. when the channel connection allows it (YouTube reconnected with the "manage" permission on the site), keeps two public
 *     playlists filled ("नेताओं के बयान", "उत्तर प्रदेश की खबरें") and sets the week's best video as the channel trailer for
 *     visitors who have not subscribed. Without that permission it only reports that a reconnect is needed.
 * Plain Node. YT_TUNER_EDITS=off skips step 3; YT_TUNER_DRY=1 reads and reports only (no site write, no channel change).
 */
import { appendFileSync } from 'node:fs'
import { site } from './site.mjs'
import { QUOTE_TITLE } from './youtube.mjs'
import { CATEGORIES, playlistsOn, uploadCategory } from '../ians/category.mjs'

const DRY = process.env.YT_TUNER_DRY === '1'
const EDITS = !DRY && process.env.YT_TUNER_EDITS !== 'off'
const WINDOW_MS = 14 * 86_400_000
const MAX_INSERTS = 30
const log = (...a) => console.log('[tuner]', ...a)
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)

export const PLAYLISTS = [
  { title: 'नेताओं के बयान | NewsEdition', description: 'नेताओं के ताज़ा बयान, उनके अपने शब्दों में। NewsEdition', match: (t) => QUOTE_TITLE.test(t) },
  {
    title: 'उत्तर प्रदेश की खबरें | NewsEdition',
    description: 'उत्तर प्रदेश की ताज़ा खबरें हिंदी में। NewsEdition',
    match: (t) => /उत्तर प्रदेश|यूपी|लखनऊ|कानपुर|वाराणसी|प्रयागराज|आगरा|मेरठ|गोरखपुर|अयोध्या|नोएडा|गाजियाबाद|गाज़ियाबाद|बरेली|अलीगढ़|मथुरा|योगी आदित्यनाथ|अखिलेश यादव|मायावती/.test(t),
  },
]

/**
 * The IANS category playlists (owner 31 Dec 2026: "Playlist plan banao", in place of separate Entertainment / Sports / Political
 * Edition handles): every IANS Short of the window goes into मनोरंजन, खेल or राजनीति by its category (ians/category.mjs); one
 * that fits none stays only in the uploads. reel-post.mjs adds new Shorts right after upload; this fills what it missed and the
 * Shorts posted before. Left out when IANS_PLAYLISTS=off.
 */
export const categoryPlaylists = (env = process.env) => (playlistsOn(env)
  ? Object.entries(CATEGORIES).map(([k, c]) => ({ title: c.title, description: c.description, match: (_t, v) => v?.cat === k }))
  : [])

/** ISO 8601 duration (PT1M2S) in seconds. */
export function isoSeconds(d) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d ?? '')
  if (!m) return 0
  return (Number(m[1] ?? 0) * 86400) + (Number(m[2] ?? 0) * 3600) + (Number(m[3] ?? 0) * 60) + Number(m[4] ?? 0)
}

async function yt(token, path, init = {}) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: AbortSignal.timeout(30_000),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) {
    const reason = j.error?.errors?.[0]?.reason ?? ''
    const err = new Error(`YouTube ${path.split('?')[0]} ${res.status} ${reason}: ${j.error?.message ?? ''}`.slice(0, 300))
    err.status = res.status
    err.reason = reason
    throw err
  }
  return j
}

async function recentUploads(token, now = Date.now()) {
  const ch = await yt(token, 'channels?part=contentDetails&mine=true')
  const list = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
  if (!list) throw new Error('no uploads list for this channel')
  const ids = []
  let page = ''
  for (let i = 0; i < 6; i++) {
    const j = await yt(token, `playlistItems?part=contentDetails&maxResults=50&playlistId=${list}${page ? `&pageToken=${page}` : ''}`)
    const items = j.items ?? []
    for (const it of items) {
      const at = Date.parse(it.contentDetails?.videoPublishedAt ?? '')
      if (Number.isFinite(at) && now - at <= WINDOW_MS) ids.push(it.contentDetails.videoId)
    }
    const oldest = Math.min(...items.map((it) => Date.parse(it.contentDetails?.videoPublishedAt ?? '') || now))
    if (!j.nextPageToken || now - oldest > WINDOW_MS) break
    page = j.nextPageToken
  }
  const videos = []
  for (let i = 0; i < ids.length; i += 50) {
    const j = await yt(token, `videos?part=snippet,statistics,contentDetails,status&id=${ids.slice(i, i + 50).join(',')}`)
    for (const v of j.items ?? []) {
      if (v.status?.privacyStatus !== 'public') continue
      videos.push({
        cat: uploadCategory({ title: v.snippet?.title, description: v.snippet?.description }),
        id: v.id,
        title: v.snippet?.title ?? '',
        publishedAt: v.snippet?.publishedAt ?? '',
        views: Number(v.statistics?.viewCount ?? 0),
        likes: Number(v.statistics?.likeCount ?? 0),
        durationS: isoSeconds(v.contentDetails?.duration),
      })
    }
  }
  return videos
}

async function keepPlaylists(token, videos) {
  const mine = await yt(token, 'playlists?part=snippet&mine=true&maxResults=50')
  let inserts = 0
  for (const p of [...PLAYLISTS, ...categoryPlaylists()]) {
    let pl = (mine.items ?? []).find((x) => x.snippet?.title === p.title)
    if (!pl) {
      pl = await yt(token, 'playlists?part=snippet,status', {
        method: 'POST',
        body: JSON.stringify({ snippet: { title: p.title, description: p.description, defaultLanguage: 'hi' }, status: { privacyStatus: 'public' } }),
      })
      log(`playlist made: ${p.title}`)
    }
    const have = new Set()
    let page = ''
    for (let i = 0; i < 4; i++) {
      const j = await yt(token, `playlistItems?part=contentDetails&maxResults=50&playlistId=${pl.id}${page ? `&pageToken=${page}` : ''}`)
      for (const it of j.items ?? []) have.add(it.contentDetails?.videoId)
      if (!j.nextPageToken) break
      page = j.nextPageToken
    }
    const add = videos.filter((v) => p.match(v.title, v) && !have.has(v.id)).sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt))
    for (const v of add) {
      if (inserts >= MAX_INSERTS) break
      await yt(token, 'playlistItems?part=snippet', { method: 'POST', body: JSON.stringify({ snippet: { playlistId: pl.id, resourceId: { kind: 'youtube#video', videoId: v.id } } }) })
      inserts++
    }
    summary(`- playlist "${p.title}": ${add.length} new videos to add (${Math.min(add.length, MAX_INSERTS)} added this run at most)`)
  }
  return inserts
}

/**
 * Channel keywords for YouTube search (a third of the channel's views came from search in Dec 2026). Set only when the channel
 * has none, so words the owner writes in YouTube Studio stay.
 */
export const CHANNEL_KEYWORDS = 'NewsEdition "Hindi News" "हिंदी समाचार" "ताज़ा खबर" "नेताओं के बयान" "उत्तर प्रदेश" "UP News" "यूपी न्यूज़" राजनीति "Breaking News"'

async function setTrailer(token, best) {
  const ch = await yt(token, 'channels?part=brandingSettings&mine=true')
  const c = ch.items?.[0]
  if (!c) return 'channel not found'
  const cur = c.brandingSettings?.channel ?? {}
  const trailer = best?.id && cur.unsubscribedTrailer !== best.id ? best.id : null
  const keywords = String(cur.keywords ?? '').trim() ? null : CHANNEL_KEYWORDS
  if (!trailer && !keywords) return best?.id ? `trailer already ${best.id}, keywords kept` : 'no best video this week, keywords kept'
  const channel = { ...cur, ...(trailer ? { unsubscribedTrailer: trailer } : {}), ...(keywords ? { keywords } : {}) }
  const brandingSettings = { ...c.brandingSettings, channel }
  delete brandingSettings.image
  delete brandingSettings.hints
  await yt(token, 'channels?part=brandingSettings', { method: 'PUT', body: JSON.stringify({ id: c.id, brandingSettings }) })
  return [trailer ? `trailer set to ${best.id} (${best.title})` : 'trailer kept', keywords ? 'channel keywords set' : 'keywords kept'].join('; ')
}

async function main() {
  const t = await site('/api/newsroom/youtube-token')
  if (!t.token) {
    log(`YouTube is not connected: ${t.skip ?? 'no token'}`)
    summary(`YouTube is not connected: ${t.skip ?? 'no token'}`)
    return
  }
  const videos = await recentUploads(t.token)
  log(`${videos.length} public uploads in the last 14 days`)
  if (!videos.length) return
  let tuning
  if (DRY) {
    log('dry run: weights not saved')
    summary(`Dry run: ${videos.length} uploads read, nothing saved or changed`)
    return
  }
  tuning = (await site('/api/youtube/tuning', { method: 'POST', body: JSON.stringify({ videos: videos.map(({ cat, ...v }) => v) }) })).tuning
  summary('### YouTube tuning')
  for (const line of tuning.report ?? []) {
    log(line)
    summary(`- ${line}`)
  }
  if (!EDITS) return
  try {
    const n = await keepPlaylists(t.token, videos)
    log(`playlists: ${n} videos added`)
    const tr = await setTrailer(t.token, tuning.best)
    log(tr)
    summary(`- ${tr}`)
  } catch (e) {
    if (e.status === 403) {
      const note = 'Playlists and trailer need the YouTube "manage" permission: reconnect YouTube once at /api/newsroom/youtube on the site.'
      log(note, e.message)
      summary(`- ${note}`)
    } else throw e
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error('[tuner] FAILED', e.message)
    process.exitCode = 1
  })
}
