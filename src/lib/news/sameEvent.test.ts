import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSameEventUserPrompt, parseSameEventJson, repeatedArticle, sameEventCandidates, REPEAT_WINDOW_MS, type RecentOwn } from './sameEvent'

const NOW = Date.parse('2026-12-14T09:00:00Z')
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000)

// Our articles of 14 Dec 2026 (from the site's RSS feed).
const INDIGO: RecentOwn = {
  slug: 'indigo-outage-triggers-mass-flight-cancellations-and-chaos-at-airports',
  title: 'IndiGo outage triggers mass flight cancellations and chaos at airports',
  excerpt: 'A major IndiGo outage caused 281 flight cancellations and left passengers stranded at key airports, with many facing delays and limited assistance.',
  tags: ['IndiGo', 'flight cancellations'],
  createdAt: hoursAgo(2),
}
const CPI: RecentOwn = {
  slug: 'retail-inflation-reaches-617-in-november-as-food-prices-climb',
  title: 'Retail inflation reaches 6.17% in November as food prices climb',
  excerpt: 'Retail inflation hit 6.17% in November, led by sharp increases in food prices like onions and sugar.',
  tags: ['inflation'],
  createdAt: hoursAgo(7),
}
const TANNERIES: RecentOwn = {
  slug: 'supreme-court-shuts-down-198-tanneries',
  title: 'Supreme Court shuts down 198 tanneries for Palar river pollution in Tamil Nadu',
  excerpt: 'The Supreme Court has told Tamil Nadu authorities to shut 198 tanneries.',
  tags: null,
  createdAt: hoursAgo(1),
}

test('the second IndiGo outage story finds the first one as a candidate (14 Dec 2026)', () => {
  const story = { titles: ['IndiGo cancels nearly 300 flights after Microsoft Azure outage', 'Microsoft Azure failure grounds IndiGo flights across India'] }
  assert.deepEqual(sameEventCandidates(story, [CPI, TANNERIES, INDIGO], NOW).map((c) => c.slug), [INDIGO.slug])
})

test('stories that share one word, or only generic words, are not candidates', () => {
  assert.deepEqual(sameEventCandidates({ titles: ['Air India flight diverted to Jaipur'] }, [INDIGO, TANNERIES], NOW), [])
  assert.deepEqual(sameEventCandidates({ titles: ['Government says India will grow'] }, [INDIGO, CPI], NOW), [])
})

test('articles older than 48 hours are not compared', () => {
  const old = { ...INDIGO, createdAt: hoursAgo(49) }
  assert.deepEqual(sameEventCandidates({ titles: ['IndiGo cancels nearly 300 flights after outage'] }, [old], NOW), [])
})

test('the wholesale inflation story reaches the model with the retail one, which decides', () => {
  const story = { titles: ['Wholesale inflation eases to 11.92% in November, food prices stay high'] }
  const candidates = sameEventCandidates(story, [CPI, INDIGO], NOW)
  assert.deepEqual(candidates.map((c) => c.slug), [CPI.slug])
  const prompt = buildSameEventUserPrompt(story, candidates, NOW)
  assert.match(prompt, /1\. \(7 h ago\) Retail inflation/)
  // The model's "different" lets the story through.
  assert.equal(repeatedArticle(parseSameEventJson('{"verdict":"different","article":0,"reason":"two data releases"}', 1), candidates, NOW), null)
})

test('"same" is a repeat; "development" is a repeat only inside 12 hours', () => {
  const same = parseSameEventJson('{"verdict":"same","article":1,"reason":"same outage"}', 1)
  assert.equal(repeatedArticle(same, [INDIGO], NOW)?.slug, INDIGO.slug)
  const dev = parseSameEventJson('{"verdict":"development","article":1,"reason":"toll rises"}', 1)
  assert.equal(repeatedArticle(dev, [INDIGO], NOW)?.slug, INDIGO.slug)
  const olderMine = { ...INDIGO, createdAt: new Date(NOW - REPEAT_WINDOW_MS - 60_000) }
  assert.equal(repeatedArticle(dev, [olderMine], NOW), null)
  assert.equal(repeatedArticle(same, [olderMine], NOW)?.slug, INDIGO.slug)
})

test('a malformed or unusable answer never blocks a story', () => {
  assert.equal(parseSameEventJson('not json', 1), null)
  assert.equal(parseSameEventJson('{"verdict":"maybe","article":1}', 1), null)
  assert.equal(parseSameEventJson('{"verdict":"same","article":4}', 1), null)
  assert.equal(parseSameEventJson('{"verdict":"same"}', 2), null)
  assert.equal(repeatedArticle(null, [INDIGO], NOW), null)
})
