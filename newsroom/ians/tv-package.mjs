#!/usr/bin/env node
/**
 * One news package in the TV format with a studio anchor (owner 2 Jan 2027; see tv.mjs, tv-anchor.mjs and ians_tv.py), tried first in
 * each of the five package slots of ians-auto.yml:
 *
 *   node ians/tv-package.mjs pair | roundup | haryana
 *
 * Exit 0: this slot is done. Exit 4: no TV package (switched off, no story with enough pictures, no script, or the quality check
 * refused it): the workflow then makes the slot's older format, exactly as before. Nothing here can take a slot away.
 *
 * One story from up to three of the agency's clips: our licensed footage only, no "Source" text, no split-screen graphics, no shot
 * twice. The site writes and checks the script (/api/reel-post/tv-plan). From one plan two files are drawn: upright (at most 88 s, for the
 * YouTube Short, Instagram and Facebook) and wide (for X; IANS_TV_YOUTUBE=wide sends it to YouTube in place of the Short, never both:
 * one story once a channel, owner 23 Dec 2026). reel-post.mjs checks each file before it goes anywhere.
 *
 * Crime stories: faces are blurred in every picture, all but the speaker (ians_blur.py); without the face finder no crime story.
 *
 * Repository variables: IANS_TV=off (older format only) · check (made and checked, nothing posted, the older format goes out);
 * IANS_TV_ANCHOR=all (a new clip in each package, default) · two · fixed · off; IANS_TV_ANCHOR_RESERVE (dollars kept on HeyGen, 2);
 * IANS_TV_VOICE_DAILY (ElevenLabs credits a day at full price).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { accessToken, latestUploads, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { measure, qualityGate, QUALITY_EXIT } from '../pipeline/quality.mjs'
import { fetchRetry, netCause } from '../pipeline/netretry.mjs'
import { looksThirdParty, marker, packageSlotTaken, readClip } from './pick.mjs'
import { fileOk, inspect, listHaryana, listSearch, listShorts, setLog, signIn } from './wire.mjs'
import { canBlur, cleanShots, cutsOf, noteRefusal, plainFault, quietOf, readRefused, refusal, speakerCrop, withoutHeads, withoutPlates } from './haryana-package.mjs'
import { haryanaStories, isCrime, shotsFrom, storySlug, tightQuote, withoutRefused } from './haryana.mjs'
import { anchorMode, charsFor, fitChapters, GREETING, groupOf, hindiDate, introOnly, MIN_CHARS, PAD_S, pictureNeeds, searchWords, tvMode, tvScenes, tvStories, tvTexts } from './tv.mjs'
import { anchorClip, GREETING_CLIP, readState, ready, say, voiceBudget, voiceModel } from './tv-anchor.mjs'

export const NO_TV = 4
const env = (k) => (process.env[k] ?? '').trim()
const KIND = ['roundup', 'haryana'].includes(process.argv[2]) ? process.argv[2] : 'pair'
const AUTO = env('IANS_AUTO')
const TV = tvMode()
const MAX_CLIP_S = 260
/** Seconds of sound turned into text for one package, all clips together: about ₹3 at most. */
const LISTEN_S = 390
const LISTEN_CLIP_S = 150
/** Package slots of a day by the hour they start (IST), to know how many still need the narrator. */
const SLOTS = [7, 11, 14, 17, 21]
const ist = () => new Date(Date.now() + 330 * 60_000)
const hour = ist().getUTCHours()
const day = ist().toISOString().slice(0, 10)

const lines = []
const log = (s) => { console.log(s); lines.push(s) }
setLog(log)
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### TV package: ${KIND} (${TV})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }
const none = (why) => { log(`no TV package: ${why}; the older format takes the slot`); return NO_TV }

