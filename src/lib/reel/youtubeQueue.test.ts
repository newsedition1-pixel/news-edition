import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanTitle, mayStart, parseReelRequest, parseState, publishAtFor, reelDescription, reelKey, reelTopicDescription, REEL_SECTIONS } from './youtubeQueue'

const now = new Date('2026-12-24T06:00:00Z') // 11:30 IST

test('parseReelRequest: slug and Drive file id are required and checked', () => {
  const ok = parseReelRequest(new URLSearchParams({ slug: 'Gold-Price-Hits-Record', file: '1AbC_def-GHIjklMNOpqrSTuv', title: 'Gold hits a record | NewsEdition', at: '2026-12-24T19:00:00+05:30' }), now)
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.value.slug, 'gold-price-hits-record')
    assert.equal(ok.value.publishAt, '2026-12-24T13:30:00Z')
    assert.equal(ok.value.title, 'Gold hits a record | NewsEdition')
  }
  assert.equal(parseReelRequest(new URLSearchParams({ slug: '../etc', file: '1AbC_def-GHIjklMNOpqrSTuv' }), now).ok, false)
  assert.equal(parseReelRequest(new URLSearchParams({ slug: 'a-story', file: 'short' }), now).ok, false)
  assert.equal(parseReelRequest(new URLSearchParams({ slug: 'a-story', file: 'https://evil.example/x.mp4' }), now).ok, false)
})

test('publishAtFor: only a slot 15 minutes to 48 hours ahead is scheduled', () => {
  assert.equal(publishAtFor('2026-12-24T11:40:00+05:30', now), '') // 10 min ahead: at once
  assert.equal(publishAtFor('2026-12-24T11:00:00+05:30', now), '') // past
  assert.equal(publishAtFor('2026-12-27T11:00:00+05:30', now), '') // too far
  assert.equal(publishAtFor('2026-12-24T15:00:00+05:30', now), '2026-12-24T09:30:00Z')
  assert.equal(publishAtFor('tomorrow', now), '')
  assert.equal(publishAtFor('2026-12-24T15:00:00', now), '') // no zone
})

test('cleanTitle: one plain line, no links or angle brackets, at most 100 characters', () => {
  assert.equal(cleanTitle('  Rupee <falls>\n to 90  '), 'Rupee falls to 90')
  assert.equal(cleanTitle('See https://x.com now'), '')
  assert.ok(cleanTitle('word '.repeat(40)).length <= 100)
})

test('reelDescription carries the article link and the AI note', () => {
  const d = reelDescription('Gold hits a record', 'gold-hits-a-record')
  assert.match(d, /https:\/\/newsedition\.in\/article\/gold-hits-a-record/)
  assert.match(d, /AI text-to-speech/)
})

test('mayStart: one upload per story, a failed run may start again', () => {
  assert.equal(mayStart(null), true)
  assert.equal(mayStart({ state: 'started', file: 'x', at: '' }), false)
  assert.equal(mayStart({ state: 'uploaded', file: 'x', at: '', videoId: 'v' }), false)
  assert.equal(mayStart({ state: 'failed', file: 'x', at: '' }), true)
  assert.equal(parseState('nope'), null)
})

test('reelKey fits the 100-character settings key', () => {
  assert.equal(reelKey('a-story'), 'reelYt:a-story')
  assert.ok(reelKey('x'.repeat(200)).length <= 100)
})

test('parseHindiTitle: a Hindi title that keeps every number, else null', async () => {
  const { parseHindiTitle, HAS_HINDI } = await import('./youtubeQueue')
  const head = 'Rupee gains 14 paise to 92.24 against US dollar'
  assert.equal(parseHindiTitle(JSON.stringify({ title: 'रुपया 14 पैसे मजबूत होकर 92.24 पर पहुंचा' }), head), 'रुपया 14 पैसे मजबूत होकर 92.24 पर पहुंचा')
  assert.equal(parseHindiTitle(JSON.stringify({ title: 'रुपया डॉलर के मुकाबले मजबूत हुआ' }), head), null) // numbers dropped
  assert.equal(parseHindiTitle(JSON.stringify({ title: 'Rupee gains 14 paise to 92.24' }), head), null) // not Hindi
  assert.equal(parseHindiTitle('not json', head), null)
  assert.ok(!HAS_HINDI.test(head))
})

