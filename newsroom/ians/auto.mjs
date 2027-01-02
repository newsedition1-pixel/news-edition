#!/usr/bin/env node
/**
 * Automatic IANS clips (ians-auto.yml; owner 30 Dec 2026: "unhone haan kr diya hai .. tum kro automatic", IANS having allowed
 * NewsEdition to take and post its videos). Each run signs in to the IANS video wire with the repository secrets IANS_USERNAME
 * and IANS_PASSWORD, reads the newest Hindi short videos, and starts reel-post.yml (with "ians") for the best one that:
 *   - has a Hindi title and its RAW file on the IANS video store,
 *   - is at most IANS_MAX_AGE_MIN minutes old (default 480 since 2 Jan 2027, owner: "Haan, 8 ghante karo"; was 240; a clip over four hours
 *     old goes only when no newer one waits; a clip of the night may go until 11 AM, freshEnough) and at most 140 s long (so it also goes to X),
 *   - shows no sign of being another channel's footage ("Source: …", "…/YT", in its text or burned into its frames, read by OCR),
 *   - is not on the YouTube channel yet (each Short carries "Ref: <code from the file name>" in its description).
 * UP stories first, then the newest. At most IANS_DAILY_CAP a day (default 12 since the growth plan the owner approved on 30 Dec 2026,
 * "haan krdo"; was 6), one per run, every hour from 7 AM to 11 PM IST.
 * The Short is titled "<speaker>: “<words>”" when the headline is a statement (the form that did best on the channel), with a
 * question for the comments in the description and caption (pick.mjs).
 * One statement with its speaker (2 Jan 2027, after two clips failed the quality check again and again while others waited): a clip
 * with speech is listened to first (captions.mjs, /api/reel-post/ians-take), cut to one complete statement of at most 45 seconds and
 * titled with who says it; a clip with none is left out for the day and the next one is taken in the same run. A clip whose Reel
 * run failed is not started again. IANS_REEL_TAKE=off: whole clips with the agency's headline, as before.
 * IANS_AUTO=on posts; IANS_AUTO=dry only writes what it would post into the run summary. Secrets are never printed.
 * Category playlists (owner 31 Dec 2026: "Playlist plan banao"): each Short's description carries the tags of its category
 * (मनोरंजन / खेल / राजनीति, category.mjs), and reel-post.mjs adds it to that playlist right after upload. IANS_PLAYLISTS=off stops it.
 *
 * Breaking fast lane (owner 30 Dec 2026: "Haan, plan banao", then "Live karo"): ians-auto.yml also runs every 15 minutes with
 * IANS_LANE=breaking. Such a run posts only a clip whose breakingScore (pick.mjs: deaths, accidents, attacks, disasters, arrests,
 * court rulings, a BREAKING mark, top leaders, UP, freshness; no AI call) is at least IANS_BREAKING_MIN_SCORE (default 50) and
 * which is at most IANS_BREAKING_MAX_AGE_MIN old (default 90), at most one every IANS_BREAKING_GAP_MIN (default 30). Breaking
 * clips also go first in the hourly run, and only they may use the IANS_BREAKING_EXTRA places (default 4) on top of
 * IANS_DAILY_CAP. Their slug is ians-brk-…, so the site lets them past the Facebook gap between IANS Reels (Facebook's daily caps
 * stay). IANS_BREAKING=off stops all of this: back to the hourly run only. A clip whose Reel run is still going (reel-post.yml
 * run titles "Reel post <slug>") is never started twice.
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { accessToken, latestUploads, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { BREAKING_EXTRA_DEFAULT, BREAKING_MAX_AGE_MIN_DEFAULT, BREAKING_MIN_SCORE_DEFAULT, alreadyPosted, breakingScore, breakingSetting, breakingSlug, captionFor, clipSlug, freshEnough, isRecent, looksThirdParty, postedToday, readClip, sameCore, score, slugCore, speakerHint, startedRuns, unreadable, ytDescription, ytTitle } from './pick.mjs'
import { quietPoints } from '../pipeline/quality.mjs'
import { kindOfClip, reelPart, REEL_TAKE_MAX, takeEdges, unfitNow } from './take.mjs'
import { fileOk, inspect, listShorts, setLog, signIn } from './wire.mjs'
import { CATEGORIES, categoryTags, clipCategory, playlistsOn, withEntertainment } from './category.mjs'
import { netCause } from '../pipeline/netretry.mjs'

const env = (k) => (process.env[k] ?? '').trim()
const MODE = env('IANS_AUTO')
const CAP = Math.max(0, Math.min(20, Number(env('IANS_DAILY_CAP') || 12)))
const MAX_AGE_MIN = Math.max(30, Math.min(1440, Number(env('IANS_MAX_AGE_MIN') || 480)))
const LANE = env('IANS_LANE') === 'breaking' ? 'breaking' : 'hourly'
const BREAKING = env('IANS_BREAKING') !== 'off'
const B_MIN = breakingSetting(env('IANS_BREAKING_MIN_SCORE'), BREAKING_MIN_SCORE_DEFAULT, 20, 100)
const B_AGE = breakingSetting(env('IANS_BREAKING_MAX_AGE_MIN'), BREAKING_MAX_AGE_MIN_DEFAULT, 15, 240)
const B_EXTRA = breakingSetting(env('IANS_BREAKING_EXTRA'), BREAKING_EXTRA_DEFAULT, 0, 8)
const B_GAP_MIN = breakingSetting(env('IANS_BREAKING_GAP_MIN'), 30, 0, 180)
/** Find-only (breaking lane, before ffmpeg is installed): only says whether a breaking clip is waiting. */
const FIND_ONLY = env('IANS_FIND_ONLY') === '1'
/** The rest of an hour whose first clip did not pass (reel-post.mjs nextClip): "desks asked,clips listened to". */
const [SPENT, HEARD] = /^\d{1,3},\d{1,2}$/.test(env('IANS_SPENT')) ? env('IANS_SPENT').split(',').map(Number) : [0, 0]
/** At most this many clips are listened to in one hour (about 65 paise each). */
const LISTEN_MAX = Math.max(0, 3 - HEARD)
/** Clips listened to and left out, kept between runs by the workflow's cache. */
const UNFIT = 'ians-state/unfit.json'
function readUnfit() { try { return unfitNow(JSON.parse(readFileSync(UNFIT, 'utf8'))) } catch { return {} } }
function leaveOut(name) {
  mkdirSync('ians-state', { recursive: true })
  writeFileSync(UNFIT, JSON.stringify({ ...readUnfit(), [name]: Date.now() }))
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'unfit=1\n')
}
const lines = []
const log = (s) => { console.log(s); lines.push(s) }
setLog(log)
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### IANS auto (${MODE || 'off'}, ${LANE}${FIND_ONLY ? ' check' : ''})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }

