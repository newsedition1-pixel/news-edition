#!/usr/bin/env node
/**
 * Haryana news packages (ians-auto.yml, mode haryana; owner 31 Dec 2026: "Daily 2 Haryana k news package add krdo", first one
 * seen and approved by him the same evening): at 7:30 AM and 2:15 PM IST the best Haryana story IANS filmed becomes one short of
 * about a minute, in the format he approved: a big hook, our Hindi narrator over the story's own pictures, the people concerned
 * in their own voice, a question to the viewer. Posted like the other packages (YouTube Short, Instagram, Facebook, X).
 *
 *   node ians/haryana-package.mjs
 *
 * Politics is part of them (owner 1 Jan 2027: "political news package bhi rakhna hai"): the afternoon package takes a political story of
 * the state first, with the leader's own voice, the other side's answer when IANS filmed one, every claim given to who made it.
 *
 * One story from one clip (haryana.mjs picks, no AI): our own licensed footage only, no "Source" text on it, not told yet by
 * clip or by event. The transcript and IANS's text go to the site, which writes the script and checks every line against them
 * (/api/reel-post/haryana-plan, src/lib/reel/haryanaPlan.ts). Public reaction (owner: "news package me public reaction bhi mil
 * jaaye to best rhega"): an ordinary person speaking in the clip, or IANS's own reaction clip on the same story; never a staged
 * or made-up voice. With no Haryana story left, a 3D package tells one of the site's own Haryana
 * articles (threeD); with none of those the slot stays empty: nothing else is dressed up as Haryana news.
 * The finished file goes to reel-post.mjs, where the quality gate (owner 1 Jan 2027) checks it before anything is uploaded. When only
 * its title is refused, the same video is tried once more with the title the check wrote; when the video is refused, one more story is made.
 * At most two checks a slot, because each one costs money; quotes are cut to where the person speaks and measured faults stop here, unpaid.
 * In a crime story the faces of everybody but the speaker are blurred (ians_blur.py; no blur, no crime story). A political story
 * shows its figures on a number card while the narrator says them (ians_numbers.py): it is often one press conference. Both 1 Jan 2027, no cost.
 * A story the check stopped is written differently the next time, with the reasons in hand, and left alone after the second time
 * (ians-state/haryana-refused.json, kept between runs by the workflow; 2 Jan 2027).
 * IANS_HARYANA=off stops these packages; IANS_PACKAGES=off stops all packages; IANS_AUTO=dry only writes the script in the run.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { accessToken, latestUploads, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { betterTitle, measure, QUALITY_EXIT } from '../pipeline/quality.mjs'
import { fetchRetry, netCause } from '../pipeline/netretry.mjs'
import { alreadyPosted, looksThirdParty, marker, packageSlotTaken, readClip } from './pick.mjs'
import { fileOk, inspect, listHaryana, listShorts, setLog, signIn } from './wire.mjs'
import { signoffVoice, speak } from './anchor.mjs'
import { addRefusal, hasAiScene, hasByte, haryanaStories, haryanaTexts, isCrime, otherSide, peopleOn, privateText, refusedNow, sharePictures, shotsFrom, storySlug, tightQuote, withoutRefused } from './haryana.mjs'

const env = (k) => (process.env[k] ?? '').trim()
const MODE = env('IANS_AUTO')
const MAX_CLIP_S = 240 // these packages run 1 to 3 minutes; the 140 s limit of the statement Reels would lose half of them
const TRIES = 3
/** Seconds of speech turned into text in one run, all clips together: with the script, the picture check and the X post a package stays near ₹3.5, so two a day stay within the ₹7 the owner agreed to on 1 Jan 2027. */
const LISTEN_S = 180
/** The most one clip gets of it, so a long first clip leaves enough for the next story (1 Jan 2027: it did not). */
const LISTEN_CLIP_S = 90
let listened = 0
const lines = []
const log = (s) => { console.log(s); lines.push(s) }
setLog(log)
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Haryana package (${MODE || 'off'})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }

