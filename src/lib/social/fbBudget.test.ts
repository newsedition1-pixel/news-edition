import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FB_QUESTION, fbCaps, fbDecide, fbGapMs, fbQuiet, fbTotal, parseFbBudget, withFbQuestion } from './fbBudget'

// 25 Dec 2026, 11:00 IST
const NOON = new Date('2026-12-25T05:30:00Z')

test('caps per kind, counted per IST day', () => {
  let state = null
  for (let i = 0; i < 2; i++) {
    const d = fbDecide(state, 'reel', new Date(NOON.getTime() + i * 60 * 60_000))
    assert.equal(d.ok, true, `reel ${i + 1}`)
    state = d.next
  }
  const third = fbDecide(state, 'reel', new Date(NOON.getTime() + 5 * 60 * 60_000))
  assert.equal(third.ok, false)
  assert.match(third.reason, /2 reel posts today/)
  // Another kind has its own count.
  assert.equal(fbDecide(state, 'quote', new Date(NOON.getTime() + 5 * 60 * 60_000)).ok, true)
  // The next IST day starts again (26 Dec 10:00 IST).
  assert.equal(fbDecide(state, 'reel', new Date('2026-12-26T04:30:00Z')).ok, true)
})

test('ten items a day in all, whatever the kinds', () => {
  let state = null
  const caps = { article: 5, quote: 5, breaking: 5, reel: 5, video: 5, ians: 5, package: 5 }
  const kinds = ['reel', 'quote', 'article', 'video', 'breaking'] as const
  for (let i = 0; i < 10; i++) {
    const d = fbDecide(state, kinds[i % 5], new Date(NOON.getTime() + i * 45 * 60_000), { caps })
    assert.equal(d.ok, true, `item ${i + 1}`)
    state = d.next
  }
  const eleventh = fbDecide(state, 'breaking', new Date(NOON.getTime() + 10 * 45 * 60_000), { caps })
  assert.equal(eleventh.ok, false)
  assert.match(eleventh.reason, /10 posts today already/)
  assert.equal(fbDecide(state, 'breaking', new Date(NOON.getTime() + 10 * 45 * 60_000), { caps, total: 12 }).ok, true)
  // Default caps add up to the total.
  assert.equal(Object.entries(fbCaps(undefined)).filter(([k]) => k !== 'package').reduce((a, [, b]) => a + b, 0), 10)
})

test('quiet hours and the gap; breaking ignores the gap only', () => {
  assert.equal(fbDecide(null, 'article', new Date('2026-12-24T22:00:00Z')).ok, false, '3:30 AM IST')
  assert.equal(fbDecide(null, 'breaking', new Date('2026-12-24T22:00:00Z')).ok, false, 'breaking is quiet at night too')
  const first = fbDecide(null, 'quote', NOON)
  const soon = new Date(NOON.getTime() + 10 * 60_000)
  assert.equal(fbDecide(first.next, 'article', soon).ok, false)
  assert.equal(fbDecide(first.next, 'video', soon).ok, false)
  assert.equal(fbDecide(first.next, 'breaking', soon).ok, true)
  assert.equal(fbDecide(first.next, 'reel', soon).ok, true)
  assert.equal(fbDecide(first.next, 'article', new Date(NOON.getTime() + 41 * 60_000)).ok, true)
  assert.equal(fbDecide(null, 'article', new Date('2026-12-24T22:00:00Z'), { quiet: null }).ok, true)
})

test('settings parse safely', () => {
  assert.deepEqual(fbCaps('article=2, quote=8,bad=3,breaking=x,reel=6'), { article: 2, quote: 8, breaking: 2, reel: 6, video: 1, ians: 3, package: 5 })
  assert.deepEqual(fbCaps(undefined), { article: 1, quote: 1, breaking: 2, reel: 2, video: 1, ians: 3, package: 5 })
  assert.equal(fbTotal(undefined), 10)
  assert.equal(fbTotal('8'), 8)
  assert.equal(fbTotal('99'), 50)
  assert.equal(fbGapMs(undefined), 40 * 60_000)
  assert.equal(fbGapMs('15'), 15 * 60_000)
  assert.deepEqual(fbQuiet('23-6'), [23, 6])
  assert.equal(fbQuiet('off'), null)
  assert.deepEqual(fbQuiet('nonsense'), [0, 7])
  assert.equal(parseFbBudget('{bad'), null)
  assert.equal(parseFbBudget(null), null)
})

