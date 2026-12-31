#!/usr/bin/env node
/**
 * The daily UP bulletin (ians-auto.yml mode "bulletin", 10:15 PM IST with a catch-up at 10:30 PM; owner 31 Dec 2026, YouTube
 * monetization plan, "Taiyaar karo"). YouTube pays only once a channel has long-video watch hours, and the channel had almost
 * none: it posts Shorts. So once a day the day's 5 to 10 biggest UP clips become ONE long 16:9 Hindi video (about 8 to 15
 * minutes) with chapters, for YouTube only (not Instagram, Facebook or X):
 *   - the site's /api/reel-post/ians-plan (kind "bulletin") picks the clips (each a different story, UP first) and writes the
 *     hook, the narrator's intro, one narrator line before every later clip and the closing question, fact-checked against the
 *     clips (no claim of our own, no agency name);
 *   - the Hindi narrator (ElevenLabs, the packages' voice) reads the intro over the opening card and each line over that clip's own
 *     pictures, so every clip comes with our own narration (YouTube does not pay for clips strung together with no narrative);
 *   - ians_bulletin.py renders it; the upload is declared "altered or synthetic" (AI voice), passes the graphic filter, carries
 *     chapters in its description and goes into the playlist "UP चुनाव बुलेटिन".
 * Each clip passes the same checks as a single Reel: IANS's own footage only (no "Source: …", by text and by OCR), at most 140 s.
 * One bulletin a day ("Bulletin: <day>" in the description). IANS_AUTO=on posts, dry only writes the plan into the run summary.
 * IANS_BULLETIN=off stops it. About 600 narrator characters and two short model calls a day.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { accessToken, addToPlaylist, latestUploads, uploadToYouTube, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { looksThirdParty, packageSlotTaken, readClip, score, splitQuote } from './pick.mjs'
import { fileOk, inspect, listShorts, setLog, signIn } from './wire.mjs'
import { fetchRetry, netCause } from '../pipeline/netretry.mjs'
import { signoffVoice, speak } from './anchor.mjs'
import { bulletinDescription, bulletinPosted, bulletinTitle, istDay } from './bulletinText.mjs'

const env = (k) => (process.env[k] ?? '').trim()
const MODE = env('IANS_AUTO')
const lines = []
const log = (s) => { console.log(s); lines.push(s) }
setLog(log)
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### IANS bulletin (${MODE || 'off'})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }
const MAX_AGE_H = 18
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

async function main() {
  if (MODE !== 'on' && MODE !== 'dry') return log('off (repository variable IANS_AUTO is not "on" or "dry")')
  if (env('IANS_BULLETIN') === 'off') return log('off (repository variable IANS_BULLETIN is "off")')
  if (packageSlotTaken(await recentRuns(), 'bulletin', Date.now(), process.env.GITHUB_RUN_ID)) return log('this slot\'s bulletin run already ran (catch-up not needed)')
  const day = istDay()
  let token = null
  if (youtubeConfigured()) token = await accessToken()
  else token = (await site('/api/newsroom/youtube-token')).token ?? null
  if (!token) throw new Error('YouTube is not reachable')
  if (bulletinPosted(await latestUploads(token, 50), day)) return log(`the bulletin of ${day} is already on the channel`)

  const items = await listShorts(await signIn())
  const now = Date.now()
  const clips = items.map(readClip).filter(Boolean)
    .filter((c) => !c.at || now - c.at <= MAX_AGE_H * 3_600_000)
    .filter((c) => !looksThirdParty(`${c.title}\n${c.text}`))
    .sort((a, b) => score(b, now) - score(a, now))
    .slice(0, 30)
  log(`candidate clips: ${clips.length}`)
  if (clips.length < 5) return log('too few fresh clips for a bulletin')

  const r = await site('/api/reel-post/ians-plan', { method: 'POST', body: JSON.stringify({ kind: 'bulletin', clips: clips.map((c, i) => ({ id: String(i), title: c.title, text: c.text.slice(0, 300) })) }) })
  if (!r.plan) return log(`no bulletin: ${r.skip ?? 'no plan'}`)
  const chosen = r.plan.ids.map((id) => clips[Number(id)]).filter(Boolean)
  log(`plan: "${r.plan.hook}" | ${chosen.length} clips | "${r.plan.outro}"`)

  mkdirSync('out', { recursive: true })
  const parts = []
  for (const [i, c] of chosen.entries()) {
    let file = null
    for (const u of c.files) if (await fileOk(u).catch(() => false)) { file = u; break }
    if (!file) { log(`skip (no RAW file): ${c.title}`); continue }
    const path = `out/bul-clip${i}.mp4`
    const res = await fetch(file, { signal: AbortSignal.timeout(180_000) })
    if (!res.ok) { log(`skip (download ${res.status}): ${c.title}`); continue }
    writeFileSync(path, Buffer.from(await res.arrayBuffer()))
    const { dur, ocr } = inspect(path)
    if (!(dur >= 3 && dur <= 140)) { log(`skip (${dur.toFixed(0)} s): ${c.title}`); continue }
    if (looksThirdParty(ocr)) { log(`skip (other channel's footage, "Source" on screen): ${c.title}`); continue }
    const q = splitQuote(c.title)
    const ci = r.plan.ids.indexOf(String(clips.indexOf(c)))
    parts.push({ file: path, headline: q ? `${q.speaker}: “${q.words}”` : c.title, chapter: q ? `${q.speaker}: ${q.words}` : c.title, say: ci > 0 ? (r.plan.links?.[ci - 1] ?? '') : '' })
  }
  if (parts.length < 4) return log(`only ${parts.length} clips passed the checks: no bulletin`)
  if (MODE === 'dry') return log(`would post (dry run): ${parts.length} clips`)

  // The narrator's lines. Without them the bulletin would be clips strung together, which YouTube does not pay for: no intro
  // and fewer than half the links voiced means no bulletin today.
  let introVoice = ''
  if (env('ELEVENLABS_API_KEY')) {
    const voiced = async (text, file) => {
      if (!text) return ''
      try { await speak(text, file); return existsSync(file) ? file : '' } catch (e) { log(`narrator line left out (${String(e.message).slice(0, 80)})`); return '' }
    }
    introVoice = await voiced(r.plan.intro, 'out/bul-intro.mp3')
    for (const [i, p] of parts.entries()) {
      p.voice = i > 0 ? await voiced(p.say, `out/bul-link${i}.mp3`) : ''
      p.voice_text = p.voice ? p.say : ''
    }
  }
  const voicedLinks = parts.filter((p) => p.voice).length
  log(`narration: intro ${introVoice ? 'yes' : 'no'}, links ${voicedLinks} of ${parts.length - 1}`)
  if (!introVoice || voicedLinks < Math.ceil((parts.length - 1) / 2)) return log('too little narration passed: no bulletin today')
  const signoff = await signoffVoice()

  writeFileSync('out/bul-plan.json', JSON.stringify({ hook: r.plan.hook, outro: r.plan.outro, day, clips: parts, intro_voice: introVoice, intro_text: r.plan.intro, signoff_voice: signoff ?? '' }))
  execFileSync('python3', ['ians/ians_bulletin.py', 'out/bul-plan.json', 'out/bulletin.mp4'], { stdio: 'inherit' })
  const made = JSON.parse(readFileSync('out/bulletin.json', 'utf8'))
  log(`rendered: ${made.seconds} s, ${made.clips} clips`)

  const title = bulletinTitle(day, r.plan.hook)
  const description = bulletinDescription({ day, intro: r.plan.intro, chapters: made.chapters, outro: r.plan.outro })
  let up
  try {
    up = await uploadToYouTube('out/bulletin.mp4', { title, description, tags: ['NewsEdition', 'UP News', 'Uttar Pradesh', 'UP Election', 'Hindi News', 'यूपी समाचार'], lang: 'hi', privacy: 'public', synthetic: true, token, source: 'bulletin' })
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

main().then(summary).catch((e) => { log(`IANS bulletin failed: ${e.message}${netCause(e)}`); summary(); process.exit(1) })
