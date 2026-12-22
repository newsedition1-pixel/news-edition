#!/usr/bin/env node
/**
 * First step of a statement-card run, before anything is installed: asks the site for the next card and writes it to out-card.json,
 * with has_card=true in the step output. Runs every 15 minutes, so a run with no new statement ends here in seconds.
 * Plain Node, no packages.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { site } from './site.mjs'

const TEST = process.env.QUOTE_CARDS_TEST === '1'
const log = (...a) => console.log('[quotes]', ...a)
const out = (k, v) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`)

const answer = await site(`/api/quotes/next${TEST ? '?test=1' : ''}`)
if (answer.skip) {
  log(`no card this run: ${answer.skip}`)
  for (const t of answer.tried ?? []) log(`  tried: ${t}`)
  process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `No card: ${answer.skip}\n`)
  out('has_card', 'false')
} else {
  mkdirSync('out', { recursive: true })
  writeFileSync('out-card.json', JSON.stringify(answer.card, null, 2))
  log(`card ${answer.card.id}: ${answer.card.name} (${answer.card.role}): ${answer.card.quote}`)
  out('has_card', 'true')
}
