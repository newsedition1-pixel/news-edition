import test from 'node:test'
import assert from 'node:assert/strict'
import type { Story, StoryItem } from './cluster'
import {
  STATEMENT_POINTS,
  STATEMENT_RULES,
  UP_DAILY_CAP_DEFAULT,
  UP_MAX_AGE_DEFAULT_MIN,
  isControversialStatement,
  isServiceStory,
  SERVICE_POINTS,
  SERVICE_RULES,
  parseUpDailyCap,
  parseUpMaxAgeMin,
  rankUpStories,
  upAllowedSoFar,
  upLaneBlocked,
  upStoryRules,
} from './upDesk'
import { freshStories } from './maxAge'
import { classifyStory, deskForSlug, UP_SLUG } from './desks'

const NOW = Date.parse('2026-12-23T08:00:00Z') // 1:30 PM IST

function item(title: string, key: string, minutesAgo: number): StoryItem {
  return { title, link: `https://example.com/${key}/${encodeURIComponent(title)}`, summary: '', publishedAt: new Date(NOW - minutesAgo * 60_000).toISOString(), publisherKey: key, publisherName: key }
}

function story(titles: string[], minutesAgo = 10, opts: Partial<Story> = {}): Story {
  const items = titles.map((t, i) => item(t, `p${i}`, minutesAgo + i))
  return {
    id: titles[0],
    lead: items[0],
    items,
    publishers: items.map((i) => ({ key: i.publisherKey, name: i.publisherName, url: i.link, title: i.title })),
    publisherCount: items.length,
    score: items.length * 3,
    trendMatch: null,
    isExplainer: false,
    newestAt: items[0].publishedAt,
    ...opts,
  }
}

test('owner 23 Dec 2026: Uttar Pradesh News goes out under Amit Gautam', () => {
  assert.equal(UP_SLUG, 'uttar-pradesh-news')
  assert.equal(deskForSlug(UP_SLUG)?.authorName, 'Amit Gautam')
})

test('settings: 40-minute window and 6 UP articles a day by default, kept inside their ranges', () => {
  assert.equal(parseUpMaxAgeMin(undefined), UP_MAX_AGE_DEFAULT_MIN)
  assert.equal(UP_MAX_AGE_DEFAULT_MIN, 40)
  assert.equal(parseUpMaxAgeMin('5'), 20)
  assert.equal(parseUpMaxAgeMin('500'), 90)
  assert.equal(parseUpMaxAgeMin('abc'), 40)
  assert.equal(parseUpDailyCap(undefined), UP_DAILY_CAP_DEFAULT)
  assert.equal(UP_DAILY_CAP_DEFAULT, 6)
  assert.equal(parseUpDailyCap('0'), 0)
  assert.equal(parseUpDailyCap('10'), 10)
  assert.equal(parseUpDailyCap('99'), UP_DAILY_CAP_DEFAULT)
  assert.equal(parseUpDailyCap('2.5'), UP_DAILY_CAP_DEFAULT)
})

test('the UP lane keeps its own budget, pace and 60-minute gap', () => {
  const now = new Date(NOW)
  assert.equal(upLaneBlocked({ now, cap: 6, publishedToday: 0, lastUpAt: null }), null)
  assert.match(upLaneBlocked({ now, cap: 0, publishedToday: 0, lastUpAt: null }) ?? '', /off/)
  assert.match(upLaneBlocked({ now, cap: 6, publishedToday: 6, lastUpAt: null }) ?? '', /cap reached/)
  assert.match(upLaneBlocked({ now, cap: 6, publishedToday: 1, lastUpAt: NOW - 30 * 60_000 }) ?? '', /60 minutes/)
  assert.equal(upLaneBlocked({ now, cap: 6, publishedToday: 1, lastUpAt: NOW - 61 * 60_000 }), null)
  // Just after midnight IST only the headroom is open; by 1:30 PM IST four of six are allowed.
  assert.equal(upAllowedSoFar(new Date('2026-12-22T18:35:00Z'), 6), 3)
  assert.equal(upAllowedSoFar(now, 6), 6)
  assert.equal(upAllowedSoFar(now, 0), 0)
})

