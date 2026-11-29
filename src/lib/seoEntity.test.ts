import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanName, newsArticleJsonLd, DEFAULT_OG_IMAGE, profileUrls } from './seo'

test('cleanName: an all-capitals name becomes a normal name (live byline "GAURAV", 24 Nov 2026)', () => {
  assert.equal(cleanName('GAURAV'), 'Gaurav')
  assert.equal(cleanName('AMIT GAUTAM'), 'Amit Gautam')
  assert.equal(cleanName('NEWS EDITION DESK'), 'News Edition Desk')
})

test('cleanName: initials in an all-capitals name, mixed-case and lower-case names', () => {
  assert.equal(cleanName('MS DHONI'), 'MS Dhoni')
  assert.equal(cleanName('PK'), 'PK')
  assert.equal(cleanName('Amit Gautam'), 'Amit Gautam')
  assert.equal(cleanName('NewsEdition Desk'), 'NewsEdition Desk')
  assert.equal(cleanName('amit gautam'), 'Amit Gautam')
  assert.equal(cleanName(''), '')
  assert.equal(cleanName(null), '')
})

test('NewsArticle JSON-LD: the author name is clean while the @id keeps the URL slug of the raw name', () => {
  const ld = newsArticleJsonLd({ slug: 's', title: 'T', author: { id: 'abc', name: 'GAURAV' } })
  const a = (ld.author as Array<Record<string, unknown>>)[0]
  assert.equal(a.name, 'Gaurav')
  assert.equal(a['@id'], 'https://newsedition.in/author/abc/gaurav#person')
})

test('DEFAULT_OG_IMAGE: absolute URL of the sitewide 1200x630 share image', () => {
  assert.equal(DEFAULT_OG_IMAGE.url, 'https://newsedition.in/opengraph-image')
  assert.equal(DEFAULT_OG_IMAGE.width, 1200)
  assert.equal(DEFAULT_OG_IMAGE.height, 630)
})

test('profileUrls: share-tracking parameters, "#", invite links and own-site links removed (live author page, 29 Nov 2026)', () => {
  assert.deepEqual(
    profileUrls([
      'https://x.com/Sanjaygautam112',
      'https://www.facebook.com/sanjay.kum.528?rdid=oOBMzIqGV4E0zKFm&share_url=https%3A%2F%2Fwww.facebook.com%2Fshare%2F1F2d1FkhmV%2F#',
      'https://www.instagram.com/invites/contact/?utm_content=22up4ds&gwpx=192d6vvlj4c96',
      'https://newsedition.in/author/NTxzLyQhbeXnSbjLNbf5GXfax3opKyVz/sanjay-kumar',
      null,
      '',
    ]),
    ['https://x.com/Sanjaygautam112', 'https://www.facebook.com/sanjay.kum.528'],
  )
})

test('profileUrls: profile ids kept, share links and non-web links dropped, duplicates removed', () => {
  assert.deepEqual(profileUrls(['https://www.facebook.com/profile.php?id=1000123&mibextid=abc']), ['https://www.facebook.com/profile.php?id=1000123'])
  assert.deepEqual(profileUrls(['https://www.instagram.com/news_edition1?igsh=NXdm', 'https://www.instagram.com/news_edition1']), ['https://www.instagram.com/news_edition1'])
  assert.deepEqual(profileUrls(['https://x.com/someone?s=21&t=abc', 'https://example.com/blog?s=21']), ['https://x.com/someone', 'https://example.com/blog?s=21'])
  assert.deepEqual(profileUrls(['https://www.facebook.com/share/1BUCfxBKxD/?mibextid=wwXIfr', 'mailto:a@b.c', 'not a url', 'javascript:alert(1)']), [])
  assert.deepEqual(profileUrls(['https://www.linkedin.com/in/someone/?utm_source=share&utm_medium=member_android']), ['https://www.linkedin.com/in/someone/'])
})
