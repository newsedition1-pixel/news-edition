#!/usr/bin/env node
/**
 * NewsEdition 3D news package: one newsroom slot (owner 25 Dec 2026, "Look theek hai" and "Live automation k through
 * automatic kr Dena"). Runs inside newsroom.yml when the package format is on.
 *
 * 1. Asks the site (/api/newsroom/package) for the next story and its checked package script (hook, open question,
 *    3D charts and maps, payoff, poll). The site picks the story and checks every number against it.
 * 2. Finds each named person's own reuse-allowed photo on Wikidata/Wikimedia Commons (no photo: no photo card).
 *    The credit goes into the YouTube description only, never on screen (owner's rule).
 * 3. Voices each scene with ElevenLabs (word timings drive the moving captions), renders the vertical Short (under a
 *    minute) and the 16:9 video with newsroom/package/pkg_run.sh (Python, Pillow, ffmpeg; music made in code).
 * 4. Uploads as NEWSROOM_PUBLISH says: off (render only), private (YouTube private), public: YouTube Short (and the
 *    16:9 video in the evening slot), Facebook, the first Instagram Reel, X, Telegram and LinkedIn.
 * Covers (owner 26 Dec 2026, "thumbnail ... apne hisaab se best krdo"): cover.py draws a 9:16 cover (the Instagram Reel cover,
 * headline inside the profile grid's 3:4, and the Facebook thumbnail) and a 16:9 YouTube thumbnail for the evening video. The
 * Short gets none: the Shorts feed shows the video itself, and its first frame is already the hook.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { put } from '@vercel/blob/client'
import { site } from '../pipeline/site.mjs'
import { downloadPhoto, findPhoto } from '../pipeline/quotephoto.mjs'
import { accessToken, latestUploads, uploadToYouTube, youtubeConfigured } from '../pipeline/youtube.mjs'
import { setYouTubeThumbnail } from '../pipeline/thumbnail.mjs'
import { buildSpec, wordsFrom } from './spec.mjs'
import { govPhotos } from './govsource.mjs'
import { betterTitle, levelSound, QUALITY_EXIT, qualityGate } from '../pipeline/quality.mjs'
import { findBackgrounds } from './backgrounds.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(process.cwd(), 'out')
const WORK = join(OUT, 'package')
// Empty at the start: a second version runs in the same folder, and on 1 Jan 2027 the first one's last voice line was heard in it.
rmSync(WORK, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
const TEST = process.env.NEWSROOM_TEST === '1'
const ASKED = ['off', 'private', 'public'].includes(process.env.NEWSROOM_PUBLISH) ? process.env.NEWSROOM_PUBLISH : 'off'
const MODE = TEST && ASKED === 'public' ? 'private' : ASKED
const EL = process.env.ELEVENLABS_API_KEY
/** Shardul K, a Hindi news voice from the ElevenLabs library (the voice of the approved test packages). */
const VOICE = process.env.PACKAGE_VOICE || 'xKThbEzS2F4oUvWHuZHU'
const TTS_MODEL = process.env.NEWSROOM_TTS_MODEL || 'eleven_multilingual_v2'
// 1 Jan 2027 (owner, "Sabhi jagah hta do"): the 3D package has real photos, plain 3D graphics and a generic AI narrator, no AI
// presenter or realistic made-up scene, so no AI-voice line and no YouTube "altered or synthetic" declaration.
const SHORT_MAX = 59.4
/** 'haryana': a Haryana slot with no footage (ians/haryana-package.mjs starts it; owner 1 Jan 2027). HARYANA_3D=off stops these. */
const DESK = process.env.PACKAGE_DESK === 'haryana' ? 'haryana' : ''
const log = (...a) => console.log('[package]', ...a)
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)
const nowIst = () => new Date(Date.now() + 330 * 60_000)
const istDate = () => nowIst().toISOString().slice(0, 10)
const seconds = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim())

