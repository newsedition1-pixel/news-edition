#!/usr/bin/env node
/**
 * One daily Reel posted by the site itself, without Metricool (reel-post.yml; owner 26 Dec 2026: "Metri cool ka another option
 * dekho jo free me ho jaye", then "Haan, bana do"). Started by the site's /api/reel-youtube with social=1.
 * Inputs (env): REEL_SLUG, REEL_FILE (Google Drive file id, shared "anyone with the link", or package:<name>.mp4, reelfile.mjs), REEL_TITLE (YouTube), REEL_DESCRIPTION
 * (YouTube), REEL_CAPTION (Instagram and Facebook), REEL_PUBLISH_AT (ISO UTC slot, or '' for at once), REEL_YOUTUBE ('false' =
 * no YouTube upload), REEL_TEST=1 (download, check, Blob, an Instagram container that is processed but never published; nothing
 * is posted anywhere), REEL_ONLY=youtube (YouTube and nothing else: a Short that replaces an older one, 1 Jan 2027).
 * Steps: download and check the MP4 (1080x1920, at most 3 minutes); YouTube Short uploaded scheduled for the slot (skipped when the
 * channel already has an upload with this article's link); the MP4 in the site's Blob store; wait for the slot; Instagram Reel and
 * Facebook Reel through the site (/api/reel-post/publish), which checks the social mode and Instagram's 24-hour limit.
 * Cover (owner 26 Dec 2026, "thumbnail ... apne hisaab se best krdo"): package/cover.py draws the headline over a darkened frame of
 * the Reel (NewsEdition look, inside the Instagram grid's 3:4); it is the Instagram cover and the Facebook thumbnail. No cover, no
 * problem: the Reel still goes out with Instagram's own first frame.
 * Quality gate (owner 1 Jan 2027, quality.mjs): nothing is posted anywhere until the finished file passes. An IANS clip held back by
 * something that can be mended (title, captions, length) is framed again with that put right, and the desks concerned look again;
 * one with a fault nobody can mend makes room at once for the next clip (nextClip, 2 Jan 2027), all within the three checks an
 * hour that were paid for before. Any other file only gets its sound level fixed here, because it was made elsewhere. No pass: nothing is posted, the reasons go to out/quality.json
 * and Admin > IANS Video, and the run ends with exit code 3 (ians/package.mjs then makes its package again).
 * REEL_WIDE: a 16:9 version of the same package (ians/tv-package.mjs, 2 Jan 2027), checked on its own: X gets it in place of the upright
 * file, and with REEL_WIDE_YOUTUBE=1 YouTube too (as a normal video, never both). When it does not pass, the upright one goes everywhere.
 * REEL_META: more for the check, as JSON ({ kind, subject, script, source }), from the script that made the video.
 */
import { fileUrl } from './reelfile.mjs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { accessToken, addToPlaylist, hasArticleUpload, latestUploads, syntheticFromEnv, uploadToYouTube, youtubeConfigured } from './youtube.mjs'
import { CATEGORIES, categoryFromDescription, isIansShort, playlistsOn } from '../ians/category.mjs'
import { site } from './site.mjs'
import { graphicFilterOn } from './graphic.mjs'
import { shortKind, shortsWait } from './shortsbudget.mjs'
import { levelSound, kindOfSlug, mendCaptions, MEND_AND_LOOK, QUALITY_EXIT, qualityGate, WHOLE_CHECK } from './quality.mjs'
import { storyCopy } from './storyfile.mjs'

const MAX_BYTES = 100 * 1024 * 1024
const env = (k) => (process.env[k] ?? '').trim()
const slug = env('REEL_SLUG')
const file = env('REEL_FILE')
let title = env('REEL_TITLE')
let caption = process.env.REEL_CAPTION ?? ''
const publishAt = env('REEL_PUBLISH_AT')
const wantYoutube = env('REEL_YOUTUBE') !== 'false'
const TEST = env('REEL_TEST') === '1'
// An IANS clip (owner 30 Dec 2026, IANS gave NewsEdition video access and permission to post): the workflow has already framed
// it as a NewsEdition Reel (ians/ians_reel.py; no agency credit, owner 30 Dec 2026) and hands the file over as REEL_LOCAL.
// Such a Reel also goes to X as a video post (REEL_X=1).
const LOCAL = env('REEL_LOCAL')
const WANT_X = env('REEL_X') === '1'
const WIDE = env('REEL_WIDE')
const ONLY_YOUTUBE = env('REEL_ONLY') === 'youtube'
// REEL_SYNTHETIC=false: real footage or plain text with at most a generic AI narrator, so YouTube's AI label is not declared (1 Jan 2027).
const SYNTHETIC = syntheticFromEnv(env('REEL_SYNTHETIC'))
let description = (process.env.REEL_DESCRIPTION ?? '').trim()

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

