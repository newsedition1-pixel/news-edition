#!/usr/bin/env node
/**
 * One statement-card run (quote-cards.yml), after quotes-next.mjs found a card (a leader's exact words from a Hindi report, checked
 * by the site) and wrote it to out-card.json. Renders the poster and the 6-second Reel with a real, reuse-allowed photo or none (quotecard.mjs), puts
 * one of them in the site's Blob store and asks the site to post it: Instagram, the Facebook Page and X (since 23 Dec 2026).
 * The site posts only while its social posting is on. QUOTE_CARDS_TEST=1 renders a card without reserving it and posts nothing.
 * YouTube: every card goes up as a Short (owner 24 Dec 2026: "ye quotes poster/reels yotube shorts par bhi jano chahiye"); a poster
 * card is also rendered as the 6-second vertical card for YouTube only. At most QUOTE_CARDS_YT_PER_DAY (default 20) per YouTube
 * quota day; uploads (videos.insert) have their own API bucket of 100 a day, so the newsroom videos are not squeezed. 0 turns it off.
 * Pacing (owner 25 Dec 2026, "bus growth do"): the daily tuner learns how many statement Shorts a day YouTube still shows and how
 * far apart they go (card.youtube); a card past that, or too soon after the last one, skips YouTube and still goes everywhere else.
 * Narrator (owner 31 Dec 2026, YouTube monetization plan): the YouTube copy carries a Hindi narrator reading the words
 * (quotevoice.mjs); QUOTE_CARDS_YT_VOICE=off sends the plain card.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { renderCard } from './quotecard.mjs'
import { accessToken, lastQuoteShortAt, latestUploads, quoteShortDescription, quoteShortTags, quoteShortTitle, quoteShortWait, quoteShortsToday, uploadToYouTube, youtubeConfigured } from './youtube.mjs'
import { site } from './site.mjs'
import { voicedShort } from './quotevoice.mjs'
import { shortsWait } from './shortsbudget.mjs'
import { QUALITY_EXIT, qualityGate } from './quality.mjs'

const TEST = process.env.QUOTE_CARDS_TEST === '1'
// An unset or empty QUOTE_CARDS_YT_PER_DAY (GitHub passes an unset variable as '') means 20 a day; 0 turns YouTube off.
const rawPerDay = process.env.QUOTE_CARDS_YT_PER_DAY
const YT_PER_DAY = rawPerDay === undefined || rawPerDay.trim() === '' ? 20 : Math.max(0, Math.min(50, Number(rawPerDay) || 0))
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
// YouTube first: is there room for a Short today? A poster card is then rendered as the vertical card too, for YouTube only.
let ytToken = null
let ytSkip = YT_PER_DAY > 0 ? null : 'YouTube Shorts of cards are off (QUOTE_CARDS_YT_PER_DAY=0)'
if (!ytSkip && !TEST) {
  try {
    if (youtubeConfigured()) ytToken = await accessToken()
    else {
      const t = await site('/api/newsroom/youtube-token').catch((e) => ({ skip: e.message }))
      ytToken = t.token ?? null
      if (!ytToken) ytSkip = t.skip ?? 'YouTube is not connected'
    }
    if (ytToken) {
      const items = await latestUploads(ytToken)
      ytSkip = quoteShortWait({ done: quoteShortsToday(items), lastAt: lastQuoteShortAt(items), perDay: card.youtube?.perDay, gapMin: card.youtube?.gapMin, cap: YT_PER_DAY })
        ?? shortsWait({ kind: 'statement', items })
    }
  } catch (err) {
    ytSkip = `YouTube check failed: ${err instanceof Error ? err.message : String(err)}`
  }
}
const renderFormat = format === 'poster' && !ytSkip && !TEST ? 'both' : format
const made = await renderCard({ lang: 'hi', quote: card.quote, name: card.name, nameEn: card.nameEn, qid: card.qid, role: card.role, date: card.date }, card.id, { stills: TEST, format: renderFormat })
const caption = made.photo?.credit ? `${card.caption}\n\n${made.photo.credit}` : card.caption

if (TEST) {
  log('test run: nothing uploaded or posted')
  log(`caption:\n${caption}`)
  process.exit(0)
}

// The quality check (owner 1 Jan 2027): the moving card goes out only when the team passes it; one that fails is not posted anywhere
// (the next run takes another statement). A poster card is a picture; only its YouTube copy is a video.
const meta = { id: `card-${card.id}`, kind: 'card', title: `${card.name}: ${card.quote}`.slice(0, 280), description: '', caption, subject: `${card.name}, ${card.role}`, script: [{ headline: card.quote, narration: '' }], source: `${card.name} (${card.role}): ${card.quote}` }
let pass = null
if (made.reel && (format === 'reel' || !ytSkip)) {
  const q = await qualityGate(made.reel, meta)
  pass = q.token
  if (!q.pass && format === 'reel') { summary('**Not published:** the card did not pass the quality check.'); process.exit(q.stopped ? 0 : QUALITY_EXIT) }
  if (!q.pass) ytSkip = 'the card did not pass the quality check'
}

const day = card.id.slice(0, 10)
const fileUrl = format === 'poster'
  ? await toBlob(made.poster, `quotes/${day}/${card.id}-poster.jpg`, 'image/jpeg')
  : await toBlob(made.reel, `quotes/${day}/${card.id}-reel.mp4`, 'video/mp4')
log(`file: ${fileUrl}`)

const publish = (body) => site('/api/quotes/publish', { method: 'POST', body: JSON.stringify({ id: card.id, caption, pass, ...body }) })
const report = (key, r) => {
  const line = r?.ok ? `posted (${r.ref ?? ''})` : r?.skipped ? `skipped: ${r.skipped}` : `failed: ${r?.error ?? 'no answer'}`
  log(`${key}: ${line}`)
  summary(`- ${key}: ${line}`)
}

// Every card on every handle (owner 23 Dec 2026): Telegram and LinkedIn too.
const targets = format === 'poster'
  ? ['instagram-image', 'facebook-photo', 'x-image', 'telegram-photo', 'linkedin-image']
  : ['instagram-reel', 'facebook-video', 'x-video', 'telegram-video', 'linkedin-video']
for (const target of targets) {
  try {
    let r = (await publish({ target, key: target, url: fileUrl })).result
    if (target === 'instagram-reel' && r?.pending) r = (await publish({ target: 'finish', key: target, container: r.pending })).result
    report(target, r)
  } catch (err) {
    report(target, { ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

if (ytSkip) report('youtube-short', { skipped: ytSkip })
else if (!made.reel) report('youtube-short', { skipped: 'no vertical card was rendered' })
else {
  try {
    const title = quoteShortTitle(card.name, card.quote)
    // YouTube copy with the Hindi narrator (owner 31 Dec 2026, monetization plan): the card held while she reads the words; an AI
    // voice, so then declared synthetic. With no narration the plain card goes, as before (quotevoice.mjs).
    let voiced = await voicedShort(made.reel, card, card.id, log)
    if (voiced && !(await qualityGate(voiced, { ...meta, script: [{ headline: card.quote, narration: card.quote }] })).pass) { log('the copy with the narrator did not pass: the plain card goes'); voiced = null }
    const r = await uploadToYouTube(voiced ?? made.reel, { title, description: quoteShortDescription(caption), tags: quoteShortTags(card), lang: 'hi', privacy: 'public', synthetic: !!voiced, token: ytToken, graphicCheck: false })
    await publish({ target: 'record', key: 'youtube', youtube: { youtube: { id: r.id, privacy: r.privacy } } })
    report('youtube-short', { ok: true, ref: `${r.id} (${r.privacy})` })
  } catch (err) {
    report('youtube-short', { ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
