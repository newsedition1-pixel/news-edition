#!/usr/bin/env node
/**
 * NewsEdition AI newsroom: one video slot. Runs inside the newsroom GitHub Actions workflow.
 *
 *   NEWSROOM_LANG=hi node pipeline/daily.mjs
 *
 * 1. Asks the site (/api/newsroom/story) for the next story and its checked script. The run proves its identity
 *    with GitHub's OIDC token, so no site secret is stored on GitHub.
 * 2. Makes the voice, the AI anchor and the graphics, and renders the 16:9 video and the vertical Short.
 * 3. Uploads, depending on NEWSROOM_PUBLISH (a repository variable):
 *      off      (default) render only, post nothing
 *      private  YouTube uploads as private videos, nothing on Facebook or Instagram
 *      public   YouTube public (once Google has audited the API project), and Facebook + Instagram through
 *               the site, which only posts when the site's own social posting is on
 *    NEWSROOM_TEST=1 renders a test video from the next story without reserving it, and posts nothing.
 */
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { produce } from './produce.mjs'
import { uploadToYouTube, youtubeConfigured } from './youtube.mjs'

const SITE = (process.env.SITE_URL || 'https://newsedition.in').replace(/\/$/, '')
const LANG = process.env.NEWSROOM_LANG === 'en' ? 'en' : 'hi'
const TEST = process.env.NEWSROOM_TEST === '1'
const MODE = TEST ? 'off' : (['off', 'private', 'public'].includes(process.env.NEWSROOM_PUBLISH) ? process.env.NEWSROOM_PUBLISH : 'off')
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

const tag = 'news'
const made = await produce(story.script.spec, { outDir: 'out', tag })

if (MODE === 'off') {
  log('render only: nothing was posted (NEWSROOM_PUBLISH is off or this is a test)')
  summary('Rendered only; nothing was posted.')
  process.exit(0)
}

const results = {}
const privacy = MODE === 'public' ? 'public' : 'private'
let ytToken = null
if (!youtubeConfigured()) {
  const t = await site('/api/newsroom/youtube-token').catch((e) => ({ skip: e.message }))
  if (t.token) ytToken = t.token
  else log(`YouTube is not connected: ${t.skip} (connect it once at ${SITE}/api/newsroom/youtube)`)
}
if (youtubeConfigured() || ytToken) {
  try {
    const long = await uploadToYouTube(made.long, { ...story.words.youtube, lang: LANG, privacy, token: ytToken ?? undefined })
    results.youtubeLong = long
    log(`YouTube video: https://youtu.be/${long.id} (${long.privacy})`)
    const short = await uploadToYouTube(made.short, { ...story.words.youtubeShort, lang: LANG, privacy, token: ytToken ?? undefined })
    results.youtubeShort = short
    log(`YouTube Short: https://youtu.be/${short.id} (${short.privacy})`)
  } catch (e) {
    log(`YOUTUBE FAILED: ${e.message}`)
    results.youtubeError = e.message
  }
}

let longUrl, shortUrl
if (MODE === 'public') {
  try {
    const base = `newsroom/${istDate()}/${story.slug.slice(0, 100)}-${LANG}`
    longUrl = await toBlob(made.long, `${base}-long.mp4`)
    shortUrl = await toBlob(made.short, `${base}-short.mp4`)
  } catch (e) {
    log(`BLOB UPLOAD FAILED, skipping Facebook and Instagram: ${e.message}`)
  }
}

const publish = (extra) => site('/api/newsroom/publish', {
  method: 'POST',
  body: JSON.stringify({
    articleId: story.articleId,
    lang: LANG,
    title: story.words.youtube.title,
    caption: story.words.caption,
    youtube: { long: results.youtubeLong?.id, short: results.youtubeShort?.id, privacy: results.youtubeLong?.privacy },
    ...extra,
  }),
})
let out = await publish(MODE === 'public' ? { longUrl, shortUrl } : {})
// Instagram can take a few minutes to process a Reel: finish it once more after a pause.
const pending = out.results?.instagram?.pending
if (pending) {
  await new Promise((r) => setTimeout(r, 120_000))
  out = await publish({ instagramContainer: pending })
}
for (const [name, r] of Object.entries(out.results ?? {})) {
  const line = `${name}: ${r.ok ? `posted ${r.ref ?? ''}` : r.skipped ?? r.error ?? 'not posted'}`
  log(line)
  summary(`- ${line}`)
}
if (results.youtubeError) process.exitCode = 1