/** Recent reel-post.yml runs (titles "Reel post <slug>"), so a clip on its way is not started twice. Never fails the run. */
async function recentRuns() {
  try {
    const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/reel-post.yml/runs?per_page=50`, {
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) { log(`reel runs not read (${res.status})`); return [] }
    return (await res.json()).workflow_runs ?? []
  } catch (e) { log(`reel runs not read (${String(e.message ?? e).slice(0, 80)})`); return [] }
}

/**
 * The clip goes to the site's article queue too (owner 31 Dec 2026: "iska to article hona chahiye"; src/lib/ians/clipQueue.ts):
 * its Hindi headline and IANS's own text, which the article is written from once reel-post.yml has put the video on the site.
 * Repository variable IANS_SITE_ARTICLES=off stops it. Never fails the run.
 */
async function tellSite(slug, c) {
  if (env('IANS_SITE_ARTICLES') === 'off') return
  try {
    const r = await site('/api/ians/clip', { method: 'POST', body: JSON.stringify({ stage: 'picked', slug, name: c.name, title: c.title, text: c.text }) })
    log(`site article queue: ${r.skip ?? r.status ?? 'ok'}`)
  } catch (e) { log(`site article queue: not told (${String(e.message ?? e).slice(0, 120)})`) }
}

function found(v) { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `found=${v ? '1' : '0'}\n`) }

/** The statement this clip is cut to, or why it is left out (take.mjs, reelPart). A call that fails leaves the clip whole, as before. */
async function partOf(c, path, dur) {
  const caps = 'out/candidate-captions.json'
  spawnSync('node', ['ians/captions.mjs', path, caps, c.title], { stdio: 'inherit' })
  const heard = JSON.parse(readFileSync(`${caps}.all`, 'utf8'))
  const captioned = JSON.parse(readFileSync(caps, 'utf8')).length > 0
  const kind = kindOfClip(heard, dur)
  if (kind !== 'speech') return reelPart({ title: c.title, kind, captioned })
  let t
  try {
    t = await site('/api/reel-post/ians-take', { method: 'POST', body: JSON.stringify({ title: c.title, text: c.text.slice(0, 700), segments: heard, maxSeconds: REEL_TAKE_MAX, alone: true, file: speakerHint(c.name) }) })
  } catch (e) { log(`statement not looked for (${String(e.message ?? e).slice(0, 100)})`); return {} }
  if (!t.take && /no answer/.test(t.why ?? '')) return {}
  return reelPart({ title: c.title, kind, captioned, take: t.take ?? null, edges: t.take ? takeEdges(t.take, quietPoints(path), dur) : null })
}

async function dispatch(inputs) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/reel-post.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'master', inputs }),
  })
  if (!res.ok) throw new Error(`could not start reel-post.yml (${res.status}): ${(await res.text()).slice(0, 200)}`)
}

async function main() {
  if (MODE !== 'on' && MODE !== 'dry') return log('off (repository variable IANS_AUTO is not "on" or "dry")')
  if (LANE === 'breaking' && !BREAKING) return log('breaking fast lane is off (repository variable IANS_BREAKING=off)')
  // The channel's recent uploads tell what is already posted and how many IANS clips went today. Like reel-post.mjs, use the
  // repository's YouTube secrets if set, else the site's one-hour token (the channel is connected in the site's Vercel env).
  let ytToken = null
  if (youtubeConfigured()) ytToken = await accessToken()
  else {
    const t = await site('/api/newsroom/youtube-token')
    ytToken = t.token ?? null
    if (!ytToken) throw new Error(`YouTube is not reachable (${t.skip ?? 'no token'}), needed to know what is already posted`)
  }
  const uploads = await latestUploads(ytToken, 50)
  const now = Date.now()
  const runs = startedRuns(await recentRuns(), now)
  const live = runs.filter((r) => !r.done || r.ok)
  const failed = runs.filter((r) => r.failed)
  const unfit = readUnfit()
  const today = Math.max(postedToday(uploads), live.filter((r) => r.today).length)
  const limit = BREAKING ? CAP + B_EXTRA : CAP
  if (today >= limit) return log(`daily limit reached: ${today} of ${limit} IANS clips today`)
  // Past IANS_DAILY_CAP, and always in the fast lane, only a breaking clip may go.
  const breakingOnly = LANE === 'breaking' || today >= CAP
  if (LANE === 'breaking') {
    const last = Math.max(0, ...live.filter((r) => r.breaking).map((r) => r.at))
    if (last && now - last < B_GAP_MIN * 60_000) return log(`last breaking clip ${Math.round((now - last) / 60_000)} min ago (gap ${B_GAP_MIN})`)
  }

  const items = await listShorts(await signIn())
  const clips = items.map(readClip).filter(Boolean)
  const bad = unreadable(items, now)
  log(`readable clips: ${clips.length} of ${items.length}${bad ? `; ${bad}` : ''}`)
  // What the wire's tag / keyword fields hold (short), so the category playlists can lean on them (31 Dec 2026).
  const f = clips.find((c) => c.fields)
  log(f ? `category fields (first clip): ${f.fields.slice(0, 160)}` : 'category fields: none in the list')
  if (!clips.length && items[0]) {
    // What the first item holds (short samples, no query strings), so the reader can be fixed if IANS changes its answer.
    const sample = Object.entries(items[0]).slice(0, 20).map(([k, v]) => `${k}=${typeof v === 'string' ? v.split('?')[0].slice(0, 70) : Array.isArray(v) ? `[${v.length}]` : typeof v}`)
    log(`first item: ${sample.join(' | ')}`)
  }
  const ages = clips.filter((c) => c.at).map((c) => Math.round((now - c.at) / 60_000))
  const old = clips.filter((c) => c.at && now - c.at > MAX_AGE_MIN * 60_000).length
  const posted = clips.filter((c) => alreadyPosted(uploads, c.name, c.title)).length
  log(`clip ages in minutes: ${ages.length ? `newest ${Math.min(...ages)}, oldest ${Math.max(...ages)}` : 'no time in the list'}; older than ${MAX_AGE_MIN} min: ${old}; already on YouTube: ${posted}`)
  const fresh = clips
    .filter((c) => freshEnough(c.at, now, MAX_AGE_MIN))
    .filter((c) => !alreadyPosted(uploads, c.name, c.title))
    .filter((c) => !live.some((r) => sameCore(r.core, slugCore(clipSlug(c.name)))))
    // A clip that failed the quality check (or could not be posted) makes room for the next one: on 1 Jan 2027 one clip was made and
    // checked again every hour for three hours, then another, and no Reel went out that evening.
    .filter((c) => { const bad = failed.some((r) => sameCore(r.core, slugCore(clipSlug(c.name)))); if (bad) log(`skip (its Reel failed before): ${c.title}`); return !bad })
    .filter((c) => !(c.name in unfit))
    .filter((c) => { const bad = looksThirdParty(`${c.title}\n${c.text}`); if (bad) log(`skip (other channel's footage, by its text): ${c.title}`); return !bad })
    .map((c) => {
      const b = BREAKING ? breakingScore(c, now, B_AGE) : { score: 0, reasons: [] }
      return { ...c, breaking: BREAKING && b.score >= B_MIN, b }
    })
    .sort((a, b) => (b.breaking - a.breaking) || (b.breaking ? b.b.score - a.b.score : 0) || (isRecent(b, now) - isRecent(a, now)) || (score(b, now) - score(a, now)))
  if (BREAKING) for (const c of [...fresh].sort((a, b) => b.b.score - a.b.score).slice(0, 3)) log(`breaking score ${c.b.score}/${B_MIN} (${c.b.reasons.join(', ') || 'no signal'}): ${c.title}`)
  if (breakingOnly) fresh.splice(0, fresh.length, ...fresh.filter((c) => c.breaking))
  if (!fresh.length) { found(false); return log(breakingOnly ? `no breaking clip (score ${B_MIN}+, at most ${B_AGE} min old)` : 'nothing new to post') }
  if (!breakingOnly) {
    const recent = fresh.filter((c) => isRecent(c, now))
    const older = fresh.filter((c) => !isRecent(c, now))
    fresh.splice(0, fresh.length, ...withEntertainment(recent, uploads, now), ...(recent.length ? older : withEntertainment(older, uploads, now)))
    if (older.length) log(`clips of 4 to ${Math.round(MAX_AGE_MIN / 60)} hours, used only when no newer one will do: ${older.length}`)
  }
  if (FIND_ONLY) { found(true); return log(`breaking clip waiting: ${fresh[0].title}`) }

  mkdirSync('out', { recursive: true })
  let listened = 0
  for (const c of fresh.slice(0, 5)) {
    let file = null
    for (const u of c.files) if (await fileOk(u).catch(() => false)) { file = u; break }
    if (!file) { log(`skip (no RAW file): ${c.title}`); continue }
    const res = await fetch(file, { signal: AbortSignal.timeout(180_000) })
    writeFileSync('out/candidate.mp4', Buffer.from(await res.arrayBuffer()))
    const { dur, ocr } = inspect('out/candidate.mp4')
    if (!(dur >= 3 && dur <= 140)) { log(`skip (${dur.toFixed(0)} s long; X takes at most 140 s): ${c.title}`); continue }
    if (looksThirdParty(ocr)) { log(`skip (other channel's footage, "Source" on screen): ${c.title}`); continue }
    const cat = playlistsOn() ? clipCategory(c) : null
    let part = {}
    if (MODE === 'on' && env('IANS_REEL_TAKE') !== 'off') {
      if (listened >= LISTEN_MAX) { log(`${LISTEN_MAX} clips listened to, the rest wait for the next run`); break }
      listened++
      part = await partOf(c, 'out/candidate.mp4', dur)
      if (part.skip) { leaveOut(c.name); log(`skip (${part.skip}): ${c.title}`); continue }
      if (part.stretch) log(`statement: ${part.stretch} s of ${dur.toFixed(0)} s, ${part.headline}${part.context ? ` | ${part.context}` : ''}`)
    }
    const words = part.headline ?? c.title
    const who = speakerHint(c.name)
    // An older clip gets one check and one repair, and no other clip after it in the same hour: about ₹3 a Reel, as the owner was told.
    const used = isRecent(c, now) ? { spent: SPENT, listened: HEARD + listened } : { spent: Math.max(SPENT, 5), listened: 3 }
    const inputs = {
      slug: c.breaking ? breakingSlug(c.name) : clipSlug(c.name), file, title: ytTitle(words), description: ytDescription(words, c.name, categoryTags(cat), part.context), caption: captionFor(words, part.context),
      publish_at: '', youtube: 'true', test: 'false', ians: 'true',
      // For the quality check: the agency's own words, so it can tell who speaks and compare names.
      take: part.stretch ?? '', meta: JSON.stringify({ source: `${c.title}${who ? ` (the agency's file name: ${who})` : ''}\n${c.text}`.slice(0, 1500), ...used }),
    }
    log(`category playlist: ${cat ? CATEGORIES[cat].title : 'none (uploads only)'}`)
    if (MODE === 'dry') return log(`would post (dry run${c.breaking ? ', breaking' : ''}): ${c.title} | ${dur.toFixed(0)} s, ${statSync('out/candidate.mp4').size} bytes | ${file.split('/').pop()}`)
    await dispatch(inputs)
    await tellSite(inputs.slug, c)
    return log(`started${c.breaking ? ' (breaking)' : ''}: ${c.title} | ${dur.toFixed(0)} s | ${file.split('/').pop()} (${today + 1} today; limit ${CAP}${BREAKING ? ` + ${B_EXTRA} breaking` : ''})`)
  }
  log('no candidate passed the checks')
}

main().then(summary).catch((e) => { log(`IANS auto failed: ${e.message}${netCause(e)}`); summary(); process.exit(1) })