// ── 1. the story and its package ──
log(`mode: ${MODE}${TEST ? ' (test)' : ''}${DESK ? `, desk: ${DESK}` : ''}`)
if (DESK && (process.env.HARYANA_3D ?? '').trim().toLowerCase() === 'off') {
  log('off (repository variable HARYANA_3D is "off")')
  process.exit(0)
}
// While IANS is running, its packages and statement Reels take the place of the 3D packages (owner 30 Dec 2026: "3d wala band
// krna accha hai to krdo kyuki me continue krunga ians k saath"). A real slot is skipped when the channel had an IANS upload
// (a "Ref: …" or "Pkg: …" line in its description) in the last 12 hours; with none (IANS login or footage stopped) the 3D
// package comes back by itself. PACKAGE_WITH_IANS=on keeps the 3D packages anyway. A test run always renders.
if (!TEST && !DESK && process.env.PACKAGE_WITH_IANS !== 'on') {
  try {
    const token = youtubeConfigured() ? await accessToken() : (await site('/api/newsroom/youtube-token')).token
    const since = Date.now() - 12 * 3_600_000
    const ians = token ? (await latestUploads(token, 50)).filter((u) => Date.parse(u?.snippet?.publishedAt ?? '') >= since && /(^|\n)(Ref: [0-9a-f]{10}|Pkg: [\w-]+)($|\n)/.test(String(u?.snippet?.description ?? ''))) : []
    if (ians.length) {
      log(`no 3D package this slot: ${ians.length} IANS uploads in the last 12 hours`)
      summary(`No 3D package: IANS is running (${ians.length} IANS uploads in the last 12 hours)`)
      process.exit(0)
    }
    log('no IANS upload in the last 12 hours: the 3D package goes ahead')
  } catch (e) {
    log(`IANS check failed (${e.message}): the 3D package goes ahead`)
  }
}
const answer = await site(`/api/newsroom/package?${new URLSearchParams({ ...(TEST ? { test: '1' } : {}), ...(DESK ? { desk: DESK } : {}), ...(Number(process.env.PACKAGE_TRY) > 1 ? { again: '1' } : {}) })}`)
if (answer.skip) {
  log(`no package this slot: ${answer.skip}`)
  summary(`No package: ${answer.skip}`)
  process.exit(0)
}
const { story } = answer
const pkg = story.pkg
log(`story: ${story.slug} — ${pkg.title}`)
summary(`**Package**: ${pkg.title} (${story.url})`)
writeFileSync(join(OUT, 'package-story.json'), JSON.stringify(story, null, 2))

// ── 2. photos ──
const photos = {}
const credits = []
for (const p of pkg.people ?? []) {
  // Up to three of the person's reuse-allowed photos are tried: the first one with a clear face is cropped around it
  // (facecrop.py); with none, the package shows the state map in its place.
  // Photos of the last 12 years first; with none, an older one is cropped close and shown as a card marked "फ़ाइल फ़ोटो".
  const skip = []
  let old = false
  for (let attempt = 0; attempt < 5 && !photos[p.key]; attempt++) {
    let found = await findPhoto({ name: p.name, nameEn: p.nameEn, lang: 'hi', width: 1200, skip, maxAgeYears: old ? 0 : 12 })
    if (!found && !old) {
      old = true
      found = await findPhoto({ name: p.name, nameEn: p.nameEn, lang: 'hi', width: 1200, skip })
    }
    if (!found) break
    const dest = join(WORK, `${p.key}-${attempt}.jpg`)
    const face = join(WORK, `${p.key}.png`)
    const ok = (await downloadPhoto(found.url, dest, writeFileSync)) && spawnSync('python3', [join(HERE, 'facecrop.py'), dest, face, ...(old ? ['1.5'] : [])], { stdio: 'inherit' }).status === 0
    if (ok) {
      // Too small to fill the screen: a card as well.
      const px = Number(spawnSync('python3', ['-c', 'import sys;from PIL import Image;print(Image.open(sys.argv[1]).width)', face]).stdout?.toString().trim())
      photos[p.key] = { file: face, name: p.name, role: p.role, ...(old || !(px >= 420) ? { card: true } : {}), ...(old ? { old: true } : {}) }
      if (found.credit) credits.push(found.credit)
      log(`${p.key}: photo ${found.file} (${found.licence})`)
    } else {
      log(`${p.key}: no clear face in ${found.file}`)
      skip.push(found.file)
    }
  }
  if (!photos[p.key]) log(`${p.key}: no usable photo of ${p.name}`)
}