test('the question goes before the hashtags, once', () => {
  const cap = '“बयान”\n— नेता\n\nताज़ा खबरें: newsedition.in\n\n#NewsEdition #HindiNews\n\nफ़ोटो: X, Wikimedia Commons'
  const out = withFbQuestion(cap, FB_QUESTION.quote)
  assert.ok(out.indexOf(FB_QUESTION.quote) < out.indexOf('#NewsEdition'))
  assert.ok(out.endsWith('Wikimedia Commons'))
  assert.equal(withFbQuestion(out, FB_QUESTION.quote), out)
  assert.equal(withFbQuestion('खबर', FB_QUESTION.breaking), `खबर\n\n${FB_QUESTION.breaking}`)
})

test('IANS Reels: 3 a day, at least 150 minutes apart, outside the shared gap', () => {
  const t0 = new Date('2026-12-31T04:30:00Z') // 10:00 IST
  let d = fbDecide(null, 'ians', t0)
  assert.equal(d.ok, true)
  // An article 5 minutes later is held by the shared gap, but another IANS Reel an hour later by its own spacing.
  assert.equal(fbDecide(d.next, 'ians', new Date(t0.getTime() + 60 * 60_000)).ok, false)
  d = fbDecide(d.next, 'ians', new Date(t0.getTime() + 151 * 60_000))
  assert.equal(d.ok, true)
  d = fbDecide(d.next, 'ians', new Date(t0.getTime() + 302 * 60_000))
  assert.equal(d.ok, true)
  assert.match(fbDecide(d.next, 'ians', new Date(t0.getTime() + 460 * 60_000)).reason, /3 ians posts today/)
  assert.deepEqual(fbCaps('ians=5'), { article: 1, quote: 1, breaking: 2, reel: 2, video: 1, ians: 5, package: 5 })
})

test('a breaking IANS Reel skips only the gap between IANS Reels (30 Dec 2026 fast lane)', () => {
  const t0 = new Date('2026-12-30T08:00:00Z')
  const d = fbDecide(null, 'ians', t0)
  assert.equal(d.ok, true)
  const soon = new Date(t0.getTime() + 20 * 60_000)
  assert.equal(fbDecide(d.next, 'ians', soon).ok, false)
  const b = fbDecide(d.next, 'ians', soon, { skipIansGap: true })
  assert.equal(b.ok, true)
  // The IANS cap still holds.
  const c = fbDecide(b.next, 'ians', new Date(soon.getTime() + 60_000), { skipIansGap: true })
  assert.equal(c.ok, true)
  assert.match(fbDecide(c.next, 'ians', new Date(soon.getTime() + 120_000), { skipIansGap: true }).reason, /3 ians posts today/)
  // And the quiet hours too (1 AM IST).
  assert.equal(fbDecide(null, 'ians', new Date('2026-12-30T19:30:00Z'), { skipIansGap: true }).ok, false)
})

test('IANS news packages have their own 5 places (3 and the 2 Haryana ones), outside the total of 10 (1 Jan 2027)', () => {
  const t0 = new Date('2026-12-31T10:00:00Z')
  // A day where the 10 places and the IANS Reels' 3 are all used, as on 31 Dec 2026 by 9:30 PM.
  const full = { day: '2026-12-31', counts: { ians: 3, reel: 2, quote: 1, article: 1, breaking: 2, video: 1 }, lastAt: t0.toISOString(), lastIansAt: t0.toISOString() }
  assert.equal(fbDecide(full, 'ians', new Date(t0.getTime() + 300 * 60_000)).ok, false)
  let d = fbDecide(full, 'package', new Date(t0.getTime() + 5 * 60_000))
  assert.equal(d.ok, true)
  d = fbDecide(d.next, 'package', new Date(t0.getTime() + 10 * 60_000))
  d = fbDecide(d.next, 'package', new Date(t0.getTime() + 15 * 60_000))
  assert.equal(d.ok, true)
  d = fbDecide(d.next, 'package', new Date(t0.getTime() + 16 * 60_000))
  d = fbDecide(d.next, 'package', new Date(t0.getTime() + 17 * 60_000))
  assert.match(fbDecide(d.next, 'package', new Date(t0.getTime() + 20 * 60_000)).reason, /5 package posts today/)
  // Packages do not use up the other kinds' room.
  const p = fbDecide(null, 'package', t0)
  assert.equal(fbDecide(p.next, 'breaking', new Date(t0.getTime() + 60_000)).ok, true)
  // Quiet hours still hold.
  assert.equal(fbDecide(null, 'package', new Date('2026-12-30T19:30:00Z')).ok, false)
})