test('parseReelRequest: social=1 needs a caption and carries it cleaned', () => {
  const base = { slug: 'a-story', file: '1AbC_def-GHIjklMNOpqrSTuv' }
  const noCap = parseReelRequest(new URLSearchParams({ ...base, social: '1' }), now)
  assert.equal(noCap.ok, false)
  const ok = parseReelRequest(new URLSearchParams({ ...base, social: '1', caption: 'Gold hits a record\r\n\r\n\r\n• Price up 2%' }), now)
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.value.social, true)
    assert.equal(ok.value.caption, 'Gold hits a record\n\n• Price up 2%')
  }
  const plain = parseReelRequest(new URLSearchParams(base), now)
  assert.equal(plain.ok && plain.value.social, false)
})

test('parseReelRequest: topic=1 needs a topic- slug and a title, and keeps only a known section', () => {
  const base = { file: '1AbC_def-GHIjklMNOpqrSTuv', topic: '1' }
  const ok = parseReelRequest(new URLSearchParams({ ...base, slug: 'topic-new-rules-from-1-jan-2027', title: 'New money rules from 1 Jan 2027', section: 'business' }), now)
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.value.topic, true)
    assert.equal(ok.value.section, 'business')
  }
  // an unknown section (or a path, or a link) falls back to the home page
  for (const section of ['evil', '../admin', 'https://evil.example', 'Business ']) {
    const r = parseReelRequest(new URLSearchParams({ ...base, slug: 'topic-a-story', title: 'A story', section }), now)
    assert.equal(r.ok && r.value.section, '')
  }
  // not a topic slug, or no title: refused
  assert.equal(parseReelRequest(new URLSearchParams({ ...base, slug: 'an-article-slug', title: 'A story' }), now).ok, false)
  assert.equal(parseReelRequest(new URLSearchParams({ ...base, slug: 'topic-a-story' }), now).ok, false)
  // without topic=1 nothing changes: topic is false and the section is ignored
  const plain = parseReelRequest(new URLSearchParams({ slug: 'topic-a-story', file: base.file, section: 'business' }), now)
  assert.equal(plain.ok && plain.value.topic, false)
  assert.equal(plain.ok && plain.value.section, '')
})

test('parseReelRequest: test=1 needs social=1', () => {
  const base = { slug: 'a-story', file: '1AbC_def-GHIjklMNOpqrSTuv', test: '1' }
  assert.equal(parseReelRequest(new URLSearchParams(base), now).ok, false)
  const ok = parseReelRequest(new URLSearchParams({ ...base, social: '1', caption: 'Gold hits a record\n\n• Price up 2%' }), now)
  assert.equal(ok.ok && ok.value.test, true)
  const live = parseReelRequest(new URLSearchParams({ slug: 'a-story', file: base.file }), now)
  assert.equal(live.ok && live.value.test, false)
})

test('reelTopicDescription points to a section or the home page, never to an article, and keeps the AI note', () => {
  const d = reelTopicDescription('New money rules from 1 Jan 2027', 'business')
  assert.match(d, /More news: https:\/\/newsedition\.in\/business\n/)
  assert.doesNotMatch(d, /\/article\//)
  assert.match(d, /prepared with the help of AI tools/)
  assert.match(d, /AI text-to-speech/)
  assert.match(reelTopicDescription('X', ''), /More news: https:\/\/newsedition\.in\n/)
  assert.match(reelTopicDescription('X', 'not-a-section'), /More news: https:\/\/newsedition\.in\n/)
  assert.ok(REEL_SECTIONS.includes('sports'))
})

test('socialSlot: a slot more than 2 h 50 min ahead becomes now + 40 min (rounded to 5 min) with social=1 only', () => {
  const base = { slug: 'a-story', file: '1AbC_def-GHIjklMNOpqrSTuv', caption: 'Gold hits a record high today' }
  // now = 11:30 IST; tomorrow 08:00 IST is 20.5 h ahead
  const far = parseReelRequest(new URLSearchParams({ ...base, social: '1', at: '2026-12-25T08:00:00+05:30' }), now)
  assert.equal(far.ok && far.value.publishAt, '2026-12-24T06:40:00Z')
  const near = parseReelRequest(new URLSearchParams({ ...base, social: '1', at: '2026-12-24T13:00:00+05:30' }), now)
  assert.equal(near.ok && near.value.publishAt, '2026-12-24T07:30:00Z')
  const yt = parseReelRequest(new URLSearchParams({ ...base, at: '2026-12-25T08:00:00+05:30' }), now)
  assert.equal(yt.ok && yt.value.publishAt, '2026-12-25T02:30:00Z')
})
