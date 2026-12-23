import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alertLineOf, buildTicker, isFreshBreaking, TICKER_ALERT_HOURS, type TickerAlert, type TickerArticle } from './ticker'
import { isFeatureHeadline } from './placement'

const now = new Date('2026-12-23T07:00:00Z')
const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000)

function alert(over: Partial<TickerAlert> = {}): TickerAlert {
  return {
    at: minsAgo(20).toISOString(),
    status: 'sent',
    dry: false,
    lang: 'en',
    text: 'BREAKING: Magnitude 6.8 earthquake strikes off the coast of northern Japan, tsunami warning issued\n\n#Japan #Earthquake',
    tweetId: '1870000000000000001',
    titles: ['Strong earthquake hits northern Japan, tsunami warning issued'],
    ...over,
  }
}

function article(over: Partial<TickerArticle> = {}): TickerArticle {
  return { id: 1, title: 'Old story', slug: 'old-story', excerpt: null, tags: null, isBreaking: false, publishedAt: minsAgo(30), ...over }
}

test('alertLineOf drops the prefix, hashtags and helpline', () => {
  assert.equal(alertLineOf('BREAKING: Fire at Delhi market, 3 dead\n\n#Delhi #Fire'), 'Fire at Delhi market, 3 dead')
  assert.equal(alertLineOf('ब्रेकिंग: लखनऊ में बड़ा हादसा\n\n#UP'), 'लखनऊ में बड़ा हादसा')
})

test('a fresh X alert with no article yet links to the post on X', () => {
  const items = buildTicker({ alerts: [alert()], articles: [], now })
  assert.equal(items.length, 1)
  assert.equal(items[0].external, true)
  assert.equal(items[0].href, 'https://x.com/i/web/status/1870000000000000001')
  assert.match(items[0].text, /^Magnitude 6\.8 earthquake/)
})

test('an alert links to our article on the same story once it is out', () => {
  const own = article({ id: 9, slug: 'japan-earthquake-tsunami-warning', title: 'Strong Earthquake Hits Northern Japan, Tsunami Warning Issued', publishedAt: minsAgo(5) })
  const items = buildTicker({ alerts: [alert()], articles: [own], now })
  assert.equal(items.length, 1)
  assert.equal(items[0].href, '/article/japan-earthquake-tsunami-warning')
  assert.equal(items[0].external, false)
})

test('old alerts, preview, failed and Hindi-only alerts stay out', () => {
  const items = buildTicker({
    alerts: [
      alert({ at: minsAgo(TICKER_ALERT_HOURS * 60 + 1).toISOString() }),
      alert({ dry: true, tweetId: '2' }),
      alert({ status: 'failed', tweetId: '3' }),
      alert({ lang: 'hi', tweetId: '4', text: 'ब्रेकिंग: लखनऊ में रैली के दौरान बड़ा बयान, विपक्ष ने किया पलटवार' }),
    ],
    articles: [],
    now,
  })
  assert.deepEqual(items, [])
})

test('breaking articles show only while fresh, and never an explainer', () => {
  const items = buildTicker({
    alerts: [],
    articles: [
      article({ id: 1, title: 'Blast at Kabul airport kills 12', slug: 'kabul-blast', isBreaking: true, publishedAt: minsAgo(60) }),
      article({ id: 2, title: 'Tata Sons chairman exits group', slug: 'tata', isBreaking: true, publishedAt: minsAgo(60 * 24 * 3) }),
      article({ id: 3, title: 'Why FCRA (A) Bill Has Sparks Debate Over NGO Assets, Foreign Funding?', slug: 'fcra', isBreaking: true, publishedAt: minsAgo(30) }),
      article({ id: 4, title: 'Markets close higher', slug: 'markets', isBreaking: false, publishedAt: minsAgo(10) }),
    ],
    now,
  })
  assert.deepEqual(items.map((i) => i.href), ['/article/kabul-blast'])
})

test('nothing fresh means an empty ticker', () => {
  assert.deepEqual(buildTicker({ alerts: [], articles: [article({ isBreaking: true, publishedAt: minsAgo(60 * 48) })], now }), [])
})

test('isFreshBreaking', () => {
  assert.equal(isFreshBreaking({ isBreaking: true, publishedAt: minsAgo(60) }, now), true)
  assert.equal(isFreshBreaking({ isBreaking: true, publishedAt: minsAgo(60 * 7) }, now), false)
  assert.equal(isFreshBreaking({ isBreaking: false, publishedAt: minsAgo(1) }, now), false)
  assert.equal(isFreshBreaking({ isBreaking: true, publishedAt: null }, now), false)
})

test('isFeatureHeadline', () => {
  assert.equal(isFeatureHeadline('Why FCRA (A) Bill Has Sparks Debate Over NGO Assets, Foreign Funding?'), true)
  assert.equal(isFeatureHeadline('US Judge Dismisses Criminal Charges Against Gautam Adani: Key Details'), true)
  assert.equal(isFeatureHeadline('Iran ceasefire explained: what changes now'), true)
  assert.equal(isFeatureHeadline('WHO declares mpox emergency over'), false)
  assert.equal(isFeatureHeadline('Earthquake kills 40 in Turkey'), false)
})
