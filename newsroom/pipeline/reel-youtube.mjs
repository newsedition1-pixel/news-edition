#!/usr/bin/env node
/**
 * One Reel's YouTube upload (reel-youtube.yml), started by the site's /api/reel-youtube when a daily Reel task has scheduled
 * a Reel for Instagram and Facebook through Metricool (owner 24 Dec 2026: "Wahi Reel bhejo": the same Reel, through the
 * site's YouTube connection, because Metricool's YouTube connection kept hitting its daily upload limit).
 * Inputs (env): REEL_SLUG, REEL_FILE (Google Drive file id, shared "anyone with the link"), REEL_TITLE, REEL_DESCRIPTION,
 * REEL_PUBLISH_AT (ISO UTC slot, or '' for at once). Downloads the MP4, checks it (vertical 1080x1920 H.264, at most 3 minutes),
 * skips it when the channel already has an upload with this article's link (one story, one upload), uploads it scheduled
 * for the slot and reports the result to the site. Plain Node + ffprobe.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { accessToken, hasArticleUpload, latestUploads, uploadToYouTube, youtubeConfigured } from './youtube.mjs'
import { site } from './site.mjs'
import { shortsWait } from './shortsbudget.mjs'
import { QUALITY_EXIT, qualityGate } from './quality.mjs'

const MAX_BYTES = 100 * 1024 * 1024
const slug = (process.env.REEL_SLUG ?? '').trim()
const file = (process.env.REEL_FILE ?? '').trim()
const title = (process.env.REEL_TITLE ?? '').trim()
const description = process.env.REEL_DESCRIPTION ?? ''
const publishAt = (process.env.REEL_PUBLISH_AT ?? '').trim()
const source = (process.env.REEL_SOURCE ?? 'drive').trim() || 'drive'
const branch = (process.env.REEL_BRANCH ?? '').trim()
const wide = (process.env.REEL_SHAPE ?? '').trim() === 'wide'
const repeat = process.env.REEL_REPEAT === '1'
const REPO = 'newsedition1-pixel/news-edition'

async function report(state, extra = {}) {
  await site('/api/reel-youtube/result', { method: 'POST', body: JSON.stringify({ slug, state, ...extra }) }).catch((e) => console.error('Could not report to the site:', e.message))
}

async function main() {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !title) throw new Error('missing or bad inputs')
  if (source === 'repo') {
    // Only an MP4 under media/ on a media/... branch of this repository.
    if (!/^media\/[A-Za-z0-9._\/-]{1,100}$/.test(branch) || branch.includes('..') || !/^media\/[A-Za-z0-9._-]{1,120}\.mp4$/.test(file)) throw new Error('bad repo source')
  } else if (source !== 'drive' || !/^[A-Za-z0-9_-]{20,100}$/.test(file)) throw new Error('missing or bad inputs')
  if (publishAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(publishAt)) throw new Error(`bad publish_at: ${publishAt}`)

  let token = null
  if (youtubeConfigured()) token = await accessToken()
  else {
    const t = await site('/api/newsroom/youtube-token')
    token = t.token ?? null
    if (!token) {
      console.log(`YouTube skipped: ${t.skip ?? 'not connected'}`)
      await report('skipped', { note: t.skip ?? 'YouTube is not connected' })
      return
    }
  }

  const uploads = await latestUploads(token)
  if (!repeat && hasArticleUpload(uploads, slug)) {
    console.log(`Already on YouTube: an upload carries /article/${slug}. Nothing uploaded.`)
    await report('skipped', { note: 'already on the channel' })
    return
  }
  // The daily text-card Reels (shortsbudget.mjs, 1 Jan 2027). A finished news package (from this repository, or 16:9) always goes.
  const wait = wide || source === 'repo' ? null : shortsWait({ kind: 'text', items: uploads })
  if (wait) {
    console.log(`YouTube skipped: ${wait}`)
    await report('skipped', { note: wait })
    return
  }

  const from = source === 'repo'
    ? `https://raw.githubusercontent.com/${REPO}/${branch.split('/').map(encodeURIComponent).join('/')}/${file}`
    : `https://drive.usercontent.google.com/download?id=${encodeURIComponent(file)}&export=download&confirm=t`
  const res = await fetch(from, { redirect: 'follow', signal: AbortSignal.timeout(120_000) })
  if (!res.ok) throw new Error(`download failed (${res.status})`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_BYTES) throw new Error(`file too large (${buf.length} bytes)`)
  if (buf.subarray(4, 8).toString('latin1') !== 'ftyp') throw new Error('the Drive file is not an MP4 (is it shared "anyone with the link"?)')
  mkdirSync('out', { recursive: true })
  const path = 'out/reel.mp4'
  writeFileSync(path, buf)

  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', path]).toString())
  const v = (probe.streams ?? []).find((s) => s.codec_type === 'video')
  const dur = Number(probe.format?.duration ?? 0)
  const [ww, hh] = wide ? [1920, 1080] : [1080, 1920]
  if (!v || v.width !== ww || v.height !== hh) throw new Error(`not a ${ww}x${hh} video (${v ? `${v.width}x${v.height}` : 'no video'})`)
  if (!(dur > 0 && dur <= 180)) throw new Error(`bad length (${dur} s)`)
  console.log(`Reel ok: ${v.codec_name} ${v.width}x${v.height}, ${dur.toFixed(1)} s, ${statSync(path).size} bytes`)

  // The quality check (owner 1 Jan 2027). The Reel was made elsewhere, so it cannot be made again here: it simply stays off YouTube.
  const q = await qualityGate(path, { id: slug, kind: wide ? 'package-wide' : 'textcard', title, description, caption: '', subject: '', script: [], source: '' })
  if (!q.pass) {
    await report('skipped', { note: `did not pass the quality check: ${q.reasons.map((x) => x.what).join('; ').slice(0, 300)}` })
    process.exitCode = q.stopped ? 0 : QUALITY_EXIT
    return
  }

  let r
  try {
    r = await uploadToYouTube(path, { title, description, tags: wide ? ['NewsEdition', 'India News', 'Hindi News'] : ['NewsEdition', 'India News', 'Hindi News', 'Shorts'], lang: 'hi', textLang: 'en', privacy: 'public', publishAt: publishAt || undefined, token, source: 'reel' })
  } catch (e) {
    // The graphic-visuals filter (owner 31 Dec 2026): kept off YouTube on purpose, not a failure.
    if (!e.graphicSkip) throw e
    console.log(`YouTube skipped: ${e.message}`)
    await report('skipped', { note: e.message })
    return
  }
  console.log(`YouTube upload: https://youtu.be/${r.id} (${r.privacy}${r.publishAt ? `, goes public ${r.publishAt}` : ''})`)
  await report('uploaded', { videoId: r.id, note: r.publishAt ? `goes public ${r.publishAt}` : r.privacy })
}

main().catch(async (e) => {
  console.error(`Reel YouTube upload failed: ${e.message}`)
  await report('failed', { note: e.message })
  process.exit(1)
})
