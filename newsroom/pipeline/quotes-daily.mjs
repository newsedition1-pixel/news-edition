#!/usr/bin/env node
/**
 * One statement-card run (quote-cards.yml). Asks the site for the next card (/api/quotes/next: a leader's exact words from a Hindi
 * report, checked there), renders the poster and the 6-second Reel with a real, reuse-allowed photo or none (quotecard.mjs), puts
 * both in the site's Blob store and asks the site to post them: Instagram (poster + Reel) and the Facebook Page (photo + video).
 * The site posts only while its social posting is on. QUOTE_CARDS_TEST=1 renders a card without reserving it and posts nothing.
 * YouTube Shorts only with QUOTE_CARDS_YT_SHORTS=1 (the newsroom videos use up the daily YouTube upload quota until Google raises it).
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { renderCard } from './quotecard.mjs'
import { accessToken, uploadToYouTube, youtubeConfigured } from './youtube.mjs'

const SITE = (process.env.SITE_URL || 'https://newsedition.in').replace(/\/$/, '')
const TEST = process.env.QUOTE_CARDS_TEST === '1'
const YT = process.env.QUOTE_CARDS_YT_SHORTS === '1'
const log = (...a) => console.log('[quotes]', ...a)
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
    headers: { Authorization: `Bearer ${await oidcToken()}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: AbortSignal.timeout(300_000),
  })
  const text = await res.text()
  let body = {}
  try { body = JSON.parse(text) } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`${path} ${res.status}: ${body.error ?? text.slice(0, 200)}${body.reason ? ` (${body.reason})` : ''}`)
  return body
}

async function toBlob(file, pathname, contentType) {
  const { token } = await site('/api/quotes/upload-token', { method: 'POST', body: JSON.stringify({ pathname }) })
  const blob = await put(pathname, readFileSync(file), { access: 'public', token, contentType })
  return blob.url
}

const answer = await site(`/api/quotes/next${TEST ? '?test=1' : ''}`)
if (answer.skip) {
  log(`no card this run: ${answer.skip}`)
  for (const t of answer.tried ?? []) log(`  tried: ${t}`)
  summary(`No card: ${answer.skip}`)
  process.exit(0)
}
const card = answer.card
log(`card ${card.id}: ${card.name} (${card.role}): ${card.quote}`)
summary(`**${card.name}** (${card.role}): ${card.quote}`)

const made = await renderCard({ lang: 'hi', quote: card.quote, name: card.name, nameEn: card.nameEn, role: card.role, date: card.date }, card.id, { stills: TEST })
const caption = made.photo?.credit ? `${card.caption}\n\n${made.photo.credit}` : card.caption

if (TEST) {
  log('test run: nothing uploaded or posted')
  log(`caption:\n${caption}`)
  process.exit(0)
}

const day = card.id.slice(0, 10)
const posterUrl = await toBlob(made.poster, `quotes/${day}/${card.id}-poster.jpg`, 'image/jpeg')
const reelUrl = await toBlob(made.reel, `quotes/${day}/${card.id}-reel.mp4`, 'video/mp4')
log(`files: ${posterUrl} ${reelUrl}`)

const publish = (body) => site('/api/quotes/publish', { method: 'POST', body: JSON.stringify({ id: card.id, caption, ...body }) })
const report = (key, r) => {
  const line = r?.ok ? `posted (${r.ref ?? ''})` : r?.skipped ? `skipped: ${r.skipped}` : `failed: ${r?.error ?? 'no answer'}`
  log(`${key}: ${line}`)
  summary(`- ${key}: ${line}`)
}

for (const [target, url] of [['instagram-image', posterUrl], ['facebook-photo', posterUrl], ['instagram-reel', reelUrl], ['facebook-video', reelUrl]]) {
  try {
    let r = (await publish({ target, key: target, url })).result
    if (target === 'instagram-reel' && r?.pending) r = (await publish({ target: 'finish', key: target, container: r.pending })).result
    report(target, r)
  } catch (err) {
    report(target, { ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

if (YT && youtubeConfigured()) {
  try {
    const token = await accessToken()
    const title = `${card.name}: “${card.quote}”`.slice(0, 95) + ' #Shorts'
    const r = await uploadToYouTube(made.reel, { title, description: caption, tags: ['NewsEdition', 'Hindi News', card.nameEn].filter(Boolean), lang: 'hi', privacy: 'public', token })
    await publish({ target: 'record', key: 'youtube', youtube: { youtube: { id: r.id, privacy: r.privacy } } })
    report('youtube-short', { ok: true, ref: `${r.id} (${r.privacy})` })
  } catch (err) {
    report('youtube-short', { ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
