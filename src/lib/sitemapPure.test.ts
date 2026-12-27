import test from 'node:test'
import assert from 'node:assert/strict'
import { categorySitemapEntries, newsSitemapHeaders, NEWS_SITEMAP_CACHE_SECONDS } from './sitemapPure'

const d = (day: number) => new Date(Date.UTC(2026, 11, day))

test('categorySitemapEntries: a category with no published story is left out; a parent takes its newest child date', () => {
  const cats = [
    { id: 1, slug: 'state', parentId: null },
    { id: 2, slug: 'haryana-news', parentId: 1 },
    { id: 3, slug: 'kerala-news', parentId: 1 },
    { id: 4, slug: 'world', parentId: null },
    { id: 5, slug: 'empty-top', parentId: null },
  ]
  const latest = new Map<number, Date>([[1, d(20)], [2, d(25)], [4, d(27)]])
  const out = categorySitemapEntries(cats, latest)
  assert.deepEqual(out.map((c) => c.url.replace(/^https?:\/\/[^/]+/, '')), ['/state', '/haryana-news', '/world'])
  assert.deepEqual(out.map((c) => c.lastModified), [d(25), d(25), d(27)])
})

test('categorySitemapEntries: a parent with no story of its own is listed when a subcategory has one', () => {
  const out = categorySitemapEntries([{ id: 1, slug: 'state', parentId: null }, { id: 2, slug: 'delhi-news', parentId: 1 }], new Map([[2, d(26)]]))
  assert.deepEqual(out.map((c) => c.lastModified), [d(26), d(26)])
})

test('newsSitemapHeaders: a good copy is CDN-cached for 5 minutes, a failed one is never cached', () => {
  assert.equal(newsSitemapHeaders(true)['Cache-Control'], `public, s-maxage=${NEWS_SITEMAP_CACHE_SECONDS}`)
  assert.equal(newsSitemapHeaders(true)['Content-Type'], 'application/xml; charset=utf-8')
  assert.equal(newsSitemapHeaders(false)['Cache-Control'], 'no-store')
  assert.equal(newsSitemapHeaders(false)['Retry-After'], '60')
})
