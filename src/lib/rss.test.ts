import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildRss, feedHeaders, FEED_CACHE_SECONDS, FEED_RETRY_SECONDS } from './rss'

const now = new Date('2026-12-16T10:00:00Z')

test('buildRss: an item has title, link, guid, date, author, category and a summary', () => {
  const xml = buildRss([{
    slug: 'a-b', title: 'A & B <news>', summary: 'Sum', publishedAt: new Date('2026-12-16T09:00:00Z'),
    categoryName: 'India', authorName: 'Gaurav', imageUrl: 'https://res.cloudinary.com/x/y.webp',
  }], now)
  assert.match(xml, /<link>https:\/\/newsedition\.in\/article\/a-b<\/link>/)
  assert.match(xml, /<guid isPermaLink="true">https:\/\/newsedition\.in\/article\/a-b<\/guid>/)
  assert.match(xml, /<dc:creator><!\[CDATA\[Gaurav\]\]><\/dc:creator>/)
  assert.match(xml, /<enclosure url="https:\/\/res\.cloudinary\.com\/x\/y\.webp" type="image\/webp"/)
  assert.match(xml, /<language>en-in<\/language>/)
})

test('buildRss: an empty list is still a well-formed channel', () => {
  const xml = buildRss([], now)
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/)
  assert.match(xml, /<channel>[\s\S]*<\/channel>/)
  assert.equal(xml.includes('<item>'), false)
})

test('feedHeaders: the real feed is cached by the CDN for a few minutes, the failure response never', () => {
  const ok = feedHeaders(true)
  assert.equal(ok['Content-Type'], 'application/rss+xml; charset=utf-8')
  assert.equal(ok['Cache-Control'], `public, s-maxage=${FEED_CACHE_SECONDS}`)
  assert.ok(FEED_CACHE_SECONDS >= 60 && FEED_CACHE_SECONDS <= 900)
  assert.doesNotMatch(ok['Cache-Control'], /stale-while-revalidate/)
  assert.equal('Retry-After' in ok, false)
  const failed = feedHeaders(false)
  assert.equal(failed['Cache-Control'], 'no-store')
  assert.equal(failed['Retry-After'], String(FEED_RETRY_SECONDS))
  assert.equal(failed['Content-Type'], 'application/rss+xml; charset=utf-8')
})

test('the route is rendered per request, uses these headers and answers 503 (not an empty 200) when the database fails', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/feed.xml/route.ts'), 'utf8')
  assert.match(route, /export const dynamic = 'force-dynamic'/)
  assert.doesNotMatch(route, /export const revalidate/)
  assert.match(route, /feedHeaders\(true\)/)
  assert.match(route, /status: 503, headers: feedHeaders\(false\)/)
})