/** wide = the 16:9 version goes up as a normal video, so nothing calls it a Short. */
async function youtubePart(path, wide = false) {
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
    const uploads = await latestUploads(token)
    if (hasArticleUpload(uploads, slug)) {
      log('youtube: already on the channel, not uploaded again')
      return reportYoutube('skipped', { note: 'already on the channel' })
    }
    // One daily limit for all Shorts together (shortsbudget.mjs, 1 Jan 2027); the other handles still get the Reel.
    const wait = shortsWait({ kind: shortKind(slug), items: uploads })
    if (wait) {
      log(`youtube: skipped, ${wait}`)
      return reportYoutube('skipped', { note: wait })
    }
    const source = slug.startsWith('ians-pkg-') ? 'ians-package' : slug.startsWith('ians-') ? 'ians' : 'reel'
    const plain = (t) => (wide ? t.replace(/\s*#Shorts\b/gi, '') : t)
    const r = await uploadToYouTube(path, { title: plain(title), description: plain(description), tags: ['NewsEdition', 'India News', 'Hindi News', ...(wide ? [] : ['Shorts'])], lang: 'hi', textLang: 'en', privacy: 'public', publishAt: publishAt || undefined, token, source, synthetic: SYNTHETIC })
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

/** The gate's signed pass; the site posts nothing without it. */
let pass = null
const publish = (body) => site('/api/reel-post/publish', { method: 'POST', body: JSON.stringify({ slug, caption, test: TEST, pass, ...body }) })

const RAW_CLIP = 'out/ians-clip.mp4' // the agency's own file, before framing (reel-post.yml)
const TRIES = 4
/** Desks asked for one clip slot, all its clips and looks together: three whole checks, as before 2 Jan 2027. */
const SLOT_DESKS = 3 * WHOLE_CHECK
const CLIP_MAX = 88 // seconds; the check takes a single clip of at most 90

/** Where a long clip can stop: the last sentence that ends by CLIP_MAX (from the captions), else CLIP_MAX itself. */
function sentenceEnd() {
  try {
    const said = JSON.parse(readFileSync('out/captions.json', 'utf8')).filter((x) => x.end <= CLIP_MAX && x.end >= 20)
    return Math.round(((said.findLast((x) => /[।?!.]\s*$/.test(x.text)) ?? said.at(-1))?.end ?? CLIP_MAX - 0.5) * 100) / 100 + 0.3
  } catch { return CLIP_MAX }
}

function seconds(path) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).toString().trim())
}

const isClip = () => slug.startsWith('ians-') && !slug.startsWith('ians-pkg-') && existsSync(RAW_CLIP)
const CAPTIONS = 'out/captions.json'

/** What can still be mended in this clip. Each repair is made once, captions twice: put right, then taken off. */
const repairsLeft = (state) => (isClip() ? [...(state.titled ? [] : ['title']), ...(state.captions ? ['captions'] : []), ...(state.max > CLIP_MAX ? ['length'] : [])] : [])

/** What the next try does differently, from the check's reasons; false when nothing here can fix them. */
function remake(path, fixes, state) {
  let changed = false
  if (isClip()) {
    // Wrong words in our own headline are mended like a title.
    const bare = title.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()
    for (const w of fixes.captions ?? []) if (!fixes.title && w.right && bare.includes(w.text) && w.text.length > 3) fixes = { ...fixes, title: bare.replace(w.text, w.right) }
    if (fixes.title) state.titled = true
    if (fixes.title && fixes.title !== bare) {
      // The old headline opens the caption and the description too, so all three change together.
      const old = title.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()
      caption = caption.includes(old) ? caption.replace(old, fixes.title) : caption
      description = description.includes(old) ? description.replace(old, fixes.title) : description
      title = `${fixes.title} #Shorts`.slice(0, 100)
      state.headline = fixes.title
      changed = true
    }
    if ((fixes.captions?.length || fixes.dropCaptions) && state.captions) {
      const r = fixes.captions?.length && !state.mended && existsSync(CAPTIONS) ? mendCaptions(JSON.parse(readFileSync(CAPTIONS, 'utf8')), fixes.captions) : { changed: 0 }
      state.mended = true
      if (r.changed) { writeFileSync(CAPTIONS, JSON.stringify(r.segments)); log(`captions: ${r.changed} put right or left out`) }
      else { state.captions = false; log('captions: taken off') }
      changed = true
    }
    if (fixes.maxSeconds && state.max > CLIP_MAX) { state.max = Math.max(fixes.maxSeconds, 20); changed = true }
    if (changed) {
      const py = join(dirname(fileURLToPath(import.meta.url)), '..', 'ians', 'ians_reel.py')
      const head = state.headline || title.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()
      if (!state.captions || !existsSync('out/captions.json')) writeFileSync('out/no-captions.json', '[]')
      execFileSync('python3', [py, RAW_CLIP, head, path, '--max', String(state.max), '--captions', state.captions && existsSync('out/captions.json') ? 'out/captions.json' : 'out/no-captions.json'], { stdio: 'inherit' })
    }
  }
  return changed
}

