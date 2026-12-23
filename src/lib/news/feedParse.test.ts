import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeEntities, isVideoShort, parseFeed, parseTrendTerms, stripTags } from './feedParse'

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel>
<item>
  <title><![CDATA[RBI keeps repo rate unchanged at 6.5% &amp; flags food prices]]></title>
  <link>https://www.thehindu.com/business/rbi-repo/article1.ece</link>
  <description><![CDATA[<p>The Reserve Bank held rates.</p><img src="x.jpg">]]></description>
  <pubDate>Fri, 20 Nov 2026 09:30:00 +0530</pubDate>
</item>
<item>
  <title>No link item</title>
</item>
<item>
  <title>Bad date item &#8211; still parsed</title>
  <link>https://indianexpress.com/article/india/x-1/</link>
  <pubDate>not a date</pubDate>
</item>
</channel></rss>`

test('parseFeed reads RSS items, decodes entities and strips markup', () => {
  const items = parseFeed(RSS)
  assert.equal(items.length, 2)
  assert.equal(items[0].title, 'RBI keeps repo rate unchanged at 6.5% & flags food prices')
  assert.equal(items[0].summary, 'The Reserve Bank held rates.')
  assert.equal(items[0].publishedAt, '2026-11-20T04:00:00.000Z')
  assert.equal(items[1].title, 'Bad date item – still parsed')
  assert.equal(items[1].publishedAt, null)
})

test('parseFeed reads Atom entries', () => {
  const atom = `<feed><entry><title>Atom story headline</title><link rel="alternate" href="https://www.bbc.com/news/world-1"/><updated>2026-11-20T01:00:00Z</updated><summary>Short</summary></entry></feed>`
  const items = parseFeed(atom)
  assert.equal(items.length, 1)
  assert.equal(items[0].link, 'https://www.bbc.com/news/world-1')
  assert.equal(items[0].publishedAt, '2026-11-20T01:00:00.000Z')
})

test('decodeEntities handles numeric, hex and unknown entities', () => {
  assert.equal(decodeEntities('&#8217;&#x2019;&bogus;'), '’’&bogus;')
  assert.equal(decodeEntities('&#99999999999;'), '&#99999999999;')
})

test('stripTags drops scripts and collapses whitespace', () => {
  assert.equal(stripTags('<p>Hello <script>alert(1)</script><b>world</b></p>'), 'Hello world')
})

test('parseTrendTerms returns the item titles', () => {
  const xml = `<rss><channel><item><title>ind vs aus</title><link>https://trends.google.com/x</link></item></channel></rss>`
  assert.deepEqual(parseTrendTerms(xml), ['ind vs aus'])
})

test('parseTrends reads term, search volume and the news headlines under it', async () => {
  const { parseTrends, parseTraffic } = await import('./feedParse')
  const xml = `<rss xmlns:ht="https://trends.google.com/trending/rss"><channel>
<item><title>ind vs aus</title><ht:approx_traffic>200,000+</ht:approx_traffic><link>https://trends.google.com/trending/rss?geo=IN</link>
<ht:news_item><ht:news_item_title>India beat Australia by 6 wickets in Perth Test</ht:news_item_title></ht:news_item>
<ht:news_item><ht:news_item_title><![CDATA[Kohli &amp; Rohit star as India win]]></ht:news_item_title></ht:news_item></item>
<item><title>gold rate</title><ht:approx_traffic>2K+</ht:approx_traffic></item>
</channel></rss>`
  const t = parseTrends(xml)
  assert.equal(t.length, 2)
  assert.deepEqual(t[0], { term: 'ind vs aus', traffic: 200000, newsTitles: ['India beat Australia by 6 wickets in Perth Test', 'Kohli & Rohit star as India win'] })
  assert.equal(t[1].traffic, 2000)
  assert.equal(parseTraffic('1.5M+'), 1500000)
  assert.equal(parseTraffic('2 lakh+'), 200000)
  assert.equal(parseTraffic('lots'), 0)
})

test('mergeTrends combines one term across countries and sorts by searches', async () => {
  const { mergeTrends } = await import('./feedParse')
  const merged = mergeTrends([
    { geo: 'IN', trends: [{ term: 'Champions Trophy', traffic: 50000, newsTitles: ['A'] }, { term: 'gold rate', traffic: 2000, newsTitles: [] }] },
    { geo: 'GB', trends: [{ term: 'champions trophy', traffic: 20000, newsTitles: ['A', 'B'] }] },
  ])
  assert.equal(merged.length, 2)
  assert.deepEqual(merged[0], { term: 'Champions Trophy', traffic: 70000, newsTitles: ['A', 'B'], geos: ['IN', 'GB'] })
  assert.deepEqual(merged[1].geos, ['IN'])
})

test('short video clips are recognised by their #shorts tag; ordinary headlines are not', () => {
  assert.equal(isVideoShort('‘Modi effect’: Yogi Adityanath targets opposition over Ayodhya, Mathura visits | #shorts'), true)
  assert.equal(isVideoShort('Mohammed Shami meets PM Modi in Hapur #Shorts'), true)
  assert.equal(isVideoShort('Shorts ban: school issues dress code for summer'), false)
  assert.equal(isVideoShort('Yogi Adityanath targets opposition over Ayodhya visits'), false)
})