async function recentRuns() {
  try {
    const res = await fetchRetry(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ians-auto.yml/runs?per_page=20`, {
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, timeoutMs: 20_000,
    })
    return res.ok ? ((await res.json()).workflow_runs ?? []) : []
  } catch { return [] }
}

/** The moments the picture changes (ffmpeg's scene score). */
export function cutsOf(path) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', path, '-an', '-vf', "scale=320:-2,select='gt(scene,0.28)',showinfo", '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return [...String(r.stderr).matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]))
}

/** The silent stretches of a clip, half a second or longer. */
export function quietOf(path) {
  const r = String(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-vn', '-af', 'silencedetect=n=-40dB:d=0.5', '-f', 'null', '-'], { maxBuffer: 64 * 1024 * 1024 }).stderr ?? '')
  const ends = [...r.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]))
  return [...r.matchAll(/silence_start: (-?[\d.]+)/g)].map((m, i) => [Math.max(0, Number(m[1])), ends[i] ?? Infinity])
}

/** What the quality check would refuse for certain, found here for free (its limits for a package: src/lib/video/qualityPure.ts), or ''. */
export function plainFault(m) {
  const long = (list, most) => (list ?? []).find(([a, b]) => (b ?? m.duration) - a > most)
  const silent = long(m.silent, 3)
  if (!m.hasAudio || silent) return `silence${silent ? ` from ${silent[0].toFixed(1)} s` : ''}`
  const black = long(m.black, 0.8)
  if (black) return `black picture from ${black[0].toFixed(1)} s`
  const frozen = long(m.frozen, 5)
  return frozen ? `standing picture from ${frozen[0].toFixed(1)} s` : ''
}

/** Shots without another outlet's mark, a phone number or a readable number plate (tesseract reads the middle of each). */
export function cleanShots(path, shots, base = 'out/hr-shot') {
  return shots.filter(([a, b], i) => {
    const png = `${base}${i}.png`
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', ((a + b) / 2).toFixed(2), '-i', path, '-frames:v', '1', '-vf', 'scale=1280:-2', png])
      const t = execFileSync('tesseract', [png, '-', '-l', 'eng', '--psm', '11'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().replace(/\s+/g, ' ')
      return !looksThirdParty(t) && !privateText(t)
    } catch { return true }
  })
}

const face = (...args) => { try { return JSON.parse(execFileSync('python3', [join(dirname(fileURLToPath(import.meta.url)), 'ians_face.py'), ...args.map(String)], { stdio: ['ignore', 'pipe', 'inherit'] }).toString()) } catch { return {} } }

/** Shots of what happened first; shots that are only a silent talking face stay out as long as 8 s of others are left. */
export function withoutHeads(path, shots, need = 8) {
  const { heads = [] } = shots.length ? face('heads', path, JSON.stringify(shots)) : {}
  const rest = shots.filter((_, i) => !heads[i])
  return rest.reduce((s, [a, b]) => s + b - a, 0) >= need ? rest : shots
}

/** Shots without a readable number plate come first; the others stay only when less than 8 s would be left. */
export function withoutPlates(path, shots, need = 8) {
  const { plates = [] } = shots.length ? face('plates', path, JSON.stringify(shots)) : {}
  const rest = shots.filter((_, i) => !plates[i])
  return rest.reduce((s, [a, b]) => s + b - a, 0) >= need ? rest : shots
}

/** The speaker framed closely, without the other channels' microphones; undefined = the whole picture. */
export const speakerCrop = (path, b) => face('crop', path, b.start, b.end).crop ?? undefined

const REFUSED = 'ians-state/haryana-refused.json'
export function readRefused() { try { return refusedNow(JSON.parse(readFileSync(REFUSED, 'utf8'))) } catch { return {} } }
export function noteRefusal(name, reasons) {
  mkdirSync('ians-state', { recursive: true })
  writeFileSync(REFUSED, JSON.stringify(addRefusal(readRefused(), name, reasons.join('; '))))
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'refused=1\n')
}

/** Whether faces can be blurred here (opencv and its face finder are there). */
export const canBlur = () => spawnSync('python3', [join(dirname(fileURLToPath(import.meta.url)), 'ians_blur.py'), '--ready'], { stdio: 'ignore' }).status === 0

/** One clip on disk with its length and its timed words; null (with the reason in the log) when it cannot be used. */
async function fetchClip(c, path) {
  let file = null
  for (const u of c.files) if (await fileOk(u).catch(() => false)) { file = u; break }
  if (!file) { log(`skip (no RAW file): ${c.title}`); return null }
  const res = await fetch(file, { signal: AbortSignal.timeout(180_000) })
  if (!res.ok) { log(`skip (clip answered ${res.status}): ${c.title}`); return null }
  writeFileSync(path, Buffer.from(await res.arrayBuffer()))
  const { dur, ocr } = inspect(path)
  if (!(dur >= 12 && dur <= MAX_CLIP_S)) { log(`skip (${dur.toFixed(0)} s): ${c.title}`); return null }
  if (looksThirdParty(ocr)) { log(`skip (another channel's footage, "Source" on screen): ${c.title}`); return null }
  const left = LISTEN_S - listened
  if (left < 15) { log(`skip (this run's ${LISTEN_S} s of listening are used up): ${c.title}`); return null }
  const part = Math.min(dur, left, LISTEN_CLIP_S)
  listened += part
  const caps = `${path}.json`
  spawnSync('node', ['ians/captions.mjs', path, caps, c.title, String(Math.ceil(part))], { stdio: 'inherit' })
  return { path, dur, segments: JSON.parse(readFileSync(caps, 'utf8')) }
}

/** The script as ians_story.py wants it: line, person speaking, line … each line with pictures of its own. */
export function storyFile(plan, voices, shots, clips, place, signoff = '', { blur = false, card = null } = {}) {
  const needs = voices.map((v, i) => Math.max(v.seconds + 0.5 + (i === voices.length - 1 ? 4 : 0), 4.8))
  const pictures = sharePictures(shots, needs)
  const parts = []
  plan.lines.forEach((text, i) => {
    parts.push({ kind: 'vo', voice: voices[i].file, text, pictures: pictures[i], ...(card && card.line === i ? { card: card.items } : {}) })
    const b = plan.bytes[i]
    if (b) parts.push({ kind: 'byte', clip: clips[b.clip ? 1 : 0], start: b.start, end: b.end, headline: b.headline, captions: b.captions, ...(b.crop ? { crop: b.crop } : {}) })
  })
  return { hook: plan.hook, label: place === 'हरियाणा' ? place : `${place}, हरियाणा`, headline: plan.headline, outro: plan.outro, clip: clips[0], parts, signoff_voice: signoff, ...(blur ? { blur: true } : {}) }
}

/**
 * Posts a finished package on YouTube, Instagram, Facebook and X (the same steps as every Reel). reel-post.mjs runs the quality gate
 * on the file first and posts nothing when it fails. Returns { ok }, or { reasons, title?, stop? } for a video the gate refused.
 */
function postReel({ slug, file, title, description, caption, synthetic = true, meta = {} }) {
  const post = spawnSync('node', ['pipeline/reel-post.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, REEL_SLUG: slug, REEL_FILE: '', REEL_LOCAL: file, REEL_TITLE: title, REEL_DESCRIPTION: description, REEL_CAPTION: caption, REEL_PUBLISH_AT: '', REEL_YOUTUBE: 'true', REEL_X: '1', REEL_TEST: '', REEL_SYNTHETIC: synthetic ? 'true' : 'false', REEL_META: JSON.stringify(meta) },
  })
  if (post.status === QUALITY_EXIT) return refusal(JSON.parse(readFileSync('out/quality.json', 'utf8')))
  log(post.status === 0 ? `posted: ${title}` : 'posting failed (see the log above)')
  if (post.status !== 0) process.exitCode = 1
  return { ok: true }
}

/** What a refused package can do next: a better title for the same video when only the title was wrong, another story, or nothing. */
export function refusal(q) {
  const reasons = (q.reasons ?? []).map((x) => x.what)
  // A check that could not run, or publishing stopped in Admin: another story would not change that.
  if (q.error || q.stopped) return { reasons, stop: true }
  const title = betterTitle(q)
  return { reasons, ...(title ? { title, carry: q.carry } : {}) }
}

/** What the quality gate compares the video with: every line of the narrator, every voice, and the agency's own text. */
export function gateMeta(plan, c, second) {
  return {
    kind: 'package',
    repairs: ['title'],
    subject: `${plan.hook} (हरियाणा की एक ही ख़बर)`,
    script: plan.lines.map((narration, i) => ({ headline: plan.bytes[i]?.headline ?? '', narration })),
    source: [c, ...(second ? [second] : [])].map((x) => `${x.title}: ${x.text}`.slice(0, 2400)).join('\n\n'),
  }
}

/**
 * A slot without footage (owner 1 Jan 2027: "visual nhi mil rhe hai to 3D ka bhi use kr sakte ho"): newsroom.yml makes a 3D package
 * from one of the site's own checked Haryana articles, or nothing when there is none. HARYANA_3D=off leaves the slot empty.
 */
async function threeD(lastCheck = false) {
  if (env('HARYANA_3D').toLowerCase() === 'off') return log('the slot stays empty (HARYANA_3D is "off")')
  if (MODE === 'dry') return log('would start a 3D package (dry run)')
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/newsroom.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'master', inputs: { desk: 'haryana', scheduled: 'true', format: 'package', last_check: String(lastCheck) } }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`the 3D package was not started (${res.status})`)
  log('3D package started from a Haryana article (newsroom.yml, desk haryana)')
}

async function main() {
  if (MODE !== 'on' && MODE !== 'dry') return log('off (repository variable IANS_AUTO is not "on" or "dry")')
  if (env('IANS_PACKAGES') === 'off') return log('off (repository variable IANS_PACKAGES is "off")')
  if (env('IANS_HARYANA') === 'off') return log('off (repository variable IANS_HARYANA is "off")')
  if (!env('ELEVENLABS_API_KEY')) return log('no package: the narrator needs ELEVENLABS_API_KEY')
  if (packageSlotTaken(await recentRuns(), 'haryana', Date.now(), process.env.GITHUB_RUN_ID)) return log('this slot\'s run already ran (catch-up not needed)')
  const token = youtubeConfigured() ? await accessToken() : (await site('/api/newsroom/youtube-token')).token ?? null
  if (!token) throw new Error('YouTube is not reachable, needed to know what is already posted')
  const uploads = await latestUploads(token, 50)

  const wire = await signIn()
  const read = (items) => items.map(readClip).filter(Boolean).filter((c) => !looksThirdParty(`${c.title}\n${c.text}`))
  const clips = read(await listHaryana(wire))
  // Politics too (owner 1 Jan 2027: "political news package bhi rakhna hai"): the afternoon package is a political one whenever the state's
  // politics has a fresh story; the morning one is the best story of any kind.
  const politicsFirst = new Date(Date.now() + 330 * 60_000).getUTCHours() >= 12
  const told = uploads.map((u) => `${u?.snippet?.title ?? ''} ${u?.snippet?.description ?? ''}`)
  let stories = haryanaStories(clips.filter((c) => !alreadyPosted(uploads, c.name, c.title)), told, Date.now(), 40, politicsFirst)
  if (stories.length) {
    const { done = [] } = await site('/api/reel-post/haryana-plan', { method: 'POST', body: JSON.stringify({ done: stories.map((c) => storySlug(c.name)) }) })
    stories = stories.filter((c) => !done.includes(storySlug(c.name)))
  }
  const before = readRefused()
  const open = withoutRefused(stories, before)
  for (const c of stories) if (before[c.name]) log(`stopped by the quality check ${before[c.name].n === 1 ? 'once' : `${before[c.name].n} times`}${open.includes(c) ? ', written differently if it is its turn' : ', left alone'}: ${c.title}`)
  stories = open
  log(`Haryana stories left to tell: ${stories.length}`)
  for (const c of stories.slice(0, 6)) log(`  ${c.score} ${c.place}: ${c.title} (${c.reasons.join(', ')})`)
  if (!stories.length) { log('no fresh Haryana story with our own footage'); return threeD() }

  mkdirSync('out', { recursive: true })
  let refused = 0
  const blurs = canBlur()
  for (const [n, c] of stories.slice(0, TRIES).entries()) {
    const crime = isCrime(c)
    if (crime && !blurs) { log(`skip (faces cannot be blurred in this run, and this is a crime story): ${c.title}`); continue }
    const main = await fetchClip(c, `out/hr${n}-story.mp4`)
    if (!main) continue
    // A second voice: ordinary people on the story, or in politics the other side's own answer.
    const vox = peopleOn(c, clips)
    const reply = !vox && c.politics ? otherSide(c, [...clips, ...read(await listShorts(wire))]) : null
    const second = vox ?? reply
    const kind = vox ? 1 : 2
    const extra = second ? await fetchClip(second, `out/hr${n}-second.mp4`) : null
    if (second) log(`${vox ? 'public reaction' : 'other side'}: ${second.title}`)
    const segments = [...main.segments.map((s) => ({ ...s, clip: 0 })), ...(extra?.segments ?? []).slice(0, 25).map((s) => ({ ...s, clip: kind }))]
    const r = await site('/api/reel-post/haryana-plan', { method: 'POST', body: JSON.stringify({ title: c.title, text: c.text, place: c.place, politics: c.politics, voice: c.politics && hasByte(c), note: before[c.name]?.why ?? '', second: extra && kind === 2 ? `${second.title}\n${second.text}`.slice(0, 1500) : '', segments }) })
    if (!r.plan) {
      if (r.retry) throw new Error(r.skip)
      log(`skip (${r.skip}): ${c.title}`)
      continue
    }
    const plan = r.plan
    // The whole stretch stays out of the pictures: its silent seconds show the same face, with the other channels' microphones.
    const talking = plan.bytes.filter((b) => b && !b.clip).map((b) => [b.start, b.end])
    const quiet = [quietOf(main.path), extra ? quietOf(extra.path) : []]
    plan.bytes = plan.bytes.map((b) => {
      const t = b && tightQuote(b, quiet[b.clip ? 1 : 0])
      if (b && !t) log(`left out, too much silence in it: ${b.headline}`)
      else if (t && t.start - b.start > 0.3) log(`${(t.start - b.start).toFixed(1)} s of silence cut before: ${b.headline}`)
      return t || null
    })
    const spoken = plan.bytes.filter(Boolean)
    log(`script: "${plan.hook}" | ${plan.lines.join(' | ')} | "${plan.outro}"`)
    log(`own voices: ${spoken.map((b) => `${b.headline} (${b.role}, ${(b.end - b.start).toFixed(0)} s)`).join('; ') || 'none'}${spoken.some((b) => b.role === 'public') ? '' : '; public reaction: none in our footage'}`)
    const cuts = cutsOf(main.path)
    let shots = withoutPlates(main.path, withoutHeads(main.path, cleanShots(main.path, shotsFrom(cuts, main.dur, talking))))
    const card = c.politics && plan.card ? plan.card : null
    if (c.politics) log(`number card: ${card ? card.items.map((x) => `${x.label} ${x.value}`).join(' | ') : 'no figures for one'}`)
    if (crime) log('crime story: faces are blurred, all but the speaker')
    const seconds = () => shots.reduce((s, [a, b]) => s + b - a, 0)
    // A leader's statement is often one short shot: then the narrator introduces them over it, as in the other packages.
    if (seconds() < 8 && c.politics) shots = cleanShots(main.path, shotsFrom(cuts, main.dur))
    for (const b of spoken) b.crop = speakerCrop(b.clip ? extra.path : main.path, b)
    const have = seconds()
    if (have < 8) { log(`skip (only ${have.toFixed(0)} s of usable pictures): ${c.title}`); continue }
    if (MODE === 'dry') return log('would post (dry run)')

    const voices = []
    for (const [i, text] of plan.lines.entries()) { const file = `out/hr-vo${i}.mp3`; voices.push({ file, seconds: await speak(text, file) }) }
    const signoff = (await signoffVoice()) ?? ''
    // At most about 82 s with the closing: the longest quote goes first when the voices run long.
    const length = () => voices.reduce((s, v) => s + v.seconds + 0.5, 5) + plan.bytes.reduce((s, b) => s + (b ? b.end - b.start : 0), 0)
    while (length() > 82 && plan.bytes.some(Boolean)) {
      const k = plan.bytes.reduce((m, b, i) => (b && (m < 0 || (b.role !== 'public' && plan.bytes[m].role === 'public')) ? i : m), -1)
      log(`left out for length: ${plan.bytes[k].headline}`)
      plan.bytes[k] = null
    }
    const story = storyFile(plan, voices, shots, [main.path, extra?.path ?? ''], c.place, existsSync(signoff) ? signoff : '', { blur: crime, card })
    writeFileSync('out/hr-story.json', JSON.stringify(story))
    execFileSync('python3', ['ians/ians_story.py', 'out/hr-story.json', 'out/reel.mp4'], { stdio: 'inherit' })

    // A fault that can be measured here is not worth a paid check.
    const fault = plainFault(measure('out/reel.mp4'))
    if (fault) { log(`not sent to the quality check, ${fault}: ${c.title}`); continue }

    const refs = [marker(c.name), ...(spoken.some((b) => b.clip) ? [marker(second.name)] : [])]
    const t = haryanaTexts(plan, c.place, refs)
    const post = { slug: storySlug(c.name), file: 'out/reel.mp4', ...t, synthetic: hasAiScene(story), meta: { ...gateMeta(plan, c, extra ? second : null), ...(refused ? { repairs: [] } : {}) } }
    let sent = postReel(post)
    if (sent.title && !refused) {
      log(`only the title was at fault: once more as "${sent.title}"`)
      refused++
      sent = postReel({ ...post, title: `${sent.title} #Shorts`.slice(0, 100), caption: t.caption.replace(plan.hook.trim(), sent.title), description: t.description.replace(plan.hook.trim(), sent.title), meta: { ...post.meta, attempt: 2, repairs: [], carry: sent.carry } })
    }
    if (sent.ok) return
    log(`not published, the quality check refused it: ${sent.reasons.join('; ').slice(0, 400)}`)
    if (!sent.stop) noteRefusal(c.name, sent.reasons)
    // Two checks a slot at most (about ₹8 to ₹12 each, estimated 1 Jan 2027): a new title or one more story, not both.
    if (sent.stop || ++refused >= 2) return log('no package: the slot stays empty')
  }
  log('no story with footage passed the checks')
  // A refused version already cost one check, so the 3D package then gets one and no second try.
  return threeD(refused > 0)
}

if (process.argv[1]?.endsWith('haryana-package.mjs')) main().then(summary).catch((e) => { log(`Haryana package failed: ${e.message}${netCause(e)}`); summary(); process.exit(1) })
