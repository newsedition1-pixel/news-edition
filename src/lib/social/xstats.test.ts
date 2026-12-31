import test from 'node:test'
import assert from 'node:assert/strict'
import { addDay, addWeek, kindOf, parseAccount, parsePosts, parseStats, statsDue, statsLine, statsOn, STATS_RETRY_MS, STATS_WEEK_MS, weekOf, type XStats } from './xstats'

const NOW = new Date('2027-01-02T06:00:00Z')
const day = (d: string) => ({ day: d, followers: 2482, verifiedFollowers: 140, subscription: 'Premium' })
const week = (at: string) => ({ at, posts: 0, views: 0, kinds: [], top: [] })

test('the switch and a broken setting', () => {
  assert.equal(statsOn(undefined), true)
  assert.equal(statsOn('off'), false)
  assert.deepEqual(parseStats(null), { days: [], weeks: [] })
  assert.deepEqual(parseStats('{oops'), { days: [], weeks: [] })
  assert.deepEqual(parseStats('null'), { days: [], weeks: [] })
})

test('the account is read once a day, the posts once a week, a failure waits', () => {
  assert.deepEqual(statsDue({ days: [], weeks: [] }, NOW), { account: true, posts: true })
  const fresh: XStats = { days: [day('2027-01-02')], weeks: [week(new Date(NOW.getTime() - STATS_WEEK_MS + 1000).toISOString())] }
  assert.deepEqual(statsDue(fresh, NOW), { account: false, posts: false })
  const old: XStats = { days: [day('2027-01-01')], weeks: [week(new Date(NOW.getTime() - STATS_WEEK_MS).toISOString())] }
  assert.deepEqual(statsDue(old, NOW), { account: true, posts: true })
  const failed: XStats = { ...old, error: 'X 402', triedAt: new Date(NOW.getTime() - STATS_RETRY_MS + 1000).toISOString() }
  assert.deepEqual(statsDue(failed, NOW), { account: false, posts: false })
  assert.equal(statsDue({ ...failed, triedAt: new Date(NOW.getTime() - STATS_RETRY_MS).toISOString() }, NOW).account, true)
})

test('the account, with and without the verified count', () => {
  const full = parseAccount({ data: { public_metrics: { followers_count: 2482 }, verified_followers_count: 140, subscription_type: 'Premium' } }, NOW)
  assert.deepEqual(full, day('2027-01-02'))
  const bare = parseAccount({ data: { public_metrics: { followers_count: 10 } } }, NOW)
  assert.equal(bare?.verifiedFollowers, null)
  assert.equal(parseAccount({}, NOW), null)
})

test('posts by kind, best first', () => {
  assert.equal(kindOf('BREAKING: x', ['https://x.com/a/status/1/photo/1']), 'breaking')
  assert.equal(kindOf('ब्रेकिंग: x', []), 'breaking')
  assert.equal(kindOf('clip', ['https://x.com/a/status/1/video/1']), 'video')
  assert.equal(kindOf('story', ['https://newsedition.in/article/a?utm_source=x']), 'article')
  assert.equal(kindOf('my own view', []), 'other')
  const { posts, next } = parsePosts({
    data: [
      { id: '1', text: 'BREAKING: a', created_at: 'c', public_metrics: { impression_count: 60 } },
      { id: '2', text: 'BREAKING: b', created_at: 'c', public_metrics: { impression_count: 40 } },
      { id: '3', text: 'my view', created_at: 'c', public_metrics: { impression_count: 400 } },
      { text: 'no id' },
    ],
    meta: { next_token: 'n' },
  })
  assert.equal(posts.length, 3)
  assert.equal(next, 'n')
  const w = weekOf(posts, NOW)
  assert.equal(w.views, 500)
  assert.deepEqual(w.kinds, [{ kind: 'other', posts: 1, views: 400 }, { kind: 'breaking', posts: 2, views: 100 }])
  assert.equal(w.top[0].id, '3')
})

test('the log line and the history', () => {
  let s: XStats = { days: [], weeks: [] }
  assert.equal(statsLine(s), 'account not read')
  s = addDay(addDay(s, day('2027-01-02')), { ...day('2027-01-02'), followers: 2490 })
  assert.equal(s.days.length, 1)
  s = addWeek(s, weekOf([{ id: '1', text: 't', createdAt: 'c', views: 50, kind: 'breaking' }], NOW))
  assert.equal(statsLine(s), 'followers=2490 verified=140/500 plan=Premium; week to 2027-01-02: 1 posts, 50 views (breaking 1x50)')
})