// The places and clips that move behind the scenes of the vertical video. A photo with a large face in it is left out.
const behind = await findBackgrounds(pkg, join(WORK, 'bg'), {
  log,
  noFace: (file) => spawnSync('python3', [join(HERE, 'facecrop.py'), file, '-'], { stdio: 'ignore' }).status === 2,
})
Object.assign(photos, behind.photos)
credits.push(...behind.credits)

// A photo of the same event from the story's own PIB or PMO source page (their policies allow reuse with the source
// prominently acknowledged, govsource.mjs): it fills the hook or teaser when no person photo is there, with a small
// "फोटो: PIB" tag on the card and the credit in every upload's words.
const govCredits = []
for (const g of await govPhotos(story.govPages ?? [], { max: 1, log })) {
  const file = join(WORK, 'g1.jpg')
  writeFileSync(file, g.bytes)
  const size = spawnSync('python3', ['-c', 'import sys;from PIL import Image;w,h=Image.open(sys.argv[1]).size;print(w,h)', file]).stdout?.toString().trim().split(' ').map(Number) ?? []
  if (!(size[0] >= 600 && size[1] >= 340)) {
    log(`government photo too small (${size.join('x')}), not used`)
    continue
  }
  photos.g1 = { file, name: '', tag: g.tag }
  govCredits.push(g.credit)
}

// ── 3. voice ──
async function speak(text, file, speed) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': EL, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: TTS_MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.15, use_speaker_boost: true, speed } }),
    signal: AbortSignal.timeout(120_000),
  })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  writeFileSync(file, Buffer.from(j.audio_base64, 'base64'))
  return wordsFrom(j.alignment)
}

let spec = null
// Speed 1.0 first; a package more than 1.5 s over a minute is voiced once more a little faster (each try costs voice credits).
for (const speed of [1.0, 1.1]) {
  const voiced = []
  for (const [i, s] of pkg.scenes.entries()) {
    const file = join(WORK, `s${i}.mp3`)
    const words = await speak(s.say, file, speed)
    // Speech ends at the last word; the file's own length adds a silent tail.
    voiced.push({ len: words.length ? words[words.length - 1][2] : seconds(file), words })
  }
  spec = buildSpec(pkg, voiced, photos, new Date())
  const total = spec.scenes.reduce((a, s) => a + s.dur, 0)
  log(`voice at speed ${speed}: package ${total.toFixed(1)} s`)
  if (total - SHORT_MAX > 1.5 && speed === 1.0) continue
  if (total > SHORT_MAX) {
    // Slightly long: shorten the pauses after the longer scenes so the Short stays under a minute.
    const flex = spec.scenes.filter((s) => s.type !== 'end' && s.dur > 7)
    const cut = (total - SHORT_MAX) / Math.max(1, flex.length)
    for (const s of flex) s.dur = Number((s.dur - cut).toFixed(2))
    log(`pauses shortened by ${cut.toFixed(2)} s in ${flex.length} scenes`)
  }
  break
}
writeFileSync(join(WORK, 'spec.json'), JSON.stringify(spec, null, 1))

