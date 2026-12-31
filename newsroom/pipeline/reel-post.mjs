#!/usr/bin/env node
/**
 * One daily Reel posted by the site itself, without Metricool (reel-post.yml; owner 26 Dec 2026: "Metri cool ka another option
 * dekho jo free me ho jaye", then "Haan, bana do"). Started by the site's /api/reel-youtube with social=1.
 * Inputs (env): REEL_SLUG, REEL_FILE (Google Drive file id, shared "anyone with the link", or package:<name>.mp4, reelfile.mjs), REEL_TITLE (YouTube), REEL_DESCRIPTION
 * (YouTube), REEL_CAPTION (Instagram and Facebook), REEL_PUBLISH_AT (ISO UTC slot, or '' for at once), REEL_YOUTUBE ('false' =
 * no YouTube upload), REEL_TEST=1 (download, check, Blob, an Instagram container that is processed but never published; nothing
 * is posted anywhere).
 * Steps: download and check the MP4 (1080x1920, at most 3 minutes); YouTube Short uploaded scheduled for the slot (skipped when the
 * channel already has an upload with this article's link); the MP4 in the site's Blob store; wait for the slot; Instagram Reel and
 * Facebook Reel through the site (/api/reel-post/publish), which checks the social mode and Instagram's 24-hour limit.
 * Cover (owner 26 Dec 2026, "thumbnail ... apne hisaab se best krdo"): package/cover.py draws the headline over a darkened frame of
 * the Reel (NewsEdition look, inside the Instagram grid's 3:4); it is the Instagram cover and the Facebook thumbnail. No cover, no
 * problem: the Reel still goes out with Instagram's own first frame.
 */
import { fileUrl } from './reelfile.mjs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { accessToken, addToPlaylist, hasArticleUpload, latestUploads, syntheticFromEnv, uploadToYouTube, youtubeConfigured } from './youtube.mjs'
import { CATEGORIES, categoryFromDescription, isIansShort, playlistsOn } from '../ians/category.mjs'
import { site } from './site.mjs'
import { graphicFilterOn } from './graphic.mjs'

const MAX_BYTES = 100 * 1024 * 1024
const env = (k) => (process.env[k] ?? '').trim()
const slug = env('REEL_SLUG')
const file = env('REEL_FILE')
const title = env('REEL_TITLE')
const caption = process.env.REEL_CAPTION ?? ''
const publishAt = env('REEL_PUBLISH_AT')
const wantYoutube = env('REEL_YOUTUBE') !== 'false'
const TEST = env('REEL_TEST') === '1'
// An IANS clip (owner 30 Dec 2026, IANS gave NewsEdition video access and permission to post): the workflow has already framed
// it as a NewsEdition Reel (ians/ians_reel.py; no agency credit, owner 30 Dec 2026) and hands the file over as REEL_LOCAL.
// Such a Reel also goes to X as a video post (REEL_X=1).
const LOCAL = env('REEL_LOCAL')
const WANT_X = env('REEL_X') === '1'
// REEL_SYNTHETIC=false: real footage or plain text with at most a generic AI narrator, so YouTube's AI label is not declared (1 Jan 2027).
const SYNTHETIC = syntheticFromEnv(env('REEL_SYNTHETIC'))
const description = (process.env.REEL_DESCRIPTION ?? '').trim()

const lines = []
const log = (s) => { console.log(s); lines.push(s) }
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Reel ${slug}${TEST ? ' (test)' : ''}\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }

/** What the YouTube step found, for ians/site-clip.mjs (IANS clips as website articles, 31 Dec 2026): a clip the graphic-visuals
 * filter kept off YouTube stays off the website too. graphic: clear | skip | off | not-run. */
const yt = { state: '', videoId: '', graphic: 'not-run' }

async function reportYoutube(state, extra = {}) {
  yt.state = state
  if (extra.videoId) yt.videoId = extra.videoId
  if (TEST) return
  await site('/api/reel-youtube/result', { method: 'POST', body: JSON.stringify({ slug, state, ...extra }) }).catch((e) => console.error('Could not report to the site:', e.message))
}

