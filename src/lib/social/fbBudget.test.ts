import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FB_QUESTION, fbCaps, fbDecide, fbGapMs, fbQuiet, parseFbBudget, withFbQuestion } from './fbBudget'

// 25 Dec 2026, 11:00 IST
const NOON = new Date('2026-12-25T05:30:00Z')

test('caps per kind, counted per IST day', () => {
  let state = null
  for (let i = 0; i < 4; i++) {
    const d = fbDecide(state, 'article', new Date(NOON.getTime() + i * 60 * 60_000))
    assert.equal(d.ok, true, `article ${i + 1}`)
    state = d.next
  }
  const fifth = fbDecide(state, 'article', new Date(NOON.getTime() + 5 * 60 * 60_000))
  assert.equal(fifth.ok, false)
  assert.match(fifth.reason, /4 article posts today/)
  // Another kind has its own count.
  assert.equal(fbDecide(state, 'quote', new Date(NOON.getTime() + 5 * 60 * 60_000)).ok, true)
  // The next IST day starts again (26 Dec 10:00 IST).
  assert.equal(fbDecide(state, 'article', new Date('2026-12-26T04:30:00Z')).ok, true)
})

test('quiet hours and the gap; breaking ignores the gap only', () => {
  assert.equal(fbDecide(null, 'article', new Date('2026-12-24T22:00:00Z')).ok, false, '3:30 AM IST')
  assert.equal(fbDecide(null, 'breaking', new Date('2026-12-24T22:00:00Z')).ok, false, 'breaking is quiet at night too')
  const first = fbDecide(null, 'quote', NOON)
  const soon = new Date(NOON.getTime() + 10 * 60_000)
  assert.equal(fbDecide(first.next, 'article', soon).ok, false)
  assert.equal(fbDecide(first.next, 'breaking', soon).ok, true)
  assert.equal(fbDecide(first.next, 'article', new Date(NOON.getTime() + 41 * 60_000)).ok, true)
  assert.equal(fbDecide(null, 'article', new Date('2026-12-24T22:00:00Z'), { quiet: null }).ok, true)
})

test('settings parse safely', () => {
  assert.deepEqual(fbCaps('article=2, quote=8,bad=3,breaking=x'), { article: 2, quote: 8, breaking: 5 })
  assert.deepEqual(fbCaps(undefined), { article: 4, quote: 5, breaking: 5 })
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
