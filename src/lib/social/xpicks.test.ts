import test from 'node:test'
import assert from 'node:assert/strict'
import type { StoryItem } from '@/lib/news/cluster'
import { earlierCoverage } from './xflash'
import { PICKS_ALERT_CAP, picksAlertCap, picksOn, picksTrend, picksViralLane } from './xpicks'

const NOW = Date.parse('2026-12-31T14:00:00Z')
const items = (minutesAgo: number[]) =>
  minutesAgo.map((m, i) => ({ title: 't', summary: '', link: `https://e.x/${i}`, publisherKey: `p${i}`, publisherName: `P${i}`, publishedAt: new Date(NOW - m * 60_000).toISOString() }) as StoryItem)

test('on by default, one switch undoes it', () => {
  assert.equal(picksOn({}), true)
  assert.equal(picksOn({ X_PICKS: ' OFF ' }), false)
})

test('ordinary alerts: 8 a day, never more than the usual limit, a number set by hand wins', () => {
  assert.equal(picksAlertCap(12, {}), PICKS_ALERT_CAP)
  assert.equal(picksAlertCap(5, {}), 5)
  assert.equal(picksAlertCap(15, { X_ORIGINAL_ALERT_CAP: '15' }), 15)
  assert.equal(picksAlertCap(12, { X_ORIGINAL_ALERT_CAP: 'many' }), PICKS_ALERT_CAP)
  assert.equal(picksAlertCap(12, { X_PICKS: 'off' }), 12)
})

test('a trend match gives no points while the picks are on', () => {
  const story = { trendMatch: 'ஊழியர்', trendGeos: ['IN'], trendTraffic: 500 }
  assert.deepEqual(picksTrend(story, true), { points: 0, reason: null })
  assert.equal(picksTrend(story, false).points, 20)
})

test('the viral lane needs 3 publishers within 30 minutes, a trend alone is not enough', () => {
  const quick = { items: items([20, 15, 5]) }
  const trendOnly = { items: items([10]) }
  assert.deepEqual(picksViralLane([quick, trendOnly], true), [quick])
  assert.deepEqual(picksViralLane([quick, trendOnly], false), [quick, trendOnly])
})

test('the second story of a run is measured against the line the first one posted', () => {
  const sent = { titles: ["Pranav V stuns Carlsen in Doha", "BREAKING: India's Pranav V won the World Rapid Championship, ending Magnus Carlsen's reign as champion."], at: new Date(NOW).toISOString() }
  assert.equal(earlierCoverage(['Pranav V wins World Rapid Chess Championship'], [sent], NOW), sent)
  assert.equal(earlierCoverage(['Fire at Surat textile factory kills four'], [sent], NOW), null)
})
