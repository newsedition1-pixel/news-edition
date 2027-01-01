#!/usr/bin/env node
/**
 * The daily UP bulletin, v2 (1 Jan 2027). The first one (31 Dec) looked unprofessional to the owner ("Bhut hi bakwaas banaya hai
 * bulletin … poora unprofessional lag rha hai"): 3.5 minutes, two stories from other states, one narrated line per story then
 * long raw bytes, 50 seconds with no narration, a welcome promising a story that never came and a byte replayed after the
 * sign-off. v2 is built like a TV bulletin (ians_bulletin.py): it opens on fast cuts of the night's top three stories (their
 * own pictures, headline in big type), then a moving title with the welcome, then for every story a sting over its own
 * pictures, a written Hindi script read over them in changing shots, the speaker's byte trimmed at a pause (name, then the
 * quote), and a moving close. The clips' own sound plays only in the bytes, never under the narrator; the music bed sits
 * 20 LU under a voice (owner 1 Jan 2027: "background music thoda tez hai ... voice over ... kisi neta ki awaaj nhi aani chahiye").
 *
 * Stories: the site's /api/reel-post/ians-plan (kind "bulletin", lib/reel/bulletinPlan.ts) keeps only clips ABOUT Uttar Pradesh,
 * writes each script (what happened, who said what, why it matters), fact-checks every script against its clip and drops a
 * story it cannot support. Fewer than 6 good UP stories, a voice that fails, or a finished video under 5 minutes: nothing is
 * uploaded that day. The welcome names only stories that are in the bulletin; the title is built from the first story in it.
 *
 * Runs only when IANS_BULLETIN is "on": the workflow passes "on" unless the repository variable says otherwise (owner 1 Jan 2027,
 * after passing sample 6: "Code se chalu karo"), so IANS_BULLETIN=off stops it. IANS_AUTO=dry writes the plan into the run
 * summary and uploads nothing.
 *
 *   node ians/bulletin.mjs                    the daily run (ians-auto.yml mode "bulletin")
 *   node ians/bulletin.mjs --collect          sample, step 1: the day's candidate clips into out/candidates.json (no site, no upload)
 *   node ians/bulletin.mjs --render plan.json sample, step 2: a plan in the site's shape rendered to out/bulletin.mp4 (no upload)
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { accessToken, addToPlaylist, latestUploads, syntheticFromEnv, uploadToYouTube, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { makeBed } from '../pipeline/musicbed.mjs'
import { CLIP_HOST, looksThirdParty, packageSlotTaken, readClip, score, splitQuote } from './pick.mjs'
import { fileOk, inspect, listShorts, setLog, signIn } from './wire.mjs'
import { fetchRetry, netCause } from '../pipeline/netretry.mjs'
import { speak } from './anchor.mjs'
import { bulletinDescription, bulletinPosted, bulletinTitle, istDay } from './bulletinText.mjs'

const env = (k) => (process.env[k] ?? '').trim()
const ARG = process.argv[2] ?? ''
const MODE = env('IANS_AUTO')
const lines = []
const log = (s) => { console.log(s); lines.push(s) }
setLog(log)
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### IANS bulletin ${ARG || ''} (${MODE || 'off'})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }
const MAX_AGE_H = 18
const MIN_STORIES = 6
// Sample 6, which the owner passed on 1 Jan 2027, runs 4:43: the floor sits under it, so a bulletin like the one he passed goes out.
const MIN_SECONDS = 240
// Read after the opening headlines (1 Jan 2027: the bulletin opens on the night's top stories, then the title).
const WELCOME = 'नमस्कार, न्यूज़ एडिशन के यूपी बुलेटिन में आपका स्वागत है। अब खबरें विस्तार से।'
export const PLAYLIST = { title: 'UP चुनाव बुलेटिन', description: 'हर रात उत्तर प्रदेश की बड़ी खबरें और नेताओं के बयान, एक वीडियो में। News Edition' }

async function recentRuns() {
  try {
    const res = await fetchRetry(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ians-auto.yml/runs?per_page=20`, {
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      timeoutMs: 20_000,
    })
    if (!res.ok) { log(`earlier runs not read (${res.status})`); return [] }
    return (await res.json()).workflow_runs ?? []
  } catch (e) { log(`earlier runs not read (${String(e.message ?? e).slice(0, 80)})`); return [] }
}

/** The day's fresh IANS clips that are its own footage, best first (UP first). */
async function candidates() {
  // One page of the wire holds only about 18 clips, of every state: read up to 4 pages for a day's worth of UP stories.
  const token = await signIn()
  const items = []
  for (let page = 1; page <= 4; page++) {
    const got = await listShorts(token, page).catch((e) => { log(`page ${page} not read (${String(e.message).slice(0, 80)})`); return [] })
    items.push(...got)
    if (got.length < 10) break
  }
  const now = Date.now()
  const seen = new Set()
  return items.map(readClip).filter(Boolean)
    .filter((c) => !seen.has(c.name) && seen.add(c.name))
    .filter((c) => !c.at || now - c.at <= MAX_AGE_H * 3_600_000)
    .filter((c) => !looksThirdParty(`${c.title}\n${c.text}`))
    .sort((a, b) => score(b, now) - score(a, now))
    .slice(0, 40)
}

