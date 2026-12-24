#!/usr/bin/env node
/**
 * First step of a statement-card run, before anything is installed: asks the site for the next card and writes it to out-card.json,
 * with has_card=true in the step output. Runs every 15 minutes, so a run with no new statement ends here in seconds.
 * Plain Node, no packages.
 *
 * No card without the leader's photo (owner 24 Dec 2026: "Poster me photo nhi aa rhi hai .. fix kro"): the real, licensed photo is
 * looked up here (quotephoto.mjs), and a card with none is given back to the site (it uses none of the day's 20) and the next one
 * is tried, at most 3 a run. QUOTE_CARDS_ALLOW_NO_PHOTO=1 lets a card go without a photo again.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { site } from './site.mjs'
import { findPhoto } from './quotephoto.mjs'

const TEST = process.env.QUOTE_CARDS_TEST === '1'
const ALLOW_NO_PHOTO = process.env.QUOTE_CARDS_ALLOW_NO_PHOTO === '1'
const log = (...a) => console.log('[quotes]', ...a)
const out = (k, v) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`)
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)

let card = null
for (let attempt = 1; attempt <= 3 && !card; attempt++) {
  const answer = await site(`/api/quotes/next${TEST ? '?test=1' : ''}`)
  if (answer.skip) {
    log(`no card this run: ${answer.skip}`)
    for (const t of answer.tried ?? []) log(`  tried: ${t}`)
    summary(`No card: ${answer.skip}`)
    break
  }
  const c = answer.card
  log(`card ${c.id}: ${c.name} (${c.role}): ${c.quote}`)
  const photo = await findPhoto({ name: c.name, nameEn: c.nameEn, lang: c.lang })
  if (photo) {
    log(`${c.id}: photo ${photo.file} (${photo.licence}, ${photo.qid})`)
    card = { ...c, qid: photo.qid }
  } else if (ALLOW_NO_PHOTO) {
    log(`${c.id}: no reusable photo; going without one (QUOTE_CARDS_ALLOW_NO_PHOTO)`)
    card = c
  } else {
    log(`${c.id}: no real, licensed photo of ${c.name}: card given back, trying the next statement`)
    summary(`Skipped (no photo): ${c.name}`)
    if (!TEST) await site('/api/quotes/release', { method: 'POST', body: JSON.stringify({ id: c.id, reason: `no photo of ${c.nameEn || c.name}` }) }).catch((err) => log(`give back failed: ${err.message}`))
  }
}

if (card) {
  mkdirSync('out', { recursive: true })
  writeFileSync('out-card.json', JSON.stringify(card, null, 2))
  out('has_card', 'true')
} else {
  out('has_card', 'false')
}
