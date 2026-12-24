import test from 'node:test'
import assert from 'node:assert/strict'
import { QUOTE_TITLE, quotaDayStart, quoteShortsToday, youtubePick } from './youtube.mjs'

test('quotaDayStart: the YouTube quota day starts at midnight Pacific (13:30 IST in winter)', () => {
  // 23 Dec 2026, 10:00 IST = 04:30 UTC: still the Pacific day of 22 Dec, which began 22 Dec 08:00 UTC.
  assert.equal(new Date(quotaDayStart(new Date('2026-12-23T04:30:00Z'))).toISOString(), '2026-12-22T08:00:00.000Z')
  // 23 Dec 2026, 14:00 IST = 08:30 UTC: the new Pacific day.
  assert.equal(new Date(quotaDayStart(new Date('2026-12-23T08:30:00Z'))).toISOString(), '2026-12-23T08:00:00.000Z')
  // Summer time: midnight PDT is 07:00 UTC.
  assert.equal(new Date(quotaDayStart(new Date('2026-07-10T12:00:00Z'))).toISOString(), '2026-07-10T07:00:00.000Z')
})

test('quoteShortsToday: counts only statement-card Shorts of this quota day', () => {
  const now = new Date('2026-12-23T12:00:00Z')
  const item = (title, at) => ({ snippet: { title, publishedAt: at }, contentDetails: { videoPublishedAt: at } })
  const items = [
    item('अखिलेश यादव: “जनता जवाब देगी” #Shorts', '2026-12-23T10:00:00Z'),
    item('योगी आदित्यनाथ: “काम बोलता है” #Shorts', '2026-12-23T09:00:00Z'),
    item('ओलंपिक मेडल के बाद सरबजोत की वापसी #Shorts', '2026-12-23T09:30:00Z'),
    item('मायावती: “पुराना बयान” #Shorts', '2026-12-23T07:00:00Z'), // previous quota day
  ]
  assert.equal(quoteShortsToday(items, now), 2)
  assert.ok(QUOTE_TITLE.test('Name: “words” #Shorts'))
  assert.ok(!QUOTE_TITLE.test('Why in the news: India-EU FTA signed'))
  assert.ok(QUOTE_TITLE.test('Name: “a quote cut at ninety-two characters #Shorts'), 'a cut title still counts')
})

test('youtubePick: one YouTube upload per story, the Short unless the video is asked for', () => {
  assert.equal(youtubePick(undefined, 2), 'short')
  assert.equal(youtubePick('', 1), 'short')
  assert.equal(youtubePick('short', 3), 'short')
  assert.equal(youtubePick(' Long ', 2), 'long')
  // No Short rendered: the 16:9 video goes.
  assert.equal(youtubePick('short', 0), 'long')
})