/**
 * True when the clip's pictures carry a Hindi headline of their own (a finished Short with a title card, as in the 1 Jan 2027
 * sample): the top fifth of the picture stays still through the clip (a card, not footage) AND reads as 20 or more Hindi letters.
 * Measured on that sample: the framed clip's top moved 0.6 on average between frames, real footage 5 to 46; rally banners and
 * mic flags move with the camera, so they do not count. Never fails the run.
 */
export function burnedTitle(path, dur) {
  try {
    const W = 180, H = 320
    const frames = [0.2, 0.5, 0.8].map((f) => execFileSync('ffmpeg', ['-v', 'error', '-ss', (dur * f).toFixed(2), '-i', path, '-frames:v', '1', '-vf', `scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-']))
    const top = Math.floor(H * 0.2) * W
    if (frames.some((b) => b.length < top)) return false
    if (topMotion(frames, top) >= 3) return false
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', (dur * 0.5).toFixed(2), '-i', path, '-frames:v', '1', '-vf', 'crop=iw:ih*0.22:0:0,scale=iw*2:-1,format=gray', 'out/burn-top.png'])
    const txt = execFileSync('tesseract', ['out/burn-top.png', '-', '-l', 'hin', '--psm', '6'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()
    return (txt.match(/[\u0900-\u097F]/g) ?? []).length >= 20
  } catch {
    return false
  }
}

/** Mean change of the first `n` grey pixels between consecutive frames (0 to 255). */
export function topMotion(frames, n) {
  let sum = 0
  let count = 0
  for (let k = 1; k < frames.length; k++) for (let p = 0; p < n; p++) { sum += Math.abs(frames[k][p] - frames[k - 1][p]); count++ }
  return count ? sum / count : 0
}

/** Versions of one day's bulletin before the day is left without one. */
const TRIES = 2

/**
 * The common quality gate (pipeline/quality.mjs, owner 1 Jan 2027), which every NewsEdition video passes before it is public. It is
 * loaded when the run starts to check, so this file works with or without it: where the gate is not in the code yet, the answer is
 * a fail and nothing is uploaded (the bulletin never goes public unchecked).
 */
export async function qualityCheck(file, meta, load = () => import('../pipeline/quality.mjs')) {
  let gate
  try { gate = (await load()).qualityGate } catch { gate = null }
  if (typeof gate !== 'function') return { pass: false, missing: true, reasons: [{ code: 'no-gate', what: 'the common quality check (pipeline/quality.mjs) is not in this code, so nothing is uploaded' }] }
  return gate(file, meta)
}

/** Downloads a clip and runs the single-Reel checks; returns { path, dur } or null. */
async function fetchClip(c, i) {
  let file = null
  for (const u of c.files ?? [`${CLIP_HOST}videos/${c.name}-raw.mp4`, `${CLIP_HOST}videos/${c.name}.mp4`]) if (await fileOk(u).catch(() => false)) { file = u; break }
  if (!file) { log(`skip (no file): ${c.title}`); return null }
  const path = `out/bul-clip${i}.mp4`
  const res = await fetch(file, { signal: AbortSignal.timeout(180_000) })
  if (!res.ok) { log(`skip (download ${res.status}): ${c.title}`); return null }
  writeFileSync(path, Buffer.from(await res.arrayBuffer()))
  const { dur, ocr } = inspect(path)
  if (!(dur >= 8 && dur <= 300)) { log(`skip (${dur.toFixed(0)} s): ${c.title}`); return null }
  if (looksThirdParty(ocr)) { log(`skip (other channel's footage on screen): ${c.title}`); return null }
  // A clip with a headline already burned into its frames (a finished Short with someone's title card) would put another
  // package's graphics inside the bulletin: left out.
  if ((ocr.match(/[\u0900-\u097F]/g) ?? []).length >= 15 || burnedTitle(path, dur)) { log(`skip (headline burned into the pictures): ${c.title}`); return null }
  return { path, dur }
}

/** The place line from the clip's own text ("मुरादाबाद, यूपी: …" -> "मुरादाबाद, उत्तर प्रदेश"), '' if none. */
export function placeOf(text) {
  const m = String(text ?? '').match(/^\s*([^:;\n|]{3,40}?)\s*[:;]/)
  if (!m || !/[\u0900-\u097F]/.test(m[1])) return ''
  return m[1].replace(/\bयूपी\b|यूपी/g, 'उत्तर प्रदेश').replace(/\s+/g, ' ').trim()
}

/** The speaker's own words from a statement headline, for the byte's screen; '' if the headline is not one. */
export function quoteOf(title) {
  return splitQuote(title)?.words ?? ''
}

/**
 * Voices a plan and renders it. plan: { stories: [{ id, headline, speaker, post, script }], rundown: [id], intro, outro };
 * files: id -> local clip. Returns { file, info } or null when too little could be voiced. Every story needs its script voiced:
 * a story whose voice fails is left out (never shown without narration).
 */
async function voiceAndRender(plan, files, day) {
  if (!env('ELEVENLABS_API_KEY')) { log('no narrator key: no bulletin'); return null }
  const reuse = env('BULLETIN_VOICES') // a folder of voice files reused by their text: an earlier sample's, or this run's for a remake
  const voiced = async (text, file) => {
    if (!text) return ''
    const key = reuse ? `${reuse}/${createHash('sha1').update(text).digest('hex').slice(0, 16)}.mp3` : ''
    if (key && existsSync(key)) { copyFileSync(key, file); return file }
    try {
      await speak(text, file)
      if (reuse && existsSync(file)) { mkdirSync(reuse, { recursive: true }); copyFileSync(file, key) }
      return existsSync(file) ? file : ''
    } catch (e) { log(`narrator line failed (${String(e.message).slice(0, 80)})`); return '' }
  }
  const stories = []
  let chars = 0
  for (const [i, s] of plan.stories.entries()) {
    const brief = s.kind === 'brief'
    if (!brief && !files[s.id]) continue
    const voice = await voiced(s.script, `out/bul-story${i}.mp3`)
    chars += s.script.length
    if (!voice) { log(`story left out (no narration): ${s.headline}`); continue }
    stories.push(brief ? { ...s, voice } : { ...s, file: files[s.id], voice })
  }
  if (stories.length < MIN_STORIES) { log(`only ${stories.length} narrated stories: no bulletin`); return null }
  const welcome = plan.intro || WELCOME
  const introVoice = await voiced(welcome, 'out/bul-intro.mp3')
  chars += welcome.length
  const rundown = []
  for (const [k, id] of (plan.rundown ?? []).entries()) {
    const idx = stories.findIndex((s) => s.id === id)
    if (idx < 0) continue
    const text = stories[idx].headline
    const voice = await voiced(text, `out/bul-run${k}.mp3`)
    chars += text.length
    if (voice) rundown.push({ story: idx, voice, text })
  }
  log(`narration: ${stories.length} stories, rundown ${rundown.length}, about ${chars} characters`)
  let music = ''
  try { makeBed('out/bul-music.wav', `bulletin-${day}`, 30); music = 'out/bul-music.wav' } catch (e) { log(`music bed not made (${e.message})`) }
  writeFileSync('out/bul-plan.json', JSON.stringify({ day, outro: plan.outro, music, intro_voice: introVoice, intro_text: introVoice ? welcome : '', rundown, stories }))
  execFileSync('python3', ['ians/ians_bulletin.py', 'out/bul-plan.json', 'out/bulletin.mp4'], { stdio: 'inherit' })
  const info = JSON.parse(readFileSync('out/bulletin.json', 'utf8'))
  log(`rendered: ${info.seconds} s, ${info.stories} stories`)
  return { file: 'out/bulletin.mp4', info, stories }
}

/** Characters one voicing of a plan costs: every story's script, the welcome and the headlines read in the opening. */
export function voiceNeed(plan) {
  const byId = new Map((plan.stories ?? []).map((s) => [s.id, s]))
  let n = (plan.intro || WELCOME).length
  for (const s of plan.stories ?? []) n += String(s.script ?? '').length
  for (const id of plan.rundown ?? []) n += String(byId.get(id)?.headline ?? '').length
  return n
}

/** What the other voiced videos (packages, Haryana packages, statement Shorts, newsroom) use a day, by estimate (1 Jan 2027). */
const OTHERS_PER_DAY = Number(env('BULLETIN_VOICE_OTHERS_PER_DAY')) || 3000

/**
 * Whether tonight's bulletin fits in the narrator's monthly credits without taking the voice from the other videos: what is
 * left after it must still cover their daily use until the credits reset. sub: ElevenLabs' /v1/user/subscription answer.
 */
export function voiceBudget(sub, need, now = Date.now(), perDay = OTHERS_PER_DAY) {
  const left = Number(sub.character_limit) - Number(sub.character_count)
  const days = Math.max(0, (Number(sub.next_character_count_reset_unix) * 1000 - now) / 86_400_000)
  const keep = Math.ceil(days * perDay)
  return { left, keep, ok: Number.isFinite(left) && left - need >= keep }
}

/** The narrator account's credits, or null when they cannot be read (the bulletin then goes ahead as before). */
async function voiceCredits() {
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': env('ELEVENLABS_API_KEY') }, signal: AbortSignal.timeout(20_000) })
    if (!res.ok) { log(`voice credits: ElevenLabs answered ${res.status}`); return null }
    const j = await res.json()
    return Number.isFinite(Number(j.character_limit)) && Number.isFinite(Number(j.character_count)) ? j : null
  } catch (e) { log(`voice credits: ${String(e.message ?? e).slice(0, 80)}`); return null }
}

/** The bulletin's own checks before any upload (the common quality check for every video is added on top when it lands). */
export function bulletinReady(info, stories) {
  if (!info || stories.length < MIN_STORIES) return `only ${stories.length} stories`
  const withClip = stories.filter((s) => s.kind !== 'brief').length
  if (withClip < MIN_STORIES - 2) return `only ${withClip} stories with pictures`
  if (info.seconds < MIN_SECONDS) return `only ${Math.round(info.seconds)} s long (at least ${MIN_SECONDS})`
  return ''
}

async function collect() {
  mkdirSync('out', { recursive: true })
  const clips = await candidates()
  const out = []
  for (const [i, c] of clips.entries()) {
    if (out.length >= 24) break
    const got = await fetchClip(c, i)
    if (!got) continue
    out.push({ id: String(out.length), name: c.name, title: c.title, text: c.text.slice(0, 900), at: c.at ? new Date(c.at).toISOString() : null, seconds: Number(got.dur.toFixed(1)) })
  }
  writeFileSync('out/candidates.json', JSON.stringify({ day: istDay(), clips: out }, null, 1))
  log(`candidates: ${out.length}`)
}

async function renderSample(planFile) {
  mkdirSync('out', { recursive: true })
  const plan = JSON.parse(readFileSync(planFile, 'utf8'))
  const files = {}
  for (const [i, s] of plan.stories.entries()) {
    if (s.kind === 'brief') continue
    const got = await fetchClip({ name: s.name, title: s.headline }, i)
    if (got) files[s.id] = got.path
  }
  const made = await voiceAndRender(plan, files, plan.day || istDay())
  if (!made) return
  const why = bulletinReady(made.info, made.stories)
  log(why ? `would NOT upload: ${why}` : 'passes the bulletin\'s own checks (sample: nothing uploaded)')
  writeFileSync('out/bulletin-words.txt', `${bulletinTitle(plan.day || istDay(), made.stories[0].headline)}\n\n${bulletinDescription({ day: plan.day || istDay(), intro: plan.intro, chapters: made.info.chapters, outro: plan.outro })}\n`)
}

async function daily() {
  if (env('IANS_BULLETIN') !== 'on') return log('off (repository variable IANS_BULLETIN is not "on")')
  if (MODE !== 'on' && MODE !== 'dry') return log('off (repository variable IANS_AUTO is not "on" or "dry")')
  if (packageSlotTaken(await recentRuns(), 'bulletin', Date.now(), process.env.GITHUB_RUN_ID)) return log('this slot\'s bulletin run already ran (catch-up not needed)')
  const day = istDay()
  let token = null
  if (youtubeConfigured()) token = await accessToken()
  else token = (await site('/api/newsroom/youtube-token')).token ?? null
  if (!token) throw new Error('YouTube is not reachable')
  if (bulletinPosted(await latestUploads(token, 50), day)) return log(`the bulletin of ${day} is already on the channel`)

  const clips = await candidates()
  log(`candidate clips: ${clips.length}`)
  if (clips.length < MIN_STORIES) return log('too few fresh clips for a bulletin')
  // A remade version reuses the voice of every line it keeps unchanged, so one remake does not pay for the same words twice.
  process.env.BULLETIN_VOICES ||= 'out/voices-run'
  // Made, checked by the common quality gate, and made again when it is not good enough (owner 1 Jan 2027: "pahle tum check
  // kroge ki accha bna hai … to hi pass krk auto publish kroge … dubara accha banake"): at most TRIES versions, then nothing.
  let note = ''
  let passed = null
  for (let attempt = 1; attempt <= TRIES && !passed; attempt++) {
    const r = await site('/api/reel-post/ians-plan', { method: 'POST', body: JSON.stringify({ kind: 'bulletin', note, clips: clips.map((c, i) => ({ id: String(i), title: c.title, text: c.text.slice(0, 600) })) }) })
    if (!r.plan) return log(`no bulletin: ${r.skip ?? 'no plan'}`)
    log(`plan ${attempt}: ${r.plan.stories.length} UP stories: ${r.plan.stories.map((s) => s.headline).join(' || ')}`)
    if (MODE === 'dry') return log('dry run: nothing rendered or uploaded')
    if (attempt === 1) {
      const need = voiceNeed(r.plan)
      const credit = await voiceCredits()
      if (!credit) log(`voice credits not read: going ahead (about ${need} characters)`)
      else {
        const b = voiceBudget(credit, need)
        log(`voice credits: ${b.left} left, about ${need} for this bulletin, ${b.keep} kept for the other videos until the monthly reset`)
        if (!b.ok) return log('no bulletin tonight: the voice credits left are kept for the other videos until the monthly reset')
      }
    }

    mkdirSync('out', { recursive: true })
    const files = {}
    for (const s of r.plan.stories) {
      if (s.kind === 'brief') continue // a graphics story from the site's own reporting: no clip
      const c = clips[Number(s.id)]
      s.place = s.place || placeOf(c.text)
      s.quote = s.quote || quoteOf(c.title)
      const got = await fetchClip(c, Number(s.id))
      if (got) files[s.id] = got.path
    }
    const made = await voiceAndRender(r.plan, files, day)
    if (!made) return
    const why = bulletinReady(made.info, made.stories)
    if (why) return log(`not uploaded: ${why}`)

    const title = bulletinTitle(day, made.stories[0].headline)
    const description = bulletinDescription({ day, intro: r.plan.intro, chapters: made.info.chapters, outro: r.plan.outro })
    const q = await qualityCheck(made.file, { id: `bulletin-${day}`, kind: 'bulletin', title, description, script: made.stories.map((s) => ({ headline: s.headline, narration: s.script })), source: 'bulletin', attempt })
    if (q.pass) { passed = { made, title, description }; break }
    if (q.error || q.stopped || q.missing) return log(`not uploaded: ${q.reasons.map((x) => x.what).join('; ')}`)
    note = q.reasons.map((x) => x.what).join('; ').slice(0, 500)
    log(`version ${attempt} did not pass the quality check: ${note}`)
  }
  if (!passed) return log(`not uploaded: no version passed the quality check in ${TRIES} tries`)
  const { made, title, description } = passed
  // Real news footage, plain graphics and a generic narrator voice, no AI person or altered scene: not declared "altered or
  // synthetic" (owner 1 Jan 2027, "Sabhi jagah hta do"; the rule in pipeline/youtube.mjs). BULLETIN_SYNTHETIC=true labels it again.
  let up
  try {
    up = await uploadToYouTube(made.file, { title, description, tags: ['NewsEdition', 'UP News', 'Uttar Pradesh', 'UP Election', 'Hindi News', 'यूपी समाचार'], lang: 'hi', privacy: 'public', synthetic: syntheticFromEnv(env('BULLETIN_SYNTHETIC') || 'false'), token, source: 'bulletin' })
  } catch (e) {
    if (!e.graphicSkip) throw e
    return log(`kept off YouTube by the graphic filter: ${e.message}`)
  }
  log(`posted: https://youtu.be/${up.id} (${up.privacy}) ${title}`)
  try {
    const p = await addToPlaylist(token, PLAYLIST, up.id)
    log(`playlist: added to "${PLAYLIST.title}"${p.made ? ' (playlist made)' : ''}`)
  } catch (e) {
    log(`playlist: not added (${String(e.message).slice(0, 120)})`)
  }
}

// Runs only as a script, so the tests can load the file's helpers.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const job = ARG === '--collect' ? collect() : ARG === '--render' ? renderSample(process.argv[3]) : daily()
  job.then(summary).catch((e) => { log(`IANS bulletin failed: ${e.message}${netCause(e)}`); summary(); process.exit(1) })
}
