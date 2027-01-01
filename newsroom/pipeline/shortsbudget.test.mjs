import test from 'node:test'
import assert from 'node:assert/strict'
import { RESERVE, SHORTS_PER_DAY_DEFAULT, shortKind, shortsPerDay, shortsToday, shortsWait } from './shortsbudget.mjs'

const at = (iso, title = 'a #Shorts') => ({ snippet: { title, publishedAt: iso } })
const NOON = Date.parse('2027-01-02T12:00:00+05:30')
const EVENING = Date.parse('2027-01-02T19:00:00+05:30')
const day = (n) => Array.from({ length: n }, () => at('2027-01-02T08:00:00+05:30'))

test('the limit: default, off and its range', () => {
  assert.equal(shortsPerDay(undefined), SHORTS_PER_DAY_DEFAULT)
  assert.equal(shortsPerDay(''), SHORTS_PER_DAY_DEFAULT)
  assert.equal(shortsPerDay('OFF'), null)
  assert.equal(shortsPerDay('14'), 14)
  assert.equal(shortsPerDay('0'), SHORTS_PER_DAY_DEFAULT)
  assert.equal(shortsPerDay('abc'), SHORTS_PER_DAY_DEFAULT)
})

test('only Shorts of the IST day count; a long video does not', () => {
  const items = [at('2027-01-01T18:40:00Z'), at('2027-01-01T18:20:00Z'), at('2027-01-02T03:00:00Z', 'UP बुलेटिन 2 जनवरी'), { snippet: {} }]
  assert.equal(shortsToday(items, NOON), 1) // 18:40 UTC is 12:10 AM IST on the 2nd, 18:20 UTC still the 1st
  const viaDesc = { snippet: { title: 'बड़ी खबर', description: '#HindiNews #Shorts', publishedAt: '2027-01-02T03:00:00Z' } }
  assert.equal(shortsToday([viaDesc], NOON), 1)
})

test('clips and statements share the limit, with places kept for the evening', () => {
  const open = SHORTS_PER_DAY_DEFAULT - RESERVE
  for (const kind of ['clip', 'statement']) {
    assert.equal(shortsWait({ kind, items: day(open - 1), now: NOON, env: {} }), null)
    assert.match(shortsWait({ kind, items: day(open), now: NOON, env: {} }), /kept for the evening/)
    assert.equal(shortsWait({ kind, items: day(open), now: EVENING, env: {} }), null)
    assert.match(shortsWait({ kind, items: day(SHORTS_PER_DAY_DEFAULT), now: EVENING, env: {} }), /limit 10/)
    assert.equal(shortsWait({ kind, items: day(30), now: EVENING, env: { YT_SHORTS_PER_DAY: 'off' } }), null)
  }
})

test('breaking clips and packages always go', () => {
  for (const kind of ['breaking', 'package']) assert.equal(shortsWait({ kind, items: day(40), now: NOON, env: {} }), null)
})

test('text-card Reels stay off YouTube unless switched on, and then count', () => {
  assert.match(shortsWait({ kind: 'text', items: [], now: NOON, env: {} }), /do not go to YouTube/)
  assert.equal(shortsWait({ kind: 'text', items: [], now: NOON, env: { YT_TEXT_REELS: 'on' } }), null)
  assert.match(shortsWait({ kind: 'text', items: day(12), now: NOON, env: { YT_TEXT_REELS: 'on' } }), /already/)
})

test('the kind comes from the slug', () => {
  assert.equal(shortKind('ians-pkg-2027-01-02-pair'), 'package')
  assert.equal(shortKind('ians-brk-abc'), 'breaking')
  assert.equal(shortKind('ians-202701021200'), 'clip')
  assert.equal(shortKind('topic-something'), 'text')
  assert.equal(shortKind('amit-shah-water-disputes'), 'text')
})
