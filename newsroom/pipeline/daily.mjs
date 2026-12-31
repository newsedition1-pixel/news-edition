#!/usr/bin/env node
/**
 * NewsEdition AI newsroom: one video slot. Runs inside the newsroom GitHub Actions workflow.
 *
 *   NEWSROOM_LANG=hi node pipeline/daily.mjs
 *
 * 1. Asks the site (/api/newsroom/story) for the next story and its checked script. The run proves its identity
 *    with GitHub's OIDC token, so no site secret is stored on GitHub.
 * 2. Makes the voice, the AI anchor and the graphics, renders the 16:9 video (up to 3 minutes) and cuts 2 to 4
 *    vertical Shorts/Reels from it (1 to 3 segments with the hook drawn over the first seconds; each under a minute).
 * 3. Uploads, depending on NEWSROOM_PUBLISH (a repository variable):
 *      off      (default) render only, post nothing
 *      private  YouTube uploads as private videos, nothing on Facebook or Instagram
 *      public   YouTube public (once Google has audited the API project), the video on the Facebook Page and
 *               every Short as an Instagram Reel, through the site, which only posts when its social posting is on
 *    YouTube gets ONE upload per story: the first Short, or the 16:9 video when NEWSROOM_YT_FORMAT is 'long'.
 *    NEWSROOM_TEST=1 renders a test video from the next story without reserving it; it uploads nothing, or at most
 *    private YouTube videos when NEWSROOM_PUBLISH is private.
 */
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { produce, renderClip } from './produce.mjs'
import { accessToken, uploadToYouTube, youtubeConfigured, youtubePick } from './youtube.mjs'
import { toVoiceBulletin, voiceDisclosure } from './bulletin.mjs'
import { makeThumbnail, setYouTubeThumbnail } from './thumbnail.mjs'
import { addAiPictures } from './aipictures.mjs'
import { addClips, slugQuery } from './pexels.mjs'
import { QUALITY_EXIT, qualityGate } from './quality.mjs'

const SITE = (process.env.SITE_URL || 'https://newsedition.in').replace(/\/$/, '')
const LANG = process.env.NEWSROOM_LANG === 'en' ? 'en' : 'hi'
const TEST = process.env.NEWSROOM_TEST === '1'
const ASKED = ['off', 'private', 'public'].includes(process.env.NEWSROOM_PUBLISH) ? process.env.NEWSROOM_PUBLISH : 'off'
// A test run never uploads in public: at most private YouTube uploads.
const MODE = TEST && ASKED === 'public' ? 'private' : ASKED
const log = (...a) => console.log('[newsroom]', ...a)
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)

async function oidcToken() {
  const base = process.env.ACTIONS_ID_TOKEN_REQUEST_URL
  if (!base) throw new Error('no GitHub OIDC token (the workflow needs permissions: id-token: write)')
  const res = await fetch(`${base}${base.includes('?') ? '&' : '?'}audience=${encodeURIComponent('https://newsedition.in')}`, {
    headers: { Authorization: `bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` },
  })
  if (!res.ok) throw new Error(`OIDC token request failed: ${res.status}`)
  return (await res.json()).value
}