async function recentRuns() {
  try {
    const res = await fetchRetry(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ians-auto.yml/runs?per_page=20`, { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, timeoutMs: 20_000 })
    return res.ok ? ((await res.json()).workflow_runs ?? []) : []
  } catch { return [] }
}

const frames = (mode, ...args) => { try { return JSON.parse(execFileSync('python3', ['ians/ians_shots.py', mode, ...args.map(String)], { stdio: ['ignore', 'pipe', 'inherit'] }).toString()) } catch { return {} } }

let listened = 0
/** One clip on disk, with its size, length, words and silences; null (the reason in the log) when it cannot be used. */
async function fetchClip(c, path) {
  let file = null
  for (const u of c.files) if (await fileOk(u).catch(() => false)) { file = u; break }
  if (!file) { log(`skip (no RAW file): ${c.title}`); return null }
  const res = await fetch(file, { signal: AbortSignal.timeout(180_000) })
  if (!res.ok) { log(`skip (clip answered ${res.status}): ${c.title}`); return null }
  writeFileSync(path, Buffer.from(await res.arrayBuffer()))
  const { dur, ocr } = inspect(path)
  if (!(dur >= 8 && dur <= MAX_CLIP_S)) { log(`skip (${dur.toFixed(0)} s): ${c.title}`); return null }
  if (looksThirdParty(ocr)) { log(`skip (another channel's footage, "Source" on screen): ${c.title}`); return null }
  const { width, height } = measure(path)
  let segments = []
  const part = Math.min(dur, LISTEN_S - listened, LISTEN_CLIP_S)
  if (part >= 10) {
    listened += part
    spawnSync('node', ['ians/captions.mjs', path, `${path}.json`, c.title, String(Math.ceil(part))], { stdio: 'inherit' })
    segments = JSON.parse(readFileSync(`${path}.json.all`, 'utf8')) ?? [] // every word heard, also where there are too few for captions
  }
  return { clip: c, path, pictures: path, dur, w: width, h: height, segments, cuts: cutsOf(path) }
}

/** The clip's shots that may be shown: its own footage, no other outlet's mark, no phone number or plate, no silent talking heads. */
function shotsOf(m, n, taken = []) {
  const all = shotsFrom(m.cuts, m.dur, taken, 0.1, 1.6)
  const { framed = [] } = all.length ? frames('frames', m.path, JSON.stringify(all)) : {}
  const own = cleanShots(m.path, all.filter((_, i) => !framed[i]), `out/tv-shot${n}-`)
  return withoutPlates(m.path, withoutHeads(m.path, own)).map(([start, end]) => ({ clip: m.pictures, of: n, start, end }))
}
/** All clips' shots together, without the pictures that two of them share. */
function poolOf(media, taken = () => []) {
  const all = media.flatMap((m, i) => shotsOf(m, i, taken(i)))
  const { same = [] } = all.length ? frames('same', JSON.stringify(all.map((s) => [media[s.of].path, s.start, s.end]))) : {}
  return all.filter((_, i) => !same[i])
}
const seconds = (shots) => shots.reduce((s, x) => s + x.end - x.start, 0)

/** The day's stories for this slot: [{ clips, place, politics, crime }], best first. */
async function stories(token, blur) {
  const uploads = await latestUploads(token, 50)
  const wire = await signIn()
  const read = (items) => items.map(readClip).filter(Boolean).filter((c) => !looksThirdParty(`${c.title}\n${c.text}`))
  const texts = (list) => list.map((u) => `${u?.snippet?.title ?? ''} ${u?.snippet?.description ?? ''}`)
  const more = async (title) => read(await listSearch(wire, searchWords(title)).catch(() => []))
  if (KIND === 'haryana') {
    const clips = read(await listHaryana(wire))
    const posted = (c) => uploads.some((u) => String(u?.snippet?.description ?? '').includes(marker(c.name)))
    let list = haryanaStories(clips.filter((c) => !posted(c)), texts(uploads), Date.now(), 40, hour >= 12)
    if (list.length) {
      const { done = [] } = await site('/api/reel-post/haryana-plan', { method: 'POST', body: JSON.stringify({ done: list.map((c) => storySlug(c.name)) }) })
      list = withoutRefused(list.filter((c) => !done.includes(storySlug(c.name))), readRefused())
    }
    return { list: list.map((c) => ({ clips: groupOf(c, clips), place: c.place, politics: c.politics, crime: isCrime(c) })).filter((s) => blur || !s.crime), more }
  }
  const maxAge = (KIND === 'pair' ? 8 : 16) * 3_600_000
  const clips = read([...(await listShorts(wire)), ...(await listShorts(wire, 2).catch(() => []))]).filter((c) => c.at && Date.now() - c.at <= maxAge)
  const packages = uploads.filter((u) => /(^|\n)Pkg: /.test(String(u?.snippet?.description ?? '')))
  return { list: tvStories(clips, { kind: KIND, told: texts(packages), blur }), more }
}

async function main() {
  if (TV === 'off') return none('switched off (repository variable IANS_TV is "off")')
  if (AUTO !== 'on' && AUTO !== 'dry') return NO_TV
  if (env('IANS_PACKAGES') === 'off' || (KIND === 'haryana' && env('IANS_HARYANA') === 'off')) return NO_TV // the older script says why
  if (!env('ELEVENLABS_API_KEY') || !ready()) return none('the narrator\'s key or the anchor\'s picture is missing')
  if (packageSlotTaken(await recentRuns(), KIND, Date.now(), process.env.GITHUB_RUN_ID)) return NO_TV
  const token = youtubeConfigured() ? await accessToken() : (await site('/api/newsroom/youtube-token')).token ?? null
  if (!token) return none('YouTube is not reachable')
  const blur = canBlur()
  const { list, more } = await stories(token, blur)
  log(`stories: ${list.length}`)
  for (const s of list.slice(0, 5)) log(`  ${s.clips.length} clip(s): ${s.clips[0].title}`)
  mkdirSync('out', { recursive: true })
  // Two stories are looked at, so a first one with too few pictures does not end the format for this slot.
  for (const [n, s] of list.slice(0, 2).entries()) {
    const code = await make(s, n, more)
    if (code !== null) return code
  }
  return none('no story with enough pictures and a checked script')
}

/** One story made and sent: an exit code, or null when the next story may be tried. */
async function make(story, n, more) {
  const main = story.clips[0]
  let clips = story.clips
  if (clips.length < 3) {
    const known = new Set(clips.map((c) => c.name))
    const found = (await more(main.title)).filter((c) => !known.has(c.name) && c.at && Date.now() - c.at < 72 * 3_600_000)
    clips = groupOf(main, [...clips.slice(1), ...found])
  }
  const media = []
  for (const c of clips) { const m = await fetchClip(c, `out/tv${n}-clip${media.length}.mp4`).catch((e) => { log(`skip (${e.message}): ${c.title}`); return null }); if (m) media.push(m); else if (c === main) return null }
  // How long the package can be, before anything is written: pictures less what the speakers will take.
  let pool = poolOf(media)
  const spoken = media.some((m) => m.segments.length) ? 18 : 0
  const mode = anchorMode()
  const maxChars = charsFor(seconds(pool), { voices: spoken, anchor: mode === 'all' || mode === 'two' })
  log(`pictures: ${seconds(pool).toFixed(0)} s in ${pool.length} shots from ${media.length} clip(s), enough for ${maxChars} characters`)
  if (maxChars < MIN_CHARS) { log(`too few pictures for this format: ${main.title}`); return null }

  const before = KIND === 'haryana' ? readRefused()[main.name]?.why ?? '' : ''
  const segments = media.flatMap((m, i) => m.segments.map((x) => ({ ...x, clip: i }))).slice(0, 140)
  const r = await site('/api/reel-post/tv-plan', { method: 'POST', body: JSON.stringify({ clips: media.map((m) => ({ title: m.clip.title, text: m.clip.text })), segments, maxChars, place: story.place, politics: story.politics, note: before }) })
  if (!r.plan) { log(`no script (${r.skip ?? 'no answer'}): ${main.title}`); return null }
  const plan = r.plan
  const quiet = media.map((m) => quietOf(m.path))
  plan.chapters = plan.chapters.filter((c) => {
    if (!c.byte) return true
    c.byte = tightQuote(c.byte, quiet[c.byte.clip])
    // A chapter that only introduces somebody goes with the voice that cannot be used.
    return !!c.byte || !introOnly(c.say)
  })
  if (plan.chapters.length < 3) { log(`too little left of the script: ${main.title}`); return null }
  const shown = new Set([0, ...(plan.clips ?? []), ...plan.chapters.flatMap((c) => (c.byte ? [c.byte.clip] : []))])
  for (const [i, m] of media.entries()) if (!shown.has(i)) log(`not this story, its pictures are left out: ${m.clip.title}`)
  log(`script: "${plan.title}" | ${plan.chapters.map((c) => c.say).join(' | ')} | "${plan.outro}"`)
  log(`own voices: ${plan.chapters.filter((c) => c.byte).map((c) => `${c.byte.speaker} (${(c.byte.end - c.byte.start).toFixed(0)} s)`).join('; ') || 'none'}`)
  if (AUTO === 'dry') { log('would make it (dry run)'); return 0 }
  // The stretches where somebody speaks on screen are theirs alone.
  pool = poolOf(media, (i) => (!shown.has(i) ? [[0, media[i].dur]] :  plan.chapters.filter((c) => c.byte?.clip === i).map((c) => [c.byte.start, c.byte.end])))

  const state = readState()
  const chars = plan.chapters.reduce((a, c) => a + c.say.length, plan.outro.length + 24)
  const model = voiceModel({ chars, used: state.voice, left: SLOTS.filter((h) => h > hour).length, budget: voiceBudget(Date.now(), env('IANS_TV_VOICE_DAILY')) })
  // The opening first: whether there is a new clip of the anchor decides how many pictures are needed.
  const openFile = 'out/tv-open.mp3'
  const canTry = mode === 'all' || (mode === 'two' && (KIND === 'roundup' || (KIND === 'pair' && hour >= 15)))
  let opening = { kind: mode === 'off' ? 'off' : 'fixed' }
  const voices = []
  if (canTry && TV !== 'check') {
    const secs = await say(`${GREETING} ${plan.chapters[0].say}`, openFile, 'eleven_v4', state)
    const video = await anchorClip({ voice: openFile, seconds: secs, out: 'out/tv-anchor.mp4', mode, kind: KIND, hour, state, log })
    if (video) { opening = { kind: 'new', video }; voices.push({ file: openFile, seconds: measure(video).duration }) }
  }
  if (!voices.length) voices.push({ file: 'out/tv-vo0.mp3', seconds: await say(plan.chapters[0].say, 'out/tv-vo0.mp3', model, state) })
  for (const [i, c] of plan.chapters.entries()) if (i) voices.push({ file: `out/tv-vo${i}.mp3`, seconds: await say(c.say, `out/tv-vo${i}.mp3`, model, state) })
  const outText = `${plan.outro} कमेंट में ज़रूर बताइए।`
  const outro = { text: outText, question: plan.outro, file: 'out/tv-outro.mp3', seconds: await say(outText, 'out/tv-outro.mp3', model, state) }
  log(`narrator: ${model}, ${Math.round(state.voice)} credits for the TV packages today; opening: ${opening.kind === 'new' ? 'new anchor clip' : opening.kind === 'fixed' ? 'ready anchor clip' : 'no anchor'}`)

  const keep = fitChapters(plan.chapters, voices.map((v) => v.seconds), { footage: seconds(pool), outro: outro.seconds + PAD_S, opening: opening.kind })
  if (!keep) return none(`only ${seconds(pool).toFixed(0)} s of pictures for ${pictureNeeds(plan.chapters, voices.map((v) => v.seconds), opening.kind).reduce((a, b) => a + b, 0).toFixed(0)} s of narration`)
  if (keep.length < plan.chapters.length) log(`left out for want of pictures or for length: ${plan.chapters.filter((_, i) => !keep.includes(i)).map((c) => c.line).join(' | ')}`)
  const cut = { ...plan, chapters: keep.map((i) => plan.chapters[i]) }

  if (story.crime) {
    for (const m of media) { m.pictures = `${m.path}.soft.mp4`; execFileSync('python3', ['ians/ians_blur.py', m.path, m.pictures], { stdio: 'inherit' }) }
    pool = pool.map((s) => ({ ...s, clip: media[s.of].pictures }))
    log('crime story: faces are blurred, all but the speaker')
  }
  const views = cut.chapters.map((c, i) => {
    if (!c.byte) return null
    const m = media[c.byte.clip]
    const { panel = null, framed = false } = frames('panel', m.path, c.byte.start, c.byte.end)
    // A window only when it is clearly one: thin bars at the edges of real footage are none.
    const box = panel && (framed || panel[2] < 0.8) ? panel : null
    const view = { file: m.path, w: m.w, h: m.h, panel: box, crop: box ? null : speakerCrop(m.path, c.byte) ?? null }
    if (story.crime) {
      const own = `out/tv-byte${i}.mp4`
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', c.byte.start.toFixed(2), '-t', (c.byte.end - c.byte.start + 0.1).toFixed(2), '-i', m.path, '-c:v', 'libx264', '-crf', '15', '-preset', 'fast', '-c:a', 'aac', '-b:a', '192k', `${own}.sharp.mp4`])
      execFileSync('python3', ['ians/ians_blur.py', `${own}.sharp.mp4`, own, '--speaker'], { stdio: 'inherit' })
      c.byte = { ...c.byte, end: c.byte.end - c.byte.start, start: 0 }
      view.file = own
    }
    return view
  })
  const tv = tvScenes({ plan: cut, voices: keep.map((i) => voices[i]), outro, opening, greeting: GREETING_CLIP, pool, views, date: hindiDate() })
  if (!tv) return none('the scenes could not be filled without showing a picture twice, or the upright version stays too long')
  writeFileSync('out/tv-plan.json', JSON.stringify(tv, null, 1))
  for (const [file, flags] of [['out/tv-wide.mp4', []], ['out/tv-tall.mp4', ['--tall']]]) {
    execFileSync('python3', ['ians/ians_tv.py', 'out/tv-plan.json', file, ...flags], { stdio: 'inherit' })
    const fault = plainFault(measure(file))
    if (fault) return none(`a fault found here, ${fault} (${file})`)
  }
  return send(story, media.filter((_, i) => shown.has(i)), cut, opening)
}

async function send(story, media, plan, opening) {
  const main = media[0].clip
  const slug = KIND === 'haryana' ? storySlug(main.name) : `ians-pkg-${day}-${KIND}-${hour}`
  // Every clip whose voice or pictures carry the package keeps its mark, so its statement is not posted again on its own.
  const refs = media.map((m) => marker(m.clip.name))
  const t = tvTexts(plan, { kind: KIND, refs, pkgLine: `Pkg: ${day}-${KIND}-${hour}` })
  const meta = {
    kind: 'package',
    repairs: ['title'],
    subject: `${plan.title} (एक ही ख़बर, टीवी पैकेज: एंकर, रिपोर्ट और बयान)`,
    script: plan.chapters.map((c) => ({ headline: c.line, narration: c.say })),
    source: media.map((m) => `${m.clip.title}: ${m.clip.text}`.slice(0, 2000)).join('\n\n'),
  }
  if (TV === 'check') {
    for (const [file, kind] of [['out/tv-tall.mp4', 'package'], ['out/tv-wide.mp4', 'package-wide']]) {
      const q = await qualityGate(file, { ...meta, kind, repairs: [], id: `${slug}-check`, title: t.title, description: t.description, caption: t.caption, attempt: 1 })
      log(`check only, ${kind}: ${q.pass ? 'PASSED' : `not passed: ${q.reasons.map((x) => x.what).join(' | ').slice(0, 500)}`}`)
    }
    return none('IANS_TV is "check": nothing is posted from here')
  }
  const post = (x) => {
    const p = spawnSync('node', ['pipeline/reel-post.mjs'], {
      stdio: 'inherit',
      // The anchor is a made person: YouTube's "altered or synthetic" answer is yes whenever she is in it (owner's label rule of 1 Jan 2027: off only for real footage with a narrator).
      env: { ...process.env, REEL_SLUG: slug, REEL_FILE: '', REEL_LOCAL: 'out/tv-tall.mp4', REEL_WIDE: 'out/tv-wide.mp4', REEL_WIDE_YOUTUBE: env('IANS_TV_YOUTUBE') === 'wide' ? '1' : '', REEL_TITLE: x.title, REEL_DESCRIPTION: x.description, REEL_CAPTION: x.caption, REEL_PUBLISH_AT: '', REEL_YOUTUBE: 'true', REEL_X: '1', REEL_TEST: '', REEL_SYNTHETIC: opening.kind === 'off' ? 'false' : 'true', REEL_META: JSON.stringify(x.meta) },
    })
    return p.status === QUALITY_EXIT ? refusal(JSON.parse(readFileSync('out/quality.json', 'utf8'))) : { code: p.status === 0 ? 0 : 1 }
  }
  let sent = post({ ...t, meta })
  if (sent.title) {
    log(`only the title was at fault: once more as "${sent.title}"`)
    sent = post({ title: `${sent.title} #Shorts`.slice(0, 100), description: t.description.replace(t.headline, sent.title), caption: t.caption.replace(t.headline, sent.title), meta: { ...meta, attempt: 2, repairs: [], carry: sent.carry } })
  }
  // A failed post is not tried again in the older format: part of it may be out already.
  if (sent.code !== undefined) { log(sent.code === 0 ? `posted: ${t.title}` : 'posting failed (see the log above)'); return sent.code }
  log(`not published, the quality check refused it: ${sent.reasons.join('; ').slice(0, 400)}`)
  if (sent.stop) return 0
  if (KIND === 'haryana') noteRefusal(main.name, sent.reasons)
  return NO_TV
}

// A fault of this format never costs the slot: whatever breaks before something is posted, the older one is made.
main().catch((e) => { log(`TV package failed: ${e.message}${netCause(e)}`); return NO_TV }).then((code) => { summary(); process.exit(code) })