// ── 4. render ──
execFileSync('bash', [join(HERE, 'pkg_run.sh'), join(WORK, 'spec.json'), WORK, join(WORK, 'render')], { stdio: 'inherit' })
const shortFile = join(OUT, 'package-short.mp4')
const longFile = join(OUT, 'package-video.mp4')
execFileSync('cp', [join(WORK, 'render', 'out_v.mp4'), shortFile])
execFileSync('cp', [join(WORK, 'render', 'out_h.mp4'), longFile])
execFileSync('rm', ['-rf', join(WORK, 'render', 'parts')])
const shortLen = seconds(shortFile)
// Covers: the person's photo the package already shows (the hook's, else the first one with a photo), else the opening number.
const coverPhoto = [pkg.scenes[0]?.photo, ...(pkg.people ?? []).map((p) => p.key)].find((k) => k && photos[k]) ?? null
const coverDir = join(OUT, 'cover')
let cover = null
try {
  writeFileSync(join(WORK, 'cover.json'), JSON.stringify({ title: pkg.title, photo: coverPhoto }))
  execFileSync('python3', [join(HERE, 'cover.py'), join(WORK, 'spec.json'), join(WORK, 'cover.json'), coverDir], { stdio: 'inherit' })
  cover = { v: join(coverDir, 'cover_v.jpg'), h: join(coverDir, 'thumb_h.jpg') }
} catch (e) {
  log(`cover not made: ${e.message}`)
}
log(`rendered: Short ${shortLen.toFixed(1)} s, video ${seconds(longFile).toFixed(1)} s`)
summary(`Rendered: Short ${shortLen.toFixed(1)} s, 16:9 ${seconds(longFile).toFixed(1)} s`)
if (TEST || process.env.NEWSROOM_STILLS === '1') {
  // A review run prints the script, the voice level and small stills to the log (base64 JPEG lines), for a review from the log alone.
  log(`script: ${JSON.stringify({ title: pkg.title, people: pkg.people, scenes: pkg.scenes.map(({ say: _s, ...x }) => x) })}`)
  const vol = String(spawnSync('ffmpeg', ['-hide_banner', '-i', shortFile, '-af', 'volumedetect', '-vn', '-f', 'null', '-']).stderr ?? '')
  log(`voice level: ${(vol.match(/mean_volume: [-\d.]+ dB|max_volume: [-\d.]+ dB/g) ?? []).join(', ')}`)
  for (const t of [1, 2.5, 6, 12, 20, 30, 40, Math.max(1, shortLen - 4)]) {
    const f = join(OUT, `still-${String(Math.round(t)).padStart(2, '0')}.jpg`)
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(t), '-i', shortFile, '-frames:v', '1', '-vf', 'scale=360:-1', '-q:v', '5', f])
    console.log(`[still ${t.toFixed(1)}] ${readFileSync(f).toString('base64')}`)
  }
  for (const [name, file, scale] of cover ? [['cover', cover.v, 'scale=360:-1'], ['thumbnail', cover.h, 'scale=640:-1']] : []) {
    const f = join(OUT, `still-${name}.jpg`)
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', scale, '-q:v', '5', f])
    console.log(`[still ${name}] ${readFileSync(f).toString('base64')}`)
  }
}

// ── 5. upload ──
const words = story.words
const withCredits = (t) => [t, [...govCredits, ...credits].join('\n')].filter(Boolean).join('\n\n')
const ytDescription = withCredits(words.youtube.description).slice(0, 4900)
// A government photo's source is acknowledged where the post is read, as its policy asks (Commons credits stay in the YouTube description).
const caption = [words.caption, govCredits.join('\n')].filter(Boolean).join('\n\n').slice(0, 2000)
writeFileSync(join(OUT, 'package-words.json'), JSON.stringify({ title: words.youtube.title, description: ytDescription, caption }, null, 2))
if (MODE === 'off') {
  log('render only: nothing was posted')
  summary('Nothing was posted (render only).')
  process.exit(0)
}
if (shortLen > 60) {
  log(`NOT POSTED: the Short is ${shortLen.toFixed(1)} s, over a minute`)
  process.exit(1)
}

