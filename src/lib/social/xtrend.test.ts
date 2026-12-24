import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Story, StoryItem } from '@/lib/news/cluster'
import { quickSources, trendPoints, trendingInIndia, viralLaneCandidates, withViralSignals } from './xtrend'
import { parseViralRating, ratingPoints, viralAiPrompt } from './xviralAi'

const NOW = Date.parse('2026-12-24T14:00:00Z')

function story(title: string, minutesAgo: number[], opts: Partial<Story> = {}): Story {
  const items = minutesAgo.map((m, i) => ({ title, summary: '', link: `https://e.x/${i}`, publisherKey: `p${i}`, publisherName: `P${i}`, publishedAt: new Date(NOW - m * 60_000).toISOString() }) as unknown as StoryItem)
  return {
    id: title,
    lead: items[0],
    items,
    publishers: [],
    publisherCount: items.length,
    score: 0,
    trendMatch: null,
    isExplainer: false,
    newestAt: [...items].map((i) => i.publishedAt as string).sort().pop() ?? null,
    ...opts,
  }
}

test('trend points by search volume; abroad only counts less', () => {
  assert.equal(trendPoints({ trendMatch: null }).points, 0)
  assert.equal(trendPoints({ trendMatch: 'salman khan', trendGeos: ['IN'], trendTraffic: 200_000 }).points, 30)
  assert.equal(trendPoints({ trendMatch: 'salman khan', trendGeos: ['IN', 'US'], trendTraffic: 20_000 }).points, 25)
  assert.equal(trendPoints({ trendMatch: 'salman khan', trendTraffic: 500 }).points, 20)
  assert.equal(trendPoints({ trendMatch: 'taylor swift', trendGeos: ['US'], trendTraffic: 500_000 }).points, 10)
  assert.equal(trendingInIndia({ trendMatch: 'x', trendGeos: ['GB'] }), false)
})

test('quick sources: publishers within 30 minutes of the first report', () => {
  assert.equal(quickSources(story('a', [40, 30, 15])), 3)
  assert.equal(quickSources(story('a', [90, 30, 15])), 1)
  assert.equal(quickSources(story('a', [50, 30, 15])), 2)
})

test('viral lane: trending in India or 3 quick sources, fresh, not taken, not an explainer', () => {
  const trending = story('Salman Khan announces new film', [10], { trendMatch: 'salman khan', trendGeos: ['IN'] })
  const quick = story('Virat Kohli steps down as captain', [20, 15, 5])
  const quiet = story('Actor shares holiday photos', [10])
  const old = story('Old trending', [600], { trendMatch: 'x', trendGeos: ['IN'] })
  const explainer = story('Why gold is rising', [10], { trendMatch: 'gold rate', trendGeos: ['IN'], isExplainer: true })
  const taken = story('Taken story', [10], { trendMatch: 'y', trendGeos: ['IN'] })
  const out = viralLaneCandidates([trending, quick, quiet, old, explainer, taken], NOW, 1, 6, new Set(['Taken story']))
  assert.deepEqual(out.map((s) => s.id), ['Salman Khan announces new film', 'Virat Kohli steps down as captain'])
})

test('signals add to the score, capped at 100', () => {
  const s = withViralSignals({ score: 20, reasons: ['base'] }, { points: 25, reason: 'trending' }, { points: 16, rating: 8 })
  assert.equal(s.score, 61)
  assert.deepEqual(s.reasons, ['base', 'trending', 'AI viral rating 8/10 +16'])
  assert.equal(withViralSignals({ score: 90, reasons: [] }, { points: 30, reason: 't' }, { points: 20, rating: 9 }).score, 100)
})

test('AI rating: parsed safely, points by rating', () => {
  assert.equal(parseViralRating('{"rating": 8}'), 8)
  assert.equal(parseViralRating('{"rating": "7"}'), 7)
  assert.equal(parseViralRating('{"rating": 14}'), null)
  assert.equal(parseViralRating('nope'), null)
  assert.equal(parseViralRating(null), null)
  assert.deepEqual([null, 3, 5, 6, 7, 8, 9, 10].map(ratingPoints), [0, 0, 4, 8, 12, 16, 20, 20])
  assert.match(viralAiPrompt({ titles: ['A'] })[1].content, /- A/)
})
