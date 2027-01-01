#!/usr/bin/env node
/**
 * The long morning UP bulletin for YouTube (weekly improvement round, 1 Jan 2027): 12 to 18 Uttar Pradesh stories, useful ones
 * first, about 8 to 11 minutes, public before people wake. Why, and how the stories are chosen and checked: src/lib/reel/morningPlan.ts.
 * It is the evening bulletin's studio (ians_bulletin.py, the same voice, map and quality gate) with its own plan, title and thumbnail.
 *
 * OFF unless the repository variable UP_MORNING is "on": the owner watches a sample first, and the narrator costs characters
 * (about 5,000 to 6,000 a day). IANS_AUTO=dry, or UP_MORNING=dry, writes the plan into the run summary: no voice, no video, no upload.
 * UP_MORNING=sample makes the whole video and uploads it PRIVATE, for the owner to watch.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { accessToken, addToPlaylist, latestUploads, uploadToYouTube, youtubeConfigured } from '../pipeline/youtube.mjs'
import { setYouTubeThumbnail } from '../pipeline/thumbnail.mjs'
import { site } from '../pipeline/site.mjs'
import { netCause } from '../pipeline/netretry.mjs'
import { packageSlotTaken } from './pick.mjs'
import { candidates, fetchClip, log, placeOf, qualityCheck, quoteOf, recentRuns, summary, voiceAndRender } from './bulletin.mjs'
import { hindiDate, istDay } from './bulletinText.mjs'
import { morningDescription, morningPosted, morningTitle, thumbLines } from './morningText.mjs'

const env = (k) => (process.env[k] ?? '').trim()
const MIN_STORIES = 12
/** The quality gate takes a bulletin of 480 to 900 seconds; shorter is not even sent. */
const MIN_SECONDS = 480
const TRIES = 2
export const PLAYLIST = { title: 'UP News Today | NewsEdition', description: 'हर सुबह उत्तर प्रदेश की बड़ी खबरें एक वीडियो में। NewsEdition' }

/** What this run does: 'off' | 'dry' | 'sample' (private) | 'on' (public). */
export function morningMode(e = process.env) {
  const m = String(e.UP_MORNING ?? '').trim().toLowerCase()
  if (!['on', 'dry', 'sample'].includes(m)) return 'off'
  const auto = String(e.IANS_AUTO ?? '').trim()
  if (auto === 'dry') return 'dry'
  return auto === 'on' ? m : 'off'
}

/** Why a finished video is not good enough to send to the gate, or ''. */
export function morningReady(info, stories) {
  if (!info || stories.length < MIN_STORIES) return `only ${stories.length} stories (at least ${MIN_STORIES})`
  if (info.seconds < MIN_SECONDS) return `only ${Math.round(info.seconds)} s long (at least ${MIN_SECONDS})`
  return ''
}

/**
 * About how long the plan will run, before the narrator is paid: a Hindi newsreader says about 2.4 words a second, each story has a
 * 3-second opener, a clip with a named speaker adds about 15 seconds of their own words, titles and close about 20 (measured on a
 * silent render of 12 stories, 1 Jan 2027).
 */
export function expectedSeconds(stories) {
  const words = stories.reduce((a, s) => a + String(s.script ?? '').split(/\s+/).filter(Boolean).length, 0)
  const bytes = stories.filter((s) => s.kind !== 'brief' && s.speaker).length
  return Math.round(words / 2.4 + stories.length * 3 + bytes * 15 + 20)
}

function thumbnail(day, stories, files) {
  try {
    writeFileSync('out/morning-thumb.json', JSON.stringify({ date: hindiDate(day), count: stories.length, lines: thumbLines(stories) }))
    const lead = stories.map((s) => files[s.id]).find((f) => f && existsSync(f))
    execFileSync('python3', ['ians/morning_thumb.py', 'out/morning-thumb.json', 'out/morning-thumb.jpg', ...(lead ? [lead] : [])], { stdio: 'inherit' })
    return 'out/morning-thumb.jpg'
  } catch (e) { log(`thumbnail not made (${String(e.message).slice(0, 100)})`); return null }
}

