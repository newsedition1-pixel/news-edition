import test from 'node:test'
import assert from 'node:assert/strict'
import { captionLang, IG_HANDLE, igArticleCap, igArticleSkip, igCaption, igNewsroomLangs, igPostersOn, igQuoteCap, igQuoteSkip } from './igPlan'

// 25 Dec 2026, 12:00 IST
const NOON = Date.parse('2026-12-25T06:30:00Z')
const iso = (msBefore: number) => new Date(NOON - msBefore).toISOString()
const H = 3_600_000

test('knobs: defaults and bounds', () => {
  assert.equal(igArticleCap(undefined), 3)
  assert.equal(igArticleCap(''), 3)
  assert.equal(igArticleCap('20'), 20)
  assert.equal(igArticleCap('0'), 0)
  assert.equal(igArticleCap('99'), 3)
  assert.equal(igQuoteCap(undefined), 6)
  assert.equal(igPostersOn(undefined), false)
  assert.equal(igPostersOn('on'), true)
  assert.deepEqual(igNewsroomLangs(undefined), ['hi'])
  assert.deepEqual(igNewsroomLangs('hi,en'), ['hi', 'en'])
  assert.deepEqual(igNewsroomLangs('xx'), ['hi'])
})

test('article photos: daily cap and gap', () => {
  const now = new Date(NOON)
  assert.equal(igArticleSkip([], now, 3, 3), null)
  assert.match(igArticleSkip([], now, 0, 3) ?? '', /off/)
  const one = [{ at: iso(1 * H), results: { instagram: { ok: true } } }]
  assert.match(igArticleSkip(one, now, 3, 3) ?? '', /hours/)
  const old = [{ at: iso(4 * H), results: { instagram: { ok: true } } }]
  assert.equal(igArticleSkip(old, now, 3, 3), null)
  const three = [4, 5, 5.5].map((h) => ({ at: iso(h * H), results: { instagram: { ok: true } } }))
  assert.match(igArticleSkip(three, now, 3, 3) ?? '', /limit of 3/)
  // Skipped and failed posts do not count.
  const failed = [{ at: iso(1 * H), results: { instagram: { ok: false } } }]
  assert.equal(igArticleSkip(failed, now, 3, 3), null)
})

test('statement cards: posters off, cap, gap, hours', () => {
  const opts = { cap: 6, gapMin: 90, posters: false }
  assert.match(igQuoteSkip([], 'c', 'instagram-image', NOON, opts) ?? '', /posters are off/)
  assert.equal(igQuoteSkip([], 'c', 'instagram-image', NOON, { ...opts, posters: true }), null)
  assert.equal(igQuoteSkip([], 'c', 'instagram-reel', NOON, opts), null)
  const recent = [{ id: 'a', at: iso(30 * 60_000), results: { 'instagram-reel': { ok: true } } }]
  assert.match(igQuoteSkip(recent, 'c', 'instagram-reel', NOON, opts) ?? '', /minutes/)
  // The card being posted does not block itself (a Reel finishing after processing).
  assert.equal(igQuoteSkip(recent, 'a', 'instagram-reel', NOON, opts), null)
  const six = [2, 3, 3.5, 4, 4.5, 5].map((h, i) => ({ id: `x${i}`, at: iso(h * H), results: { 'instagram-reel': { ok: true } } }))
  assert.match(igQuoteSkip(six, 'c', 'instagram-reel', NOON, opts) ?? '', /limit of 6/)
  const night = Date.parse('2026-12-25T17:00:00Z') // 10:30 PM IST
  assert.match(igQuoteSkip([], 'c', 'instagram-reel', night, opts) ?? '', /8 AM and 10 PM/)
})

test('caption: Hindi question and follow line go above the hashtags', () => {
  const c = '“चुनाव देश का भविष्य तय करेगा।”\n— अखिलेश यादव, सपा अध्यक्ष\n\nताज़ा खबरें: newsedition.in\n\n#NewsEdition #AkhileshYadav\n\nफ़ोटो: X, Wikimedia Commons'
  assert.equal(captionLang(c), 'hi')
  const out = igCaption(c)
  assert.ok(out.includes('कमेंट में बताइए'))
  assert.ok(out.includes(IG_HANDLE))
  assert.ok(out.indexOf(IG_HANDLE) < out.indexOf('#NewsEdition'))
  assert.ok(out.endsWith('Wikimedia Commons'))
  // Once only, and off when asked.
  assert.equal(igCaption(out), out)
  assert.equal(igCaption(c, 'off'), c)
})

test('caption: a question already asked is not asked again', () => {
  const c = 'लखनऊ में बड़ा फैसला\n\nआपकी क्या राय है? कमेंट में बताइए।\n\n#NewsEdition #HindiNews'
  const out = igCaption(c)
  assert.equal(out.split('कमेंट में').length, 2)
  assert.ok(out.includes(IG_HANDLE))
  assert.ok(out.endsWith('#NewsEdition #HindiNews'))
})

test('caption: English, and no hashtags', () => {
  const c = 'Delhi luxury home prices up 23% in 2026\n\nWe break down what is driving these trends.'
  assert.equal(captionLang(c), 'en')
  const out = igCaption(c)
  assert.ok(out.endsWith(`Follow ${IG_HANDLE} for more news like this.`))
  assert.ok(out.includes('Tell us in the comments'))
  assert.equal(igCaption('x'.repeat(2190)), 'x'.repeat(2190))
})