/** Checks the finished file and remakes it where it can. True when it passed. */
async function passQuality(path) {
  const extra = env('REEL_META') ? JSON.parse(env('REEL_META')) : {}
  const { spent = 0, listened = 0, ...about } = extra
  const state = { headline: '', titled: false, captions: true, mended: false, max: 180 }
  let used = Number(spent) || 0
  let carry = about.carry ?? ''
  let heard
  // A clip over the limit is cut at the end of a sentence before the first check (a paid try saved).
  if (seconds(path) > CLIP_MAX) remake(path, { maxSeconds: sentenceEnd() }, state)
  let r
  for (let attempt = Number(extra.attempt) || 1, n = 1; n <= TRIES; n++, attempt++) {
    if (levelSound(path)) log('quality: sound brought to broadcast level')
    r = await qualityGate(path, { kind: kindOfSlug(slug), ...(isClip() ? { repairs: n < TRIES && used + MEND_AND_LOOK <= SLOT_DESKS ? repairsLeft(state) : [] } : {}), ...about, id: slug, title, description, caption, attempt, carry, heard })
    used += r.asked
    if (r.pass || r.error || r.stopped || n === TRIES || !r.repair || used + r.again > SLOT_DESKS || !isClip()) break
    const long = state.max
    // Nothing to change after all (the same title again): the small fault it was about is no reason to stop.
    if (!remake(path, r.fixes, state) && !r.reasons.every((x) => x.small)) break
    carry = r.carry
    heard = state.max === long ? r.heard : undefined // the same sound is not listened to twice
    log(`quality: made again with the faults fixed (${seconds(path).toFixed(1)} s)`)
  }
  writeFileSync('out/quality.json', JSON.stringify(r, null, 1))
  log(`quality: ${r.pass ? 'passed' : `NOT PUBLISHED: ${r.reasons.map((x) => x.what).join(' | ')}`}`)
  pass = r.token
  if (!r.pass && !r.error && !r.stopped && !TEST && isClip()) await nextClip(used, Number(listened) || 0)
  return r.pass
}

/**
 * This clip cannot go out: the slot goes to the next one (owner 2 Jan 2027, the yes to "ek clip fail ho to usi slot me agli lagegi").
 * ians-auto.yml picks it; this clip is left out there because its run is the newest. Only while the hour's three checks and three
 * clips listened to are not used up, so an hour costs no more than it did. IANS_NEXT_CLIP=off stops it. Never fails the run.
 */
async function nextClip(used, listened) {
  if (env('IANS_NEXT_CLIP') === 'off' || !env('GITHUB_TOKEN') || !listened) return
  if (used + WHOLE_CHECK > SLOT_DESKS || listened >= 3) return log(`no other clip this hour (${used} of ${SLOT_DESKS} desks asked, ${listened} clips listened to)`)
  try {
    const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ians-auto.yml/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('GITHUB_TOKEN')}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'master', inputs: { mode: 'clip', spent: `${used},${listened}` } }),
      signal: AbortSignal.timeout(20_000),
    })
    log(res.ok ? 'the next clip is being picked for this slot' : `next clip not started (${res.status})`)
  } catch (e) { log(`next clip not started (${String(e.message ?? e).slice(0, 100)})`) }
}

