#!/usr/bin/env node
/**
 * One statement-card run (quote-cards.yml), after quotes-next.mjs found a card (a leader's exact words from a Hindi report, checked
 * by the site) and wrote it to out-card.json. Renders the poster and the 6-second Reel with a real, reuse-allowed photo or none (quotecard.mjs), puts
 * one of them in the site's Blob store and asks the site to post it: Instagram, the Facebook Page and X (since 23 Dec 2026).
 * The site posts only while its social posting is on. QUOTE_CARDS_TEST=1 renders a card without reserving it and posts nothing.
 * YouTube Shorts only with QUOTE_CARDS_YT_SHORTS=1 (the newsroom videos use up the daily YouTube upload quota until Google raises it).
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { renderCard } from './quotecard.mjs'
import { accessToken, uploadToYouTube, youtubeConfigured } from './youtube.mjs'
import { site } from './site.mjs'

const TEST = process.env.QUOTE_CARDS_TEST === '1'
const YT = process.env.QUOTE_CARDS_YT_SHORTS === '1'
const log = (...a) => console.log('[quotes]', ...a)
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)

async function toBlob(file, pathname, contentType) {
  const { token } = await site('/api/quotes/upload-token', { method: 'POST', body: JSON.stringify({ pathname }) })
  const blob = await put(pathname, readFileSync(file), { access: 'public', token, contentType })
  return blob.url
}

// The card comes from quotes-next.mjs (out-card.json), which ran before the install.
const card = JSON.parse(readFileSync('out-card.json', 'utf8'))
log(`card ${card.id}: ${card.name} (${card.role}): ${card.quote}`)
summary(`**${card.name}** (${card.role}): ${card.quote}`)

// One statement, one format: the site chose a Reel (about 70%) or a poster (about 30%) for this card.
const format = card.format === 'poster' ? 'poster' : 'reel'
log(`format: ${format}`)
const made = await renderCard({ lang: 'hi', quote: card.quote, name: card.name, nameEn: card.nameEn, role: card.role, date: card.date }, card.id, { stills: TEST, format })
const caption = made.photo?.credit ? `${card.caption}\n\n${made.photo.credit}` : card.caption

if (TEST) {
  log('test run: nothing uploaded or posted')
  log(`caption:\n${caption}`)
  process.exit(0)
}

const day = card.id.slice(0, 10)
const fileUrl = format === 'poster'
  ? await toBlob(made.poster, `quotes/${day}/${card.id}-poster.jpg`, 'image/jpeg')
  : await toBlob(made.reel, `quotes/${day}/${card.id}-reel.mp4`, 'video/mp4')
log(`file: ${fileUrl}`)

const publish = (body) => site('/api/quotes/publish', { method: 'POST', body: JSON.stringify({ id: card.id, caption, ...body }) })
const report = (key, r) => {
  const line = r?.ok ? `posted (${r.ref ?? ''})` : r?.skipped ? `skipped: ${r.skipped}` : `failed: ${r?.error ?? 'no answer'}`
  log(`${key}: ${line}`)
  summary(`- ${key}: ${line}`)
}

const targets = format === 'poster' ? ['instagram-image', 'facebook-photo', 'x-image'] : ['instagram-reel', 'facebook-video', 'x-video']
for (const target of targets) {
  try {
    let r = (await publish({ target, key: target, url: fileUrl })).result
    if (target === 'instagram-reel' && r?.pending) r = (await publish({ target: 'finish', key: target, container: r.pending })).result
    report(target, r)
  } catch (err) {
    report(target, { ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

if (YT && format === 'reel' && youtubeConfigured()) {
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