async function site(path, init = {}) {
  const res = await fetch(`${SITE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await oidcToken()}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(300_000),
  })
  const text = await res.text()
  let body = {}
  try { body = JSON.parse(text) } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`${path} ${res.status}: ${body.error ?? text.slice(0, 200)}${body.reason ? ` (${body.reason})` : ''}`)
  return body
}

async function toBlob(file, pathname) {
  const { token } = await site('/api/newsroom/upload-token', { method: 'POST', body: JSON.stringify({ pathname }) })
  const blob = await put(pathname, readFileSync(file), { access: 'public', token, contentType: 'video/mp4', multipart: true })
  return blob.url
}

const istDate = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)

log(`slot: ${LANG}, mode: ${MODE}${TEST ? ' (test)' : ''}`)
const answer = await site(`/api/newsroom/story?lang=${LANG}${TEST ? '&test=1' : ''}`)
if (answer.skip) {
  log(`no video this slot: ${answer.skip}`)
  summary(`No video (${LANG}): ${answer.skip}`)
  process.exit(0)
}
const { story } = answer
log(`story: ${story.slug} — ${story.script.title}`)
summary(`**${LANG.toUpperCase()}**: ${story.script.title} (${story.url})`)
writeFileSync('out-story.json', JSON.stringify(story, null, 2))

// Licensed story pictures (Wikimedia Commons, or the site's own AI cover): shown full screen in voice-over segments
// that would otherwise show only a headline card. Their credits go into every upload's description and caption.
/** A licensed wide photo from Wikimedia Commons for the story, when the site sent none (older site versions). */
async function commonsPhoto(query) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: '6', gsrlimit: '10', prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '1600',
  })
  try {
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, { headers: { 'User-Agent': 'NewsEditionBot/1.0 (https://newsedition.in; newsroom video picture)' }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    for (const page of (await res.json()).query?.pages ?? []) {
      const ii = page.imageinfo?.[0]
      const meta = ii?.extmetadata ?? {}
      const licence = String(meta.LicenseShortName?.value ?? '')
      if (!ii?.thumburl || !(ii.width >= 1000 && ii.width >= ii.height * 1.2)) continue
      if (!/^(CC BY(-SA)? [\d.]+|CC0|Public domain)/i.test(licence)) continue
      const author = String(meta.Artist?.value ?? '').replace(/<[^>]+>/g, '').trim().slice(0, 80)
      return { src: ii.thumburl, ai: false, credit: `Photo: ${page.title.replace(/^File:/, '').slice(0, 100)}${author ? ` by ${author}` : ''}, ${licence}, via Wikimedia Commons (${ii.descriptionurl})` }
    }
  } catch { /* no picture */ }
  return null
}

// Licensed video clips (Pexels) under the news parts, found from the writer's English search terms. Needs the
// PEXELS_API_KEY secret; parts without a clip keep their graphics (or a picture below).
// The bulletin look (TV layout, clips, pictures) is on only when NEWSROOM_NEW_LOOK is 1: a run input for previews,
// or the repository variable once the owner approves it. Until then live videos keep the first layout.
const NEW_LOOK = process.env.NEWSROOM_NEW_LOOK === '1'
if (NEW_LOOK) story.script.spec.look = 'bulletin'
// No presenter unless NEWSROOM_ANCHOR is "on": Amit asked on 21 Dec 2026 to remove the AI anchor ("professional
// look nahi aa raha"). Every part is then voice over full-screen pictures, and the words say the voice is AI.
const ANCHOR_ON = process.env.NEWSROOM_ANCHOR === 'on'
if (!ANCHOR_ON) {
  toVoiceBulletin(story.script.spec, { title: story.script.title, lang: LANG })
  voiceDisclosure(story.words, LANG)
  log('no presenter: voice-over bulletin')
}
const clipCredits = NEW_LOOK ? await addClips(story.script.spec, slugQuery(story.slug)) : new Set()
// AI illustrations drawn for this story replace the stock clips of each part (NEWSROOM_AI_PICTURES=1).
const aiPicLine = NEW_LOOK
  ? await addAiPictures(story.script.spec, {
    illustrate: async (scene, context) => (await site('/api/newsroom/illustrate', { method: 'POST', body: JSON.stringify({ scene, context }) })).image,
    context: story.script.title,
    sensitiveText: [story.slug],
  })
  : ''
// Stock clips that an AI picture replaced are no longer in the video, so they are not credited.
const usedClips = new Set(story.script.spec.segments.flatMap((s) => s.clips ?? []).map((c) => c.src))

// Pictures are on only when NEWSROOM_PHOTOS is 1 (a run input or the repository variable), so they can be previewed first.
const PHOTOS_ON = NEW_LOOK || process.env.NEWSROOM_PHOTOS === '1'
if (!PHOTOS_ON) story.photos = []
else if (!Array.isArray(story.photos) && LANG === 'en') {
  const p = await commonsPhoto(story.script.topic || story.script.title)
  story.photos = p ? [p] : []
}
const photos = (story.photos ?? []).filter((p) => p && /^https:/.test(p.src))
if (photos.length) {
  const slots = story.script.spec.segments.filter((s) => s.role === 'vo' && !s.clips && (!s.visual || s.visual.kind === 'headline'))
  const targets = slots.length ? slots : story.script.spec.segments.filter((s) => s.role === 'vo' && !s.clips).slice(0, 1)
  targets.forEach((s, i) => {
    const p = photos[i % photos.length]
    s.visual = { kind: 'image', src: p.src, ai: p.ai, caption: p.ai ? undefined : 'Wikimedia Commons' }
  })
  const credits = photos.filter((p) => p.credit).map((p) => p.credit).join('\n')
  if (credits) {
    story.words.youtube.description = `${story.words.youtube.description}\n\n${credits}`.slice(0, 4900)
    story.words.caption = `${story.words.caption}\n\n${credits}`.slice(0, 2000)
    for (const sh of story.words.shorts ?? []) {
      if (sh.youtube) sh.youtube.description = `${sh.youtube.description}\n\n${credits}`.slice(0, 4900)
      if (sh.caption) sh.caption = `${sh.caption}\n\n${credits}`.slice(0, 2000)
    }
  }
  log(`pictures: ${photos.map((p) => (p.ai ? 'AI cover' : 'Wikimedia')).join(', ')} on ${targets.map((s) => s.id).join(', ')}`)
}

const lines = [
  aiPicLine,
  clipCredits.size && [...usedClips].some((s) => s.startsWith('broll/')) ? `Video clips: ${[...clipCredits].join(', ')}, used under the Pixabay Content License or the Pexels licence.` : '',
].filter(Boolean)
for (const line of lines) {
  story.words.youtube.description = `${story.words.youtube.description}\n\n${line}`.slice(0, 4900)
  story.words.caption = `${story.words.caption}\n\n${line}`.slice(0, 2000)
  for (const sh of story.words.shorts ?? []) {
    if (sh.youtube) sh.youtube.description = `${sh.youtube.description}\n\n${line}`.slice(0, 4900)
    if (sh.caption) sh.caption = `${sh.caption}\n\n${line}`.slice(0, 2000)
  }
}

// The date on screen (IST), and where a studio presenter stands: in the middle of her frame, so the vertical
// Short centres on her (the talking photo stands at the right).
const spec0 = story.script.spec
spec0.dateLine = new Date(Date.now() + 330 * 60_000).toLocaleDateString(LANG === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
if ((process.env.NEWSROOM_AVATAR_ID || '').trim()) spec0.anchorFocusX = Number(process.env.NEWSROOM_ANCHOR_FOCUS || 0.5)

const tag = 'news'
const made = await produce(story.script.spec, { outDir: 'out', tag, formats: ['NewsLong'] })
// The YouTube thumbnail: the first Short's hook (short and punchy), else the video title, over a story picture.
const thumb = makeThumbnail(made.spec, { title: story.words.shorts?.[0]?.hook || story.script.title, label: made.spec.topic, photos: story.photos })

// The vertical Shorts/Reels: 1 to 3 segments of the same video (voice and anchor reused), with the hook drawn big
// over the first seconds while the voice already runs. (Until Dec 2026 a silent 2.2 s title card came first, and
// most viewers swiped away within it.)
const HOOK_S = 2.6
const clips = []
for (const [i, sh] of (story.words.shorts ?? []).entries()) {
  const spec = { ...made.spec, hook: { text: sh.hook, seconds: HOOK_S }, segments: made.spec.segments.filter((x) => sh.segments.includes(x.id)) }
  const file = renderClip(spec, `out/${tag}-short-${i + 1}.mp4`)
  clips.push({ file, words: sh, n: i + 1 })
  log(`short ${i + 1}: ${sh.hook} (${spec.segments.reduce((a, x) => a + x.duration, 0).toFixed(1)} s)`)
}

if (MODE === 'off') {
  log(`render only: nothing was posted (NEWSROOM_PUBLISH is off or this is a test); ${clips.length} shorts`)
  summary(`Rendered the video and ${clips.length} shorts; nothing was posted.`)
  process.exit(0)
}

const privacy = MODE === 'public' ? 'public' : 'private'
// The quality check (owner 1 Jan 2027): every file is checked on its own before anything goes out; one that fails is left out. The
// site lets this story's posts through once one of its files has passed.
let pass = null
let longOk = MODE !== 'public'
if (MODE === 'public') {
  const segs = (ids) => (story.script.spec.segments ?? []).filter((x) => !ids || ids.includes(x.id)).map((x) => ({ headline: String(x.strap ?? ''), narration: String(x.text ?? '') }))
  const check = async (file, kind, w, ids) => {
    const q = await qualityGate(file, { id: `newsroom-${story.articleId}`, kind, title: w.youtube?.title ?? story.words.youtube.title, description: w.youtube?.description ?? '', caption: w.caption ?? '', subject: story.script.title, script: segs(ids), source: '' })
    if (q.pass) pass = q.token
    return q.pass
  }
  longOk = await check(made.long, 'package-wide', story.words)
  for (const c of [...clips]) if (!(await check(c.file, 'package3d', c.words, c.words.segments))) clips.splice(clips.indexOf(c), 1)
  log(`quality check: 16:9 ${longOk ? 'passed' : 'left out'}, ${clips.length} shorts passed`)
  if (!pass) { summary('**Not published:** nothing passed the quality check.'); process.exit(QUALITY_EXIT) }
}
// YouTube's default API quota (10,000 units a day) allows 6 uploads a day. Owner 23 Dec 2026: the channel's subscribers
// came for Hindi news, so YouTube gets the Hindi slots only (NEWSROOM_YT_LANGS, default 'hi'; 'hi,en' brings English
// back). Each slot sends ONE upload for its story (youtubePick: the first Short by default, the 16:9 video when the
// repository variable NEWSROOM_YT_FORMAT is 'long'), so the same story never goes up twice. Facebook still gets the
// 16:9 video and Instagram every Short.
const YT_LANGS = String(process.env.NEWSROOM_YT_LANGS || 'hi').split(',').map((s) => s.trim()).filter(Boolean)
const YT_THIS_SLOT = YT_LANGS.includes(LANG)
const YT_PICK = youtubePick(process.env.NEWSROOM_YT_FORMAT, clips.length)
const youtube = {}
let ytError = null
let ytToken = null
if (!YT_THIS_SLOT) {
  log(`YouTube: skipped, this channel gets ${YT_LANGS.join(', ')} slots only (NEWSROOM_YT_LANGS)`)
  summary(`- youtube: skipped (${LANG} slot; YouTube gets ${YT_LANGS.join(', ')} only)`)
} else if (!youtubeConfigured()) {
  const t = await site('/api/newsroom/youtube-token').catch((e) => ({ skip: e.message }))
  if (t.token) ytToken = t.token
  else log(`YouTube is not connected: ${t.skip} (connect it once at ${SITE}/api/newsroom/youtube)`)
}
if (YT_THIS_SLOT && (youtubeConfigured() || ytToken)) {
  try {
    if (YT_PICK === 'short' ? !clips.length : !longOk) log('YouTube: skipped, its file did not pass the quality check')
    else if (YT_PICK === 'short') {
      const c = clips[0]
      const r = await uploadToYouTube(c.file, { ...c.words.youtube, lang: LANG, privacy, token: ytToken ?? undefined, source: 'newsroom' })
      youtube[`youtube-short-${c.n}`] = r
      log(`YouTube Short ${c.n}: https://youtu.be/${r.id} (${r.privacy}); the 16:9 video is not uploaded (one upload per story)`)
    } else {
      const long = await uploadToYouTube(made.long, { ...story.words.youtube, lang: LANG, privacy, token: ytToken ?? undefined, source: 'newsroom' })
      youtube.youtube = long
      log(`YouTube video: https://youtu.be/${long.id} (${long.privacy}); no Short of this story (one upload per story)`)
      if (thumb) {
        try {
          await setYouTubeThumbnail(long.id, thumb, ytToken ?? (await accessToken()))
          log('YouTube thumbnail set')
        } catch (e) {
          // Custom thumbnails need a verified YouTube channel (phone verification in YouTube Studio).
          log(`YouTube thumbnail not set: ${e.message}`)
        }
      }
    }
  } catch (e) {
    // The graphic-visuals filter (owner 31 Dec 2026): kept off YouTube on purpose, not a failure.
    if (e.graphicSkip) {
      log(`YouTube: skipped, ${e.message}`)
      summary(`- youtube: skipped (${e.message})`)
    } else {
      ytError = e.message
      log(`YOUTUBE FAILED: ${e.message}`)
    }
  }
}

