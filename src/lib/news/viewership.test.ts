import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appetiteFromViews, rankCandidates, trendPoints, viewershipScore, OVERDUE_BONUS, REPEAT_PENALTY } from './viewership'
import type { Story } from './cluster'

const NOW = Date.parse('2026-12-22T12:00:00Z')
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString()

function story(title: string, opts: { publishers?: number; trend?: string | null; traffic?: number; geos?: string[]; age?: number } = {}): Story {
  const n = opts.publishers ?? 1
  const items = Array.from({ length: n }, (_, i) => ({
    title,
    link: `https://example${i}.com/${encodeURIComponent(title)}`,
    summary: '',
    publishedAt: minsAgo((opts.age ?? 20) + i),
    publisherKey: `p${i}`,
    publisherName: `P${i}`,
  }))
  return {
    id: title,
    lead: items[0],
    items,
    publishers: items.map((i) => ({ key: i.publisherKey, name: i.publisherName, url: i.link, title })),
    publisherCount: n,
    score: 0,
    trendMatch: opts.trend ?? null,
    trendTraffic: opts.traffic ?? 0,
    trendGeos: opts.geos ?? [],
    isExplainer: false,
    newestAt: items[0].publishedAt,
  }
}

test('trendPoints grows with search volume and is capped', () => {
  assert.equal(trendPoints(null, 500000), 0)
  assert.equal(trendPoints('ind vs aus', 0), 10)
  assert.equal(trendPoints('ind vs aus', 1000), 10)
  assert.equal(trendPoints('ind vs aus', 100000), 20)
  assert.equal(trendPoints('ind vs aus', 50_000_000), 25)
  assert.equal(trendPoints('ind vs aus', 1000, ['IN', 'GB']), 15)
  assert.equal(trendPoints('ind vs aus', 1000, ['IN', 'GB', 'AU', 'US']), 20) // extra countries capped at +10
})

test('a world story with no India angle is not marked down for the global site', () => {
  const foreign = story('Small town mayor in Ohio resigns after council vote', { publishers: 1 })
  const v = viewershipScore({ story: foreign, slug: 'world', now: NOW })
  assert.ok(v.reasons.some((r) => r.startsWith('global readers')))
})

test('appetiteFromViews stays at 1 until there is enough data, then scales within bounds', () => {
  assert.deepEqual(appetiteFromViews([{ slug: 'sports', articles: 10, views: 100 }, { slug: 'world', articles: 10, views: 50 }]), { sports: 1, world: 1 })
  const a = appetiteFromViews([
    { slug: 'sports', articles: 10, views: 4000 },
    { slug: 'world', articles: 10, views: 500 },
    { slug: 'business', articles: 2, views: 900 },
  ])
  assert.equal(a.sports, 1.5) // 400 per article against a site average of 245 → capped at 1.5
  assert.equal(a.world, 0.7) // 50/article → floored at 0.7
  assert.equal(a.business, 1) // too few articles to judge
})

test('a story India is searching for outranks a small one, and the guards apply', () => {
  const big = story('Supreme Court strikes down law, Centre to review verdict nationwide', { publishers: 4, trend: 'supreme court', traffic: 200000 })
  const small = story('Local shop owner in village wins award at district fair', { publishers: 1 })
  const vb = viewershipScore({ story: big, slug: 'india', now: NOW })
  const vs = viewershipScore({ story: small, slug: 'state', now: NOW })
  assert.ok(vb.score > vs.score + 20, `${vb.score} vs ${vs.score}`)
  assert.ok(vb.reasons.some((r) => r.includes('searched')))
  const overdue = viewershipScore({ story: small, slug: 'state', now: NOW, overdue: true })
  assert.equal(overdue.score, vs.score + OVERDUE_BONUS)
  const repeat = viewershipScore({ story: small, slug: 'state', now: NOW, lastCategory: true })
  assert.equal(repeat.score, vs.score - REPEAT_PENALTY)
})

test('rankCandidates orders by expected readers, offers an overdue category, and skips unusable ones', () => {
  const trending = story('India vs Australia: Kohli hits century as India win series', { publishers: 3, trend: 'india vs australia', traffic: 500000 })
  const minor = story('Film actor attends trailer launch event in city hotel', { publishers: 1 })
  const orphan = story('Something filed under a category without an author', { publishers: 5 })
  const slugOf = new Map<Story, string>([[trending, 'sports'], [minor, 'entertainment'], [orphan, 'nowhere']])
  const ranked = rankCandidates({
    stories: [minor, trending, orphan],
    slugOf,
    alternatives: new Map([[minor, ['state']]]),
    usable: new Set(['sports', 'entertainment', 'state']),
    overdue: new Set(['state']),
    appetite: {},
    lastSlug: null,
    now: NOW,
  })
  assert.equal(ranked.length, 2)
  assert.equal(ranked[0].story, trending)
  assert.equal(ranked[1].slug, 'state') // the overdue category scores higher for the minor story than its own
})

test('rankCandidates does not borrow a story for an overdue category that has fresh stories of its own', () => {
  const raid = story('Israel raids West Bank refugee camp, dismantles settler outpost', { publishers: 2 })
  const markets = story('Sensex closes flat as investors await inflation data', { publishers: 1 })
  const ranked = rankCandidates({
    stories: [raid, markets],
    slugOf: new Map<Story, string>([[raid, 'world'], [markets, 'business']]),
    alternatives: new Map([[raid, ['business']]]),
    usable: new Set(['world', 'business']),
    overdue: new Set(['business']),
    appetite: {},
    lastSlug: null,
    now: NOW,
  })
  assert.equal(ranked.find((c) => c.story === raid)?.slug, 'world')
})
