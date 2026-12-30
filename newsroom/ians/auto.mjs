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
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { accessToken, latestUploads, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { alreadyPosted, captionFor, clipSlug, listItems, looksThirdParty, postedToday, readClip, score, ytDescription, ytTitle } from './pick.mjs'

const API = 'https://cms.iansnews.in/api'
const env = (k) => (process.env[k] ?? '').trim()
const MODE = env('IANS_AUTO')
const CAP = Math.max(0, Math.min(20, Number(env('IANS_DAILY_CAP') || 12)))
const MAX_AGE_MIN = Math.max(30, Math.min(1440, Number(env('IANS_MAX_AGE_MIN') || 240)))
const lines = []
const log = (s) => { console.log(s); lines.push(s) }
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### IANS auto (${MODE || 'off'})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }

/** The sign-in token from the IANS login answer: the first long string under a token-like key. Never printed. */
function tokenFrom(j) {
  const stack = [j]
  while (stack.length) {
    const v = stack.pop()
    if (!v || typeof v !== 'object') continue
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === 'string' && /^(token|key|access|access_token|auth_token|jwt)$/i.test(k) && x.length >= 20) return x
      if (x && typeof x === 'object') stack.push(x)
    }
  }
  return null
}

async function signIn() {
  const username = env('IANS_USERNAME')
  const password = process.env.IANS_PASSWORD ?? ''
  if (!username || !password) throw new Error('IANS_USERNAME and IANS_PASSWORD secrets are not set')
  // The portal's own login form posts multipart form data with "username" and "password" (seen in its public script,
  // 30 Dec 2026); the answer carries the token under "token", sent back as "Authorization: Bearer <token>".
  const form = new FormData()
  form.append('username', username)
  form.append('password', password)
  const res = await fetch(`${API}/login/`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) })
  const j = await res.json().catch(() => ({}))
  const token = res.ok ? tokenFrom(j) : null
  if (token) { log('login: ok'); return token }
  // Only the answer's keys and any short message, never the token or what was sent.
  const msg = typeof j?.message === 'string' ? j.message : typeof j?.detail === 'string' ? j.detail : typeof j?.error === 'string' ? j.error : ''
  log(`login: ${res.status}${res.ok ? ' but no token in the answer' : ''}; answer keys ${Object.keys(j ?? {}).slice(0, 8).join(', ') || 'none'}${msg ? `; message: ${msg.replaceAll(username, '<user>').slice(0, 120)}` : ''}`)
  throw new Error('IANS sign-in failed')
}

/** The newest Hindi short videos, trying the usual token header forms; returns the items and the header form that worked. */
async function listShorts(token) {
  const url = `${API}/elastic/video/list/?language=hindi&tags=short_videos&page=1`
  for (const scheme of ['Bearer', 'Token', 'JWT']) {
    const res = await fetch(url, { headers: { Authorization: `${scheme} ${token}` }, signal: AbortSignal.timeout(30_000) })
    if (res.status === 401 || res.status === 403) continue
    if (!res.ok) throw new Error(`IANS list answered ${res.status}`)
    const j = await res.json()
    const items = listItems(j)
    log(`list: ${items.length} items (header ${scheme}; answer keys ${Object.keys(j ?? {}).slice(0, 8).join(', ')}; item keys ${Object.keys(items[0] ?? {}).slice(0, 12).join(', ')})`)
    return items
  }
  throw new Error('IANS list refused every token header form')
}

async function fileOk(url) {
  const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20_000) })
  const len = Number(res.headers.get('content-length') || 0)
  return res.ok && /video\/mp4/.test(res.headers.get('content-type') || '') && len > 50_000 && len <= 300 * 1024 * 1024
}

/** Duration, and whether any of four frames shows "Source"-like text in its top or bottom quarter (tesseract OCR). */
function inspect(path) {
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).toString().trim() || 0)
  let ocr = ''
  for (const f of [0.08, 0.3, 0.55, 0.8]) {
    const at = Math.max(0.3, dur * f).toFixed(2)
    for (const [name, crop] of [['top', 'iw:ih/4:0:0'], ['bottom', 'iw:ih/4:0:ih*3/4']]) {
      try {
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', at, '-i', path, '-frames:v', '1', '-vf', `crop=${crop},scale=iw*2:-1`, `out/ocr-${name}.png`])
        ocr += ' ' + execFileSync('tesseract', [`out/ocr-${name}.png`, '-', '-l', 'eng+hin'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()
      } catch { /* a frame that cannot be read is skipped */ }
    }
  }
  return { dur, ocr: ocr.replace(/\s+/g, ' ').trim() }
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
