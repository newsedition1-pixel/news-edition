import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PUBLISHERS, isPrimarySourceUrl, isTrustedUrl, publisherForUrl } from './publishers'

test('trusted publishers match their host and subdomains only', () => {
  assert.equal(publisherForUrl('https://www.thehindu.com/news/national/x.ece')?.key, 'the-hindu')
  assert.equal(publisherForUrl('https://timesofindia.indiatimes.com/india/x/articleshow/1.cms')?.key, 'times-of-india')
  assert.equal(publisherForUrl('https://feeds.bbci.co.uk/news/world/rss.xml'), null)
  assert.equal(publisherForUrl('https://www.bbc.co.uk/news/articles/c1')?.key, 'bbc')
})

test('look-alike and non-http URLs are rejected', () => {
  assert.equal(isTrustedUrl('https://thehindu.com.evil.example/x'), false)
  assert.equal(isTrustedUrl('https://evilthehindu.com/x'), false)
  assert.equal(isTrustedUrl('https://news.google.com/rss/articles/abc'), false)
  assert.equal(isTrustedUrl('javascript:alert(1)'), false)
  assert.equal(isTrustedUrl('ftp://www.thehindu.com/x'), false)
  assert.equal(isTrustedUrl(null), false)
  assert.equal(isTrustedUrl('not a url'), false)
})

test('official document hosts are recognised', () => {
  assert.equal(isPrimarySourceUrl('https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=1'), true)
  assert.equal(isPrimarySourceUrl('https://pib.gov.in/PressReleasePage.aspx?PRID=1'), true)
  assert.equal(isPrimarySourceUrl('https://www.who.int/news/item/1'), true)
  assert.equal(isPrimarySourceUrl('https://example.com/gov.in'), false)
  assert.equal(isPrimarySourceUrl('https://notgov.in.example.com/'), false)
})

test('sports are polled from publishers whose article pages can be read (27 Dec 2026)', () => {
  // NDTV and The Times of India carry the sports flashes, but their article pages answered HTTP 403 to our bot when tested
  // from a sandbox, so a sports story with only those reports is skipped as "unreadable" (8 of 9 sports attempts in 24 h).
  for (const [key, feed] of [
    ['the-hindu', 'https://www.thehindu.com/sport/feeder/default.rss'],
    ['indian-express', 'https://indianexpress.com/section/sports/feed/'],
  ]) {
    const p = PUBLISHERS.find((x) => x.key === key)
    assert.ok(p, key)
    assert.ok(p.feeds.includes(feed), `${key} polls ${feed}`)
    assert.equal(publisherForUrl(feed)?.key, key, 'feed items would pass the "belongs to this publisher" filter')
  }
})

test('a publisher without a polled feed is still a trusted source', () => {
  // Business Standard and News18 block Vercel's servers (HTTP 403), so their feeds are not polled.
  for (const key of ['business-standard', 'news18']) {
    const p = PUBLISHERS.find((x) => x.key === key)
    assert.ok(p, key)
    assert.deepEqual(p.feeds, [])
  }
  assert.equal(publisherForUrl('https://www.business-standard.com/economy/news/x-1.html')?.key, 'business-standard')
  assert.equal(isTrustedUrl('https://www.news18.com/india/x-1.html'), true)
})

test('every other publisher has https feeds', () => {
  const polled = PUBLISHERS.filter((p) => p.feeds.length > 0)
  assert.ok(polled.length >= 9)
  for (const p of polled) for (const f of p.feeds) assert.ok(f.startsWith('https://'), `${p.key}: ${f}`)
})