async function main() {
  const mode = morningMode()
  if (mode === 'off') return log('off (repository variable UP_MORNING is not "on", "sample" or "dry", or IANS_AUTO is off)')
  if (packageSlotTaken(await recentRuns(), 'morning', Date.now(), process.env.GITHUB_RUN_ID)) return log('this morning\'s run already ran (catch-up not needed)')
  const day = istDay()
  const token = youtubeConfigured() ? await accessToken() : ((await site('/api/newsroom/youtube-token')).token ?? null)
  if (!token) throw new Error('YouTube is not reachable')
  if (mode === 'on' && morningPosted(await latestUploads(token, 50), day)) return log(`the morning bulletin of ${day} is already on the channel`)

  // A morning with few clips can still be made from the site's own reports.
  const clips = await candidates().catch((e) => { log(`clips not read (${String(e.message).slice(0, 80)})`); return [] })
  log(`candidate clips: ${clips.length}`)
  let note = ''
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const r = await site('/api/reel-post/ians-plan', { method: 'POST', body: JSON.stringify({ kind: 'morning', note, clips: clips.map((c, i) => ({ id: String(i), title: c.title, text: c.text.slice(0, 600) })) }) })
    if (!r.plan) return log(`no morning bulletin: ${r.skip ?? 'no plan'}`)
    const plan = r.plan
    log(`plan ${attempt}: ${plan.stories.length} stories, ${plan.stories.map((s) => s.script).join('').length} characters: ${plan.stories.map((s) => s.headline).join(' || ')}`)
    if (mode === 'dry') return log('dry run: nothing voiced, rendered or uploaded')

    mkdirSync('out', { recursive: true })
    const files = {}
    for (const s of plan.stories) {
      if (s.kind === 'brief') continue
      const c = clips[Number(s.id)]
      s.place = s.place || placeOf(c.text)
      s.quote = s.quote || quoteOf(c.title)
      const got = await fetchClip(c, Number(s.id))
      if (got) files[s.id] = got.path
    }
    // Counted before the narrator is paid: clips that could not be used may leave too few stories.
    plan.stories = plan.stories.filter((s) => s.kind === 'brief' || files[s.id])
    if (plan.stories.length < MIN_STORIES) return log(`not made: only ${plan.stories.length} stories with their clip or report`)
    const expected = expectedSeconds(plan.stories)
    if (expected < MIN_SECONDS * 0.95) return log(`not made: it would run about ${expected} s, and a bulletin needs ${MIN_SECONDS}`)
    const made = await voiceAndRender(plan, files, day, MIN_STORIES)
    if (!made) return
    const why = morningReady(made.info, made.stories)
    if (why) return log(`not uploaded: ${why}`)

    const n = made.stories.length
    const title = morningTitle(day, made.stories[0].headline, n)
    const description = morningDescription({ day, n, chapters: made.info.chapters, outro: plan.outro })
    const q = await qualityCheck(made.file, { id: `morning-${day}`, kind: 'bulletin', title, description, script: made.stories.map((s) => ({ headline: s.headline, narration: s.script })), source: 'bulletin', attempt })
    if (!q.pass) {
      note = q.reasons.map((x) => x.what).join('; ').slice(0, 500)
      log(`version ${attempt} did not pass the quality check: ${note}`)
      if (q.error || q.stopped || q.missing) return
      continue
    }
    const thumb = thumbnail(day, made.stories, files)
    let up
    try {
      up = await uploadToYouTube(made.file, { title, description, tags: ['UP News', 'UP News Today', 'Uttar Pradesh', 'यूपी समाचार', 'उत्तर प्रदेश समाचार', 'CM Yogi', 'Hindi News', 'NewsEdition'], lang: 'hi', privacy: mode === 'on' ? 'public' : 'private', synthetic: true, token, source: 'bulletin' })
    } catch (e) {
      if (!e.graphicSkip) throw e
      return log(`kept off YouTube by the graphic filter: ${e.message}`)
    }
    log(`posted: https://youtu.be/${up.id} (${up.privacy}) ${title}`)
    if (thumb) await setYouTubeThumbnail(up.id, thumb, token).then(() => log('thumbnail set')).catch((e) => log(`thumbnail not set (${String(e.message).slice(0, 120)})`))
    if (mode === 'on') await addToPlaylist(token, PLAYLIST, up.id).then(() => log('playlist: added')).catch((e) => log(`playlist: not added (${String(e.message).slice(0, 120)})`))
    return
  }
  log(`not uploaded: no version passed the quality check in ${TRIES} tries`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(summary).catch((e) => { log(`morning bulletin failed: ${e.message}${netCause(e)}`); summary(); process.exit(1) })
}