const publish = (body) => site('/api/newsroom/publish', { method: 'POST', body: JSON.stringify({ articleId: story.articleId, lang: LANG, pass, ...body }) })
const report = (key, r) => {
  const line = `${key}: ${r?.ok ? `posted ${r.ref ?? ''}` : r?.skipped ?? r?.error ?? 'not posted'}`
  log(line)
  summary(`- ${line}`)
}
await publish({ target: 'record', key: 'youtube', youtube: Object.fromEntries(Object.entries(youtube).map(([k, v]) => [k, { id: v.id, privacy: v.privacy }])) })
for (const [k, v] of Object.entries(youtube)) report(k, { ok: true, ref: `${v.id} (${v.privacy})` })

if (MODE === 'public') {
  const base = `newsroom/${istDate()}/${story.slug.slice(0, 100)}-${LANG}`
  if (longOk) try {
    const url = await toBlob(made.long, `${base}-long.mp4`)
    const r = await publish({ target: 'facebook', key: 'facebook', url, title: story.words.youtube.title, caption: story.words.caption })
    report('facebook', r.result)
  } catch (e) {
    log(`FACEBOOK STEP FAILED: ${e.message}`)
  }
  // Owner 23 Dec 2026: every video on every handle, one Short per story. Instagram's 24-hour API limit (50 posts) is shared with
  // the articles and the statement cards, so Instagram now gets the first Short only (NEWSROOM_IG_SHORTS raises it, up to 3), and
  // X, Telegram and LinkedIn get that same first Short. NEWSROOM_FANOUT=off keeps them out.
  const IG_SHORTS = Math.min(Math.max(Number.parseInt(process.env.NEWSROOM_IG_SHORTS || '1', 10) || 1, 1), 3)
  const urls = {}
  if (clips.length && process.env.NEWSROOM_FANOUT !== 'off') {
    const c = clips[0]
    try {
      urls[c.n] = await toBlob(c.file, `${base}-short-${c.n}.mp4`)
      for (const target of ['x', 'telegram', 'linkedin']) {
        try {
          const r = (await publish({ target, key: target, url: urls[c.n], title: c.words.youtube?.title ?? story.words.youtube.title, caption: c.words.caption })).result
          report(target, r)
        } catch (e) {
          log(`${target.toUpperCase()} STEP FAILED: ${e.message}`)
        }
      }
    } catch (e) {
      log(`SHORT UPLOAD FAILED: ${e.message}`)
    }
  }
  for (const c of clips.slice(0, IG_SHORTS)) {
    const key = `instagram-${c.n}`
    try {
      const url = urls[c.n] ?? (await toBlob(c.file, `${base}-short-${c.n}.mp4`))
      let r = (await publish({ target: 'instagram', key, url, caption: c.words.caption })).result
      // Instagram can take a few minutes to process a Reel: try to finish it once more.
      if (r?.pending) r = (await publish({ target: 'finish', key, container: r.pending })).result
      report(key, r)
    } catch (e) {
      log(`${key.toUpperCase()} STEP FAILED: ${e.message}`)
    }
  }
}
if (ytError) process.exitCode = 1