/** The 16:9 version, checked on its own and small enough for X ({ file, pass, seconds }), or null: then the upright file is used. */
async function wideFile() {
  if (!WIDE || TEST || !existsSync(WIDE)) return null
  try {
    const long = seconds(WIDE)
    let file = WIDE
    // X passes on at most 25 MB: a little less detail, the same picture size.
    if (statSync(file).size > 24 * 1024 * 1024) {
      file = 'out/wide-small.mp4'
      const rate = Math.floor((22 * 8 * 1024) / long - 130)
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', WIDE, '-c:v', 'libx264', '-preset', 'medium', '-b:v', `${rate}k`, '-maxrate', `${Math.round(rate * 1.4)}k`, '-bufsize', `${rate * 2}k`, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', file])
    }
    levelSound(file)
    const extra = env('REEL_META') ? JSON.parse(env('REEL_META')) : {}
    const r = await qualityGate(file, { ...extra, kind: 'package-wide', repairs: [], carry: '', attempt: 1, id: slug, title, description, caption })
    if (!r.pass) { log(`wide version not used: ${r.reasons.map((x) => x.what).join(' | ')}`); return null }
    log(`wide version passed: ${long.toFixed(1)} s`)
    return { file, pass: r.token, seconds: long }
  } catch (e) { log(`wide version not used: ${e.message}`); return null }
}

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

/**
 * The posted Reel may become one of the day's stories on Instagram and Facebook (owner 1 Jan 2027, src/lib/social/stories.ts; the site
 * picks). Its story copy (storyfile.mjs) goes into the Blob store next to it. Never fails the run.
 */
async function offerStory(path, blobPath, { url, cover, seconds: length }) {
  try {
    const copy = storyCopy(path, 'out/story.mp4', { slug, seconds: length })
    if (copy) {
      const storyPath = blobPath.replace(/\.mp4$/, '-story.mp4')
      const { token } = await site('/api/reel-post/upload-token', { method: 'POST', body: JSON.stringify({ pathname: storyPath }) })
      url = (await put(storyPath, readFileSync(copy), { access: 'public', token, contentType: 'video/mp4' })).url
    }
    const r = (await publish({ target: 'story', url, title, seconds: length, graphic: yt.graphic, ...(cover ? { cover } : {}) })).result
    log(`story: ${r?.skipped ?? r?.error ?? 'no answer'}`)
  } catch (e) {
    log(`story: not noted (${e.message})`)
  }
}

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
  let dur = Number(probe.format?.duration ?? 0)
  if (!v || v.width !== 1080 || v.height !== 1920) throw new Error(`not a 1080x1920 vertical video (${v ? `${v.width}x${v.height}` : 'no video'})`)
  if (!(dur >= 3 && dur <= 180)) throw new Error(`bad length (${dur} s)`)
  log(`reel ok: ${v.codec_name} ${v.width}x${v.height}, ${dur.toFixed(1)} s, ${statSync(path).size} bytes`)

  // Nothing goes anywhere before this (owner 1 Jan 2027). A test run is checked and reported, and goes on (it posts nothing).
  if (!(await passQuality(path)) && !TEST) {
    await reportYoutube('skipped', { note: 'not published: it did not pass the quality check (Admin > IANS Video)' })
    process.exitCode = QUALITY_EXIT
    return
  }

  dur = seconds(path) // a remade clip can be shorter
  const wide = await wideFile()
  if (wide && env('REEL_WIDE_YOUTUBE') === '1') await youtubePart(wide.file, true)
  else await youtubePart(path)
  if (ONLY_YOUTUBE) return log('instagram, facebook, x: not wanted in this run (YouTube only)')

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
    if (wide && wide.seconds <= 140 && statSync(wide.file).size <= 25 * 1024 * 1024) {
      const widePath = blobPath.replace(/\.mp4$/, '-wide.mp4')
      const t = await site('/api/reel-post/upload-token', { method: 'POST', body: JSON.stringify({ pathname: widePath }) })
      const w = await put(widePath, readFileSync(wide.file), { access: 'public', token: t.token, contentType: 'video/mp4' })
      log(`x (16:9): ${line((await publish({ target: 'x-reel', url: w.url, pass: wide.pass })).result)}`)
    } else if (dur > 140 || statSync(path).size > 25 * 1024 * 1024) log(`x: skipped (X takes at most 140 s and 25 MB; this one is ${dur.toFixed(0)} s, ${statSync(path).size} bytes)`)
    else log(`x: ${line((await publish({ target: 'x-reel', url: blob.url })).result)}`)
  }
  if (!TEST && (ig?.ok || fb?.ok)) await offerStory(path, blobPath, { url: blob.url, cover, seconds: dur })
}

main()
  .then(() => summary())
  .catch((e) => {
    log(`Reel post failed: ${e.message}`)
    summary()
    return reportYoutube('failed', { note: e.message }).then(() => process.exit(1))
  })
