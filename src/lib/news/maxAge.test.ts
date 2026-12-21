import test from 'node:test'
import assert from 'node:assert/strict'
import type { Story, StoryItem } from './cluster'
import { freshStories, isWithinMaxAge, NEWS_MAX_AGE_DEFAULT_MIN, onlyFreshReports, parseMaxAgeMin, reportAgeMin, stillFresh } from './maxAge'

const NOW = Date.parse('2026-12-21T18:00:00Z')

function item(key: string, minutesAgo: number | null, summary = ''): StoryItem {
  return {
    title: `Story from ${key}`,
    link: `https://example.com/${key}`,
    summary,
    publishedAt: minutesAgo === null ? null : new Date(NOW - minutesAgo * 60_000).toISOString(),
    publisherKey: key,
    publisherName: key,
  }
}

function story(items: StoryItem[]): Story {
  return {
    id: items[0].title,
    lead: items[0],
    items,
    publishers: items.map((i) => ({ key: i.publisherKey, name: i.publisherName, url: i.link, title: i.title })),
    publisherCount: items.length,
    score: 10,
    trendMatch: null,
    isExplainer: false,
    newestAt: items.map((i) => i.publishedAt).filter((d): d is string => !!d).sort().pop() ?? null,
  }
}

test('parseMaxAgeMin: default 90, clamped to 30-360', () => {
  assert.equal(parseMaxAgeMin(undefined), NEWS_MAX_AGE_DEFAULT_MIN)
  assert.equal(parseMaxAgeMin(''), 90)
  assert.equal(parseMaxAgeMin('abc'), 90)
  assert.equal(parseMaxAgeMin('60'), 60)
  assert.equal(parseMaxAgeMin('5'), 30)
  assert.equal(parseMaxAgeMin('5000'), 360)
})

test('reportAgeMin: missing, unreadable and future times are not trusted', () => {
  assert.equal(reportAgeMin(null, NOW), null)
  assert.equal(reportAgeMin('not a date', NOW), null)
  assert.equal(reportAgeMin(new Date(NOW + 60 * 60_000).toISOString(), NOW), null) // an hour ahead: wrong time zone in the feed
  assert.equal(reportAgeMin(new Date(NOW + 5 * 60_000).toISOString(), NOW), 0) // small clock difference is fine
  assert.equal(reportAgeMin(new Date(NOW - 45 * 60_000).toISOString(), NOW), 45)
})

test('isWithinMaxAge: 90 minutes is the edge', () => {
  assert.equal(isWithinMaxAge(item('a', 89), NOW, 90), true)
  assert.equal(isWithinMaxAge(item('a', 90), NOW, 90), true)
  assert.equal(isWithinMaxAge(item('a', 91), NOW, 90), false)
  assert.equal(isWithinMaxAge(item('a', null), NOW, 90), false)
  assert.equal(isWithinMaxAge(item('a', 6 * 60), NOW, 90), false)
})

test('onlyFreshReports: old reports leave the story, lead and count follow', () => {
  const old = item('old', 300, 'a long summary from the old report that would otherwise be the lead')
  const fresh = item('fresh', 30, 'short')
  const s = story([old, fresh])
  const out = onlyFreshReports(s, NOW, 90)
  assert.ok(out)
  assert.deepEqual(out.items.map((i) => i.publisherKey), ['fresh'])
  assert.equal(out.lead.publisherKey, 'fresh')
  assert.equal(out.publisherCount, 1)
  assert.deepEqual(out.publishers.map((p) => p.key), ['fresh'])
  assert.equal(out.newestAt, fresh.publishedAt)
})

test('onlyFreshReports: a story with no fresh report, or no publish time, is dropped', () => {
  assert.equal(onlyFreshReports(story([item('a', 120), item('b', 600)]), NOW, 90), null)
  assert.equal(onlyFreshReports(story([item('a', null)]), NOW, 90), null)
})

test('onlyFreshReports: an all-fresh story is returned as is', () => {
  const s = story([item('a', 10), item('b', 40)])
  assert.equal(onlyFreshReports(s, NOW, 90), s)
})

test('freshStories keeps 5 minutes for writing and keeps the ranking order', () => {
  const a = story([item('a', 20)])
  const b = story([item('b', 87)]) // inside 90 but not inside 85: would be too old once written
  const c = story([item('c', 60)])
  const out = freshStories([a, b, c], NOW, 90)
  assert.deepEqual(out.map((s) => s.lead.publisherKey), ['a', 'c'])
})

test('stillFresh: every report must still be inside the limit when the article is ready', () => {
  assert.deepEqual(stillFresh(story([item('a', 30), item('b', 70)]), NOW, 90), { ok: true, oldestMin: 70 })
  assert.deepEqual(stillFresh(story([item('a', 30), item('b', 92)]), NOW, 90), { ok: false, oldestMin: 92 })
  assert.deepEqual(stillFresh(story([item('a', null)]), NOW, 90), { ok: false, oldestMin: null })
})
