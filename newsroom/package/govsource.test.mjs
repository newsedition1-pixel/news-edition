import { test } from 'node:test'
import assert from 'node:assert/strict'
import { govPhotos, photoUrls, sourceFor } from './govsource.mjs'

test('only PIB and PMO pages are sources', () => {
  assert.equal(sourceFor('https://pib.gov.in/PressReleasePage.aspx?PRID=1').id, 'pib')
  assert.equal(sourceFor('https://www.pmindia.gov.in/en/news_updates/x/').id, 'pmo')
  for (const u of ['https://x.com/PIB_India/status/1', 'https://niti.gov.in/x', 'http://pib.gov.in/x', 'https://pib.gov.in.evil.com/x', 'not a url']) assert.equal(sourceFor(u), null)
})

test('photos are the site own uploads, never logos or other hosts', () => {
  const html = `<img src="/images/logo.png"><img alt="" src="https://static.pib.gov.in/WriteReadData/Gallery/PhotoGallery//2026/Oct/T20261022218540.JPG">
    <img src="https://static.pib.gov.in/WriteReadData/images/emblem.png"><img src="https://cdn.example.com/WriteReadData/a.jpg">
    <img src='//static.pib.gov.in/WriteReadData/userfiles/image/image001ABCD.jpg'>`
  assert.deepEqual(photoUrls(html, 'https://pib.gov.in/PressReleasePage.aspx?PRID=1'), [
    'https://static.pib.gov.in/WriteReadData/Gallery/PhotoGallery/2026/Oct/T20261022218540.JPG',
    'https://static.pib.gov.in/WriteReadData/userfiles/image/image001ABCD.jpg',
  ])
  assert.deepEqual(photoUrls(html, 'https://x.com/a'), [])
})

test('a page that redirects to another site gives nothing; a small image is skipped', async () => {
  const page = 'https://pib.gov.in/PressReleasePage.aspx?PRID=1'
  const html = '<img src="https://static.pib.gov.in/WriteReadData/a.jpg"><img src="https://static.pib.gov.in/WriteReadData/b.jpg">'
  const res = (body, extra = {}) => ({ ok: true, url: page, text: async () => body, headers: new Map([['content-type', 'image/jpeg']]), arrayBuffer: async () => body, ...extra })
  const big = new Uint8Array(50_000)
  const f = async (u) => (u === page ? res(html) : u.endsWith('a.jpg') ? res(new Uint8Array(100)) : res(big))
  const got = await govPhotos([page], { fetch: f })
  assert.equal(got.length, 1)
  assert.equal(got[0].url, 'https://static.pib.gov.in/WriteReadData/b.jpg')
  assert.equal(got[0].tag, 'फोटो: PIB')
  assert.match(got[0].credit, /PIB.*PRID=1/)
  const moved = async (u) => (u === page ? res(html, { url: 'https://example.com/' }) : res(big))
  assert.deepEqual(await govPhotos([page], { fetch: moved }), [])
})