/**
 * An IANS Short goes into its category playlist (मनोरंजन / खेल / राजनीति) right away, from the category tags auto.mjs wrote in
 * its description (owner 31 Dec 2026: "Playlist plan banao"). Never fails the run: when it cannot (no "manage" permission on
 * this token, quota), the daily YouTube tuner adds it the next morning. IANS_PLAYLISTS=off stops it.
 */
async function categoryPlaylist(token, videoId) {
  if (!playlistsOn() || !isIansShort(description)) return
  const cat = categoryFromDescription(description)
  if (!cat) return log('playlist: no category, uploads only')
  try {
    const p = await addToPlaylist(token, CATEGORIES[cat], videoId)
    log(`playlist: added to "${CATEGORIES[cat].title}"${p.made ? ' (playlist made)' : ''}`)
  } catch (e) {
    log(`playlist: not added now (${e.message}); the daily tuner adds it`)
  }
}

async function youtubePart(path) {
  if (TEST) return log('youtube: test run, not uploaded')
  if (!wantYoutube) {
    log('youtube: skipped (no checked Hindi title)')
    return reportYoutube('skipped', { note: 'YouTube is Hindi only and no checked Hindi title was written' })
  }
  try {
    let token = null
    if (youtubeConfigured()) token = await accessToken()
    else {
      const t = await site('/api/newsroom/youtube-token')
      token = t.token ?? null
      if (!token) {
        log(`youtube: skipped (${t.skip ?? 'not connected'})`)
        return reportYoutube('skipped', { note: t.skip ?? 'YouTube is not connected' })
      }
    }
    if (hasArticleUpload(await latestUploads(token), slug)) {
      log('youtube: already on the channel, not uploaded again')
      return reportYoutube('skipped', { note: 'already on the channel' })
    }
    const source = slug.startsWith('ians-pkg-') ? 'ians-package' : slug.startsWith('ians-') ? 'ians' : 'reel'
    const r = await uploadToYouTube(path, { title, description, tags: ['NewsEdition', 'India News', 'Hindi News', 'Shorts'], lang: 'hi', textLang: 'en', privacy: 'public', publishAt: publishAt || undefined, token, source, synthetic: SYNTHETIC })
    yt.graphic = graphicFilterOn() ? 'clear' : 'off'
    log(`youtube: https://youtu.be/${r.id} (${r.privacy}${r.publishAt ? `, goes public ${r.publishAt}` : ''})`)
    await categoryPlaylist(token, r.id)
    return reportYoutube('uploaded', { videoId: r.id, note: r.publishAt ? `goes public ${r.publishAt}` : r.privacy })
  } catch (e) {
    // The graphic-visuals filter (owner 31 Dec 2026): kept off YouTube on purpose; Instagram, Facebook and X still get the Reel.
    if (e.graphicSkip) {
      yt.graphic = 'skip'
      log(`youtube: skipped, ${e.message}`)
      return reportYoutube('skipped', { note: e.message })
    }
    log(`youtube: failed: ${e.message}`)
    return reportYoutube('failed', { note: e.message })
  }
}

const publish = (body) => site('/api/reel-post/publish', { method: 'POST', body: JSON.stringify({ slug, caption, test: TEST, ...body }) })

/** The cover picture (out/cover/cover_v.jpg) from the Reel's own frame and its title, or null. */
function makeCover(path) {
  const headline = title.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim() || caption.split('\n').find((l) => l.trim())?.trim() || ''
  if (!headline) return null
  try {
    writeFileSync('out/cover.json', JSON.stringify({ title: headline.slice(0, 110) }))
    const py = join(dirname(fileURLToPath(import.meta.url)), '..', 'package', 'cover.py')
    execFileSync('python3', [py, '--frame', path, 'out/cover.json', 'out/cover'], { stdio: 'inherit' })
    return 'out/cover/cover_v.jpg'
  } catch (e) {
    log(`cover: not made (${e.message})`)
    return null
  }
}
const line = (r) => (r?.ok ? `posted (${r.ref ?? ''})${r.thumb ? `, thumbnail: ${r.thumb}` : ''}${r.skipped ? `: ${r.skipped}` : ''}` : r?.skipped ? `skipped: ${r.skipped}` : `failed: ${r?.error ?? 'no answer'}`)

