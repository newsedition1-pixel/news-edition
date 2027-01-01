import test from 'node:test'
import assert from 'node:assert/strict'
import { QUOTE_TITLE, QUOTE_SHORT_CTA, hasArticleUpload, lastQuoteShortAt, quotaDayStart, quoteShortDescription, quoteShortTags, quoteShortWait, quoteShortsToday, syntheticFromEnv, uploadMeta, youtubePick } from './youtube.mjs'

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

test('uploadMeta: publishAt uploads private and schedules; text and audio language can differ', () => {
  const m = uploadMeta({ title: 'Gold hits a record | NewsEdition', description: 'x', lang: 'hi', textLang: 'en', privacy: 'public', publishAt: '2026-12-24T13:30:00Z' })
  assert.equal(m.status.privacyStatus, 'private')
  assert.equal(m.status.publishAt, '2026-12-24T13:30:00Z')
  assert.equal(m.snippet.defaultLanguage, 'en')
  assert.equal(m.snippet.defaultAudioLanguage, 'hi')
  const now = uploadMeta({ title: 't', description: 'd', lang: 'hi', privacy: 'public' })
  assert.equal(now.status.privacyStatus, 'public')
  assert.equal('publishAt' in now.status, false)
  assert.equal(now.snippet.defaultLanguage, 'hi')
})

test('hasArticleUpload: matches the exact article link only', () => {
  const items = [{ snippet: { description: 'Read the full story: https://newsedition.in/article/gold-hits-a-record\nmore' } }]
  assert.equal(hasArticleUpload(items, 'gold-hits-a-record'), true)
  assert.equal(hasArticleUpload(items, 'gold-hits'), false)
  assert.equal(hasArticleUpload([], 'gold-hits-a-record'), false)
})

test('quoteShortTitle: short quotes whole, long ones cut at a word inside the quotation marks', async () => {
  const { quoteShortTitle, QUOTE_TITLE } = await import('./youtube.mjs')
  assert.equal(quoteShortTitle('इमरान मसूद', 'मैं वफादार सिपाही हूं'), 'इमरान मसूद: “मैं वफादार सिपाही हूं” #Shorts')
  const long = quoteShortTitle('मोहन यादव', 'ग्वालियर की धरती से विकास के एक नए केंद्र, रोजगार की नई संभावनाओं और निवेश के नए अवसरों की शुरुआत हो रही है और यह प्रदेश के लिए बड़ा दिन है')
  assert.ok(long.length <= 100)
  assert.ok(long.endsWith('…” #Shorts'))
  assert.ok(QUOTE_TITLE.test(long))
  assert.ok(!/\s…/.test(long))
})

test('quoteShortWait: the tuner limit, the variable ceiling and the gap between statement Shorts', () => {
  const now = Date.parse('2026-12-25T10:00:00Z')
  assert.equal(quoteShortWait({ done: 2, lastAt: now - 200 * 60_000, perDay: 6, gapMin: 160, cap: 20, now }), null)
  assert.match(quoteShortWait({ done: 6, lastAt: null, perDay: 6, gapMin: 160, cap: 20, now }), /limit 6/)
  assert.match(quoteShortWait({ done: 3, lastAt: null, perDay: 6, gapMin: 160, cap: 3, now }), /limit 3/)
  assert.match(quoteShortWait({ done: 1, lastAt: now - 30 * 60_000, perDay: 6, gapMin: 160, cap: 20, now }), /30 min ago \(gap 160 min\)/)
  // A card from before the tuner set pacing: the variable ceiling alone, no gap.
  assert.equal(quoteShortWait({ done: 5, lastAt: now - 60_000, perDay: undefined, gapMin: undefined, cap: 20, now }), null)
})

test('lastQuoteShortAt: newest statement Short only', () => {
  const items = [
    { snippet: { title: 'मोदी: “एक” #Shorts' }, contentDetails: { videoPublishedAt: '2026-12-25T05:55:35Z' } },
    { snippet: { title: 'कुम्भ की तैयारी #Shorts' }, contentDetails: { videoPublishedAt: '2026-12-25T07:00:00Z' } },
    { snippet: { title: 'अखिलेश यादव: “दो” #Shorts' }, contentDetails: { videoPublishedAt: '2026-12-25T07:41:05Z' } },
  ]
  assert.equal(lastQuoteShortAt(items), Date.parse('2026-12-25T07:41:05Z'))
  assert.equal(lastQuoteShortAt([items[1]]), null)
})

test('statement Short description, tags and synthetic label', () => {
  const caption = ['“मित्र वही है जो कमी बता दे”', '— अखिलेश यादव, सपा अध्यक्ष', '', 'ताज़ा खबरें: newsedition.in', '', '#NewsEdition #HindiNews', '', 'Photo: X, CC BY-SA 4.0'].join('\n')
  const d = quoteShortDescription(caption)
  const lines = d.split('\n')
  assert.equal(lines[3], QUOTE_SHORT_CTA[0])
  assert.equal(lines[5], 'ताज़ा खबरें: newsedition.in')
  assert.ok(d.endsWith('Photo: X, CC BY-SA 4.0'))
  assert.ok(quoteShortDescription('“एक”\n— नेता').includes(QUOTE_SHORT_CTA[1]))
  const tags = quoteShortTags({ name: 'अखिलेश यादव', nameEn: 'Akhilesh Yadav' })
  assert.ok(tags.includes('अखिलेश यादव') && tags.includes('Akhilesh Yadav') && tags.length <= 15)
  assert.equal(uploadMeta({ title: 't', description: 'd', lang: 'hi', privacy: 'public', synthetic: false }).status.containsSyntheticMedia, false)
  assert.equal(uploadMeta({ title: 't', description: 'd', lang: 'hi' }).status.containsSyntheticMedia, true)
})

test('REEL_SYNTHETIC: only "false" drops the YouTube AI label; unset or anything else keeps it (1 Jan 2027)', () => {
  assert.equal(syntheticFromEnv('false'), false)
  assert.equal(syntheticFromEnv(' FALSE '), false)
  assert.equal(syntheticFromEnv(''), true)
  assert.equal(syntheticFromEnv(undefined), true)
  assert.equal(syntheticFromEnv('true'), true)
  assert.equal(uploadMeta({ title: 't', description: 'd', lang: 'hi', synthetic: syntheticFromEnv('false') }).status.containsSyntheticMedia, false)
})