test('only reports at most 40 minutes old reach the UP lane', () => {
  const fresh = story(['Lucknow: LDA seals 12 illegal buildings'], 20)
  const old = story(['Noida: Expressway traffic diverted for repairs'], 50)
  const picked = freshStories([fresh, old], NOW, 40)
  assert.deepEqual(picked.map((s) => s.id), [fresh.id])
})

test('UP headlines go to the UP section; Haryana, sports and foreign stories keep theirs', () => {
  assert.equal(classifyStory({ title: 'Akhilesh Yadav attacks BJP government over power cuts' }), UP_SLUG)
  assert.equal(classifyStory({ title: 'Yogi Adityanath cabinet approves new industrial policy' }), UP_SLUG)
  assert.equal(classifyStory({ title: 'UP government orders probe into Kanpur hospital fire' }), UP_SLUG)
  assert.equal(classifyStory({ title: 'Ghaziabad police arrest two in cyber fraud case' }), UP_SLUG)
  assert.equal(classifyStory({ title: 'Noida: Jewar airport flights to start from April' }), UP_SLUG)
  assert.equal(classifyStory({ title: 'Gurugram traffic police issue new advisory' }), 'haryana-news')
  assert.equal(classifyStory({ title: 'Rinku Singh smashes century in Ranji Trophy for Uttar Pradesh' }), 'sports')
  assert.equal(classifyStory({ title: 'Prices go up as rupee weakens against dollar' }), 'business')
  assert.equal(classifyStory({ title: 'Opposition walks out of Lok Sabha over price rise' }), 'politics')
})

test('a leader\'s controversial remark ranks above a routine UP story', () => {
  const routine = story(['Lucknow Municipal Corporation starts property tax drive'])
  const remark = story(['Azam Khan remark on officials sparks row in Rampur'])
  const ranked = rankUpStories([routine, remark], NOW)
  assert.equal(ranked[0].story.id, remark.id)
  assert.equal(ranked[0].statement, true)
  assert.ok(ranked[0].reasons.some((r) => r.includes(`+${STATEMENT_POINTS * 2}`)))
  assert.equal(isControversialStatement(['Azam Khan remark on officials sparks row in Rampur']), true)
  assert.equal(isControversialStatement(['Lucknow Municipal Corporation starts property tax drive']), false)
})

test('a story that casts a religious group as attackers or victims is never picked', () => {
  const s = story(['Mob attacks Muslims in Bareilly village, police deployed'])
  assert.equal(rankUpStories([s], NOW).length, 0)
})

test('statement and sensitive stories get the care rules in the writing prompt', () => {
  const remark = story(['Mayawati alleges SP-BJP nexus in panchayat polls'])
  assert.deepEqual(upStoryRules(remark).slice(0, STATEMENT_RULES.length), STATEMENT_RULES)
  assert.ok(upStoryRules(remark).some((r) => /Never state the claim itself as fact/.test(r)))
  const communal = story(['Tension in Sambhal after mosque survey, internet suspended'])
  assert.ok(upStoryRules(communal).some((r) => /religious or caste group/.test(r)))
  const plain = story(['Kanpur: new flyover opens to traffic'])
  assert.deepEqual(upStoryRules(plain), [])
})

test('a story readers can act on gets points and its own writing rules (1 Jan 2027)', () => {
  const service = 'UP board exam dates 2027 announced, admit card from January 20'
  assert.ok(isServiceStory([service]))
  assert.ok(isServiceStory(['UP schools closed till January 5 as cold wave continues']))
  assert.ok(!isServiceStory(['Two held in Kanpur robbery case']))
  assert.ok(!isServiceStory(['Akhilesh Yadav says BJP stopped the laptop scheme']))
  const plain = 'UP board meets in Prayagraj to review its work'
  const [a] = rankUpStories([story([service])], NOW)
  assert.ok(a.reasons.some((r) => r.includes(`service story +${SERVICE_POINTS}`)))
  const [b] = rankUpStories([story([plain])], NOW)
  assert.ok(!b.reasons.some((r) => r.includes('service story')))
  assert.ok(upStoryRules(story([service])).includes(SERVICE_RULES[0]))
  assert.ok(!upStoryRules(story([plain])).includes(SERVICE_RULES[0]))
})