async function main() {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !(LOCAL || fileUrl(file)) || !title || caption.trim().length < 20) throw new Error('missing or bad inputs')
  if (publishAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(publishAt)) throw new Error(`bad publish_at: ${publishAt}`)

  let buf
  if (LOCAL) buf = readFileSync(LOCAL)
  else {
    const res = await fetch(fileUrl(file), { redirect: 'follow', signal: AbortSignal.timeout(120_000) })
    if (!res.ok) throw new Error(`download failed (${res.status})`)
    buf = Buffer.from(await res.arrayBuffer())
  }
  if (buf.length > MAX_BYTES) throw new Error(`file too large (${buf.length} bytes)`)
  if (buf.subarray(4, 8).toString('latin1') !== 'ftyp') throw new Error('the file is not an MP4 (is it shared "anyone with the link"?)')
  mkdirSync('out', { recursive: true })
  const path = 'out/reel.mp4'
  if (LOCAL !== path) writeFileSync(path, buf)
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', path]).toString())
  const v = (probe.streams ?? []).find((s) => s.codec_type === 'video')
  const dur = Number(probe.format?.duration ?? 0)
  if (!v || v.width !== 1080 || v.height !== 1920) throw new Error(`not a 1080x1920 vertical video (${v ? `${v.width}x${v.height}` : 'no video'})`)
  if (!(dur >= 3 && dur <= 180)) throw new Error(`bad length (${dur} s)`)
  log(`reel ok: ${v.codec_name} ${v.width}x${v.height}, ${dur.toFixed(1)} s, ${statSync(path).size} bytes`)

  await youtubePart(path)

  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
  const blobPath = `reels/${day}/${slug.slice(0, 75).replace(/-+$/, '')}${TEST ? '-test' : ''}.mp4`
  const { token } = await site('/api/reel-post/upload-token', { method: 'POST', body: JSON.stringify({ pathname: blobPath }) })
  const blob = await put(blobPath, readFileSync(path), { access: 'public', token, contentType: 'video/mp4' })
  log(`file: ${blob.url}`)
  writeFileSync('out/site-clip.json', JSON.stringify({ slug, title, duration: dur, youtubeId: yt.videoId, youtube: yt.state, graphic: yt.graphic }))
  let cover
  const coverFile = makeCover(path)
  if (coverFile) {
    try {
      const coverPath = blobPath.replace(/\.mp4$/, '-cover.jpg')
      const t = await site('/api/reel-post/upload-token', { method: 'POST', body: JSON.stringify({ pathname: coverPath }) })
      cover = (await put(coverPath, readFileSync(coverFile), { access: 'public', token: t.token, contentType: 'image/jpeg' })).url
      log(`cover: ${cover}`)
    } catch (e) {
      log(`cover: not uploaded (${e.message})`)
    }
  }

  if (!TEST && publishAt) {
    const wait = Math.max(0, Math.min(Date.parse(publishAt) - Date.now(), 3 * 3_600_000))
    if (wait > 0) {
      log(`waiting ${Math.round(wait / 60_000)} min for the slot (${publishAt})`)
      await new Promise((r) => setTimeout(r, wait))
    }
  }

  let ig = (await publish({ target: 'instagram-reel', url: blob.url, ...(cover ? { cover } : {}) })).result
  if (ig?.pending) ig = (await publish({ target: 'finish', container: ig.pending })).result
  log(`instagram${TEST ? ' (container only, not published)' : ''}: ${line(ig)}`)
  const fb = (await publish({ target: 'facebook-reel', url: blob.url, ...(cover ? { cover } : {}) })).result
  log(`facebook: ${line(fb)}`)
  if (WANT_X) {
    // X takes at most 140 s, and the site passes on at most 25 MB.
    if (dur > 140 || statSync(path).size > 25 * 1024 * 1024) log(`x: skipped (X takes at most 140 s and 25 MB; this one is ${dur.toFixed(0)} s, ${statSync(path).size} bytes)`)
    else log(`x: ${line((await publish({ target: 'x-reel', url: blob.url })).result)}`)
  }
}

main()
  .then(() => summary())
  .catch((e) => {
    log(`Reel post failed: ${e.message}`)
    summary()
    return reportYoutube('failed', { note: e.message }).then(() => process.exit(1))
  })