const privacy = MODE === 'public' ? 'public' : 'private'
// ── 4b. the quality check ── (owner 1 Jan 2027: only a video the whole team passes goes out). The Short is checked before anything
// is posted; when it fails, one more package is made from another story, and if that fails too the slot stays empty. The 16:9 video
// of the evening slot is checked on its own and left out when it fails.
let pass = null
let longPass = false
if (MODE === 'public') {
  const attempt = Number(process.env.PACKAGE_TRY) || 1
  const meta = {
    id: `newsroom-${story.articleId}`, kind: 'package3d', attempt, title: story.words.youtube.title, description: story.words.youtube.description, caption: story.words.caption, subject: pkg.title,
    repairs: DESK && attempt > 1 ? [] : ['title'], script: pkg.scenes.map((s) => ({ headline: '', narration: s.say })), source: String(story.text ?? story.summary ?? '').slice(0, 5000),
  }
  levelSound(shortFile)
  let q = await qualityGate(shortFile, meta)
  let checks = 1
  // Only the title was at fault: the same video with the title the story desk wrote, checked once more.
  const title = q.pass ? '' : betterTitle(q)
  if (title && !(DESK && attempt > 1)) {
    log(`same video, new title: ${title}`)
    story.words.youtube.title = `${title} #Shorts`.slice(0, 100)
    q = await qualityGate(shortFile, { ...meta, title: story.words.youtube.title, repairs: [], carry: q.carry, heard: q.heard })
    checks++
  }
  if (!q.pass) {
    summary('**Not published:** the 3D package did not pass the quality check.')
    // A Haryana slot pays for two checks at most, a second look at a new title included.
    if (!q.error && !q.stopped && attempt < 2 && !(DESK && checks > 1)) {
      log('making one more package from another story')
      const again = spawnSync('node', [fileURLToPath(import.meta.url)], { stdio: 'inherit', env: { ...process.env, PACKAGE_TRY: String(attempt + 1) } })
      process.exit(again.status ?? 1)
    }
    process.exit(q.stopped ? 0 : QUALITY_EXIT)
  }
  pass = q.token
  if (!DESK && nowIst().getUTCHours() >= 18) {
    levelSound(longFile)
    longPass = (await qualityGate(longFile, { ...meta, kind: 'package-wide', repairs: [] })).pass
    if (!longPass) log('the 16:9 video did not pass the quality check and is left out')
  }
}
// The evening slot (from 6 PM IST) also sends the 16:9 video to YouTube and Facebook.
const evening = !DESK && nowIst().getUTCHours() >= 18 && (MODE !== 'public' || longPass)
const report = (key, r) => {
  const line = `${key}: ${r?.ok ? `posted ${r.ref ?? ''}${r.thumb ? ` (thumbnail: ${r.thumb})` : ''}` : r?.skipped ?? r?.error ?? 'not posted'}`
  log(line)
  summary(`- ${line}`)
}
const youtube = {}
let failed = false
let ytToken = null
if (!youtubeConfigured()) {
  const t = await site('/api/newsroom/youtube-token').catch((e) => ({ skip: e.message }))
  if (t.token) ytToken = t.token
  else log(`YouTube is not connected: ${t.skip}`)
}
if (youtubeConfigured() || ytToken) {
  const longTitle = words.youtube.title.replace(/\s*#Shorts\s*$/, '')
  const jobs = [['youtube-short-1', shortFile, words.youtube.title]]
  if (evening) jobs.push(['youtube', longFile, longTitle])
  for (const [key, file, title] of jobs) {
    try {
      const r = await uploadToYouTube(file, { title, description: ytDescription, tags: words.youtube.tags, lang: 'hi', privacy, token: ytToken ?? undefined, source: 'newsroom-3d', synthetic: false })
      youtube[key] = r
      log(`YouTube ${key}: https://youtu.be/${r.id} (${r.privacy})`)
      if (key === 'youtube' && cover) {
        // Custom thumbnails need a verified channel (it is: the old newsroom set them from 22 Dec 2026).
        try {
          await setYouTubeThumbnail(r.id, cover.h, ytToken ?? (await accessToken()))
          log('YouTube thumbnail set')
        } catch (e) {
          log(`YouTube thumbnail not set: ${e.message}`)
        }
      }
    } catch (e) {
      // The graphic-visuals filter (owner 31 Dec 2026): kept off YouTube on purpose, not a failure; the rest still posts.
      if (e.graphicSkip) { log(`YouTube ${key}: skipped, ${e.message}`); continue }
      failed = true
      log(`YOUTUBE FAILED (${key}): ${e.message}`)
    }
  }
}
const publish = (body) => site('/api/newsroom/publish', { method: 'POST', body: JSON.stringify({ articleId: story.articleId, lang: 'hi', aiNote: false, pass, ...(DESK ? { desk: DESK } : {}), ...body }) })
await publish({ target: 'record', key: 'youtube', youtube: Object.fromEntries(Object.entries(youtube).map(([k, v]) => [k, { id: v.id, privacy: v.privacy }])) })
for (const [k, v] of Object.entries(youtube)) report(k, { ok: true, ref: `${v.id} (${v.privacy})` })

if (MODE === 'public') {
  const base = `newsroom/${istDate()}/${story.slug.slice(0, 100)}-hi`
  const toBlob = async (file, pathname, contentType = 'video/mp4') => {
    const { token } = await site('/api/newsroom/upload-token', { method: 'POST', body: JSON.stringify({ pathname }) })
    return (await put(pathname, readFileSync(file), { access: 'public', token, contentType, multipart: contentType === 'video/mp4' })).url
  }
  // The cover in the Blob store: Instagram's cover_url and the Facebook thumbnail fetch it by address.
  let coverUrl
  if (cover) {
    try {
      coverUrl = await toBlob(cover.v, `${base}-cover.jpg`, 'image/jpeg')
    } catch (e) {
      log(`COVER UPLOAD FAILED (posts go out without it): ${e.message}`)
    }
  }
  let shortUrl = null
  try {
    shortUrl = await toBlob(shortFile, `${base}-short-1.mp4`)
  } catch (e) {
    log(`SHORT UPLOAD FAILED: ${e.message}`)
  }
  if (shortUrl) {
    for (const target of ['facebook', 'x', 'telegram', 'linkedin']) {
      try {
        report(target, (await publish({ target, key: target, url: shortUrl, title: words.title, caption, ...(target === 'facebook' && coverUrl ? { cover: coverUrl } : {}) })).result)
      } catch (e) {
        log(`${target.toUpperCase()} STEP FAILED: ${e.message}`)
      }
    }
    try {
      let r = (await publish({ target: 'instagram', key: 'instagram-1', url: shortUrl, caption, ...(coverUrl ? { cover: coverUrl } : {}) })).result
      if (r?.pending) r = (await publish({ target: 'finish', key: 'instagram-1', container: r.pending })).result
      report('instagram-1', r)
    } catch (e) {
      log(`INSTAGRAM STEP FAILED: ${e.message}`)
    }
    // It may become one of the day's stories on the handles that have it (src/lib/social/stories.ts).
    await publish({ target: 'story', key: 'story', url: shortUrl, title: words.title, caption, seconds: seconds(shortFile), ...(coverUrl ? { cover: coverUrl } : {}) })
      .then((r) => log(`story: ${r.result?.skipped ?? 'noted'}`), (e) => log(`story: not noted (${e.message})`))
  }
  if (evening) {
    try {
      const url = await toBlob(longFile, `${base}-long.mp4`)
      let coverH
      if (cover) coverH = await toBlob(cover.h, `${base}-cover-h.jpg`, 'image/jpeg').catch((e) => log(`16:9 cover upload failed: ${e.message}`))
      report('facebook-long', (await publish({ target: 'facebook', key: 'facebook-long', url, title: words.title, caption, ...(coverH ? { cover: coverH } : {}) })).result)
    } catch (e) {
      log(`FACEBOOK VIDEO STEP FAILED: ${e.message}`)
    }
  }
}
if (failed) process.exitCode = 1
