#!/usr/bin/env node
/**
 * Automatic IANS clips (ians-auto.yml; owner 30 Dec 2026: "unhone haan kr diya hai .. tum kro automatic", IANS having allowed
 * NewsEdition to take and post its videos). Each run signs in to the IANS video wire with the repository secrets IANS_USERNAME
 * and IANS_PASSWORD, reads the newest Hindi short videos, and starts reel-post.yml (with "ians") for the best one that:
 *   - has a Hindi title and its RAW file on the IANS video store,
 *   - is at most IANS_MAX_AGE_MIN minutes old (default 240) and at most 140 s long (so it also goes to X),
 *   - shows no sign of being another channel's footage ("Source: …", "…/YT", in its text or burned into its frames, read by OCR),
 *   - is not on the YouTube channel yet (each Short carries "Ref: <code from the file name>" in its description).
 * UP stories first, then the newest. At most IANS_DAILY_CAP a day (default 12 since the growth plan the owner approved on 30 Dec 2026,
 * "haan krdo"; was 6), one per run, every hour from 7 AM to 11 PM IST.
 * The Short is titled "<speaker>: “<words>”" when the headline is a statement (the form that did best on the channel), with a
 * question for the comments in the description and caption (pick.mjs).
 * IANS_AUTO=on posts; IANS_AUTO=dry only writes what it would post into the run summary. Secrets are never printed.
 */
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { accessToken, latestUploads, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { alreadyPosted, captionFor, clipSlug, looksThirdParty, postedToday, readClip, score, ytDescription, ytTitle } from './pick.mjs'
import { fileOk, inspect, listShorts, setLog, signIn } from './wire.mjs'

const env = (k) => (process.env[k] ?? '').trim()
const MODE = env('IANS_AUTO')
const CAP = Math.max(0, Math.min(20, Number(env('IANS_DAILY_CAP') || 12)))
const MAX_AGE_MIN = Math.max(30, Math.min(1440, Number(env('IANS_MAX_AGE_MIN') || 240)))
const lines = []
const log = (s) => { console.log(s); lines.push(s) }
setLog(log)
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### IANS auto (${MODE || 'off'})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }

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
  const today = postedToday(uploads)
  if (today >= CAP) return log(`daily limit reached: ${today} of ${CAP} IANS clips posted today`)

  const items = await listShorts(await signIn())
  const now = Date.now()
  const clips = items.map(readClip).filter(Boolean)
  log(`readable clips: ${clips.length} of ${items.length}`)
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
    .filter((c) => !c.at || now - c.at <= MAX_AGE_MIN * 60_000)
    .filter((c) => !alreadyPosted(uploads, c.name, c.title))
    .filter((c) => { const bad = looksThirdParty(`${c.title}\n${c.text}`); if (bad) log(`skip (other channel's footage, by its text): ${c.title}`); return !bad })
    .sort((a, b) => score(b, now) - score(a, now))
  if (!fresh.length) return log('nothing new to post')

  mkdirSync('out', { recursive: true })
  for (const c of fresh.slice(0, 5)) {
    let file = null
    for (const u of c.files) if (await fileOk(u).catch(() => false)) { file = u; break }
    if (!file) { log(`skip (no RAW file): ${c.title}`); continue }
    const res = await fetch(file, { signal: AbortSignal.timeout(180_000) })
    writeFileSync('out/candidate.mp4', Buffer.from(await res.arrayBuffer()))
    const { dur, ocr } = inspect('out/candidate.mp4')
    if (!(dur >= 3 && dur <= 140)) { log(`skip (${dur.toFixed(0)} s long; X takes at most 140 s): ${c.title}`); continue }
    if (looksThirdParty(ocr)) { log(`skip (other channel's footage, "Source" on screen): ${c.title}`); continue }
    const inputs = {
      slug: clipSlug(c.name), file, title: ytTitle(c.title), description: ytDescription(c.title, c.name), caption: captionFor(c.title),
      publish_at: '', youtube: 'true', test: 'false', ians: 'true',
    }
    if (MODE === 'dry') return log(`would post (dry run): ${c.title} | ${dur.toFixed(0)} s, ${statSync('out/candidate.mp4').size} bytes | ${file.split('/').pop()}`)
    await dispatch(inputs)
    return log(`started: ${c.title} | ${dur.toFixed(0)} s | ${file.split('/').pop()} (${today + 1} of ${CAP} today)`)
  }
  log('no candidate passed the checks')
}

main().then(summary).catch((e) => { log(`IANS auto failed: ${e.message}`); summary(); process.exit(1) })
