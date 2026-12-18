import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blobPublicId,
  blobUrl,
  cloudinaryPublicId,
  cloudinaryUrlsInHtml,
  mediaBase,
  mediaKey,
  mediaVariantUrl,
  rewriteHtmlMedia,
  shareImageUrl,
  VARIANT_FOR_TRANSFORMATION,
} from './keys'
import { INSTAGRAM_IMAGE, TELEGRAM_IMAGE } from '../social/compose'
import { X_IMAGE } from '../social/xcopy'
import { REEL_PHOTO } from '../reel/asset'

const BASE = 'https://abc123.public.blob.vercel-storage.com'
const CLD = 'https://res.cloudinary.com/dd5jiblmk/image/upload/v1765432100/newsedition/articles/x7k2pq.jpg'

test('the switch is off unless the base URL is a plain https origin', () => {
  assert.equal(mediaBase(undefined), '')
  assert.equal(mediaBase(''), '')
  assert.equal(mediaBase('http://abc.public.blob.vercel-storage.com'), '')
  assert.equal(mediaBase(`${BASE}/`), BASE)
})

test('the publicId of a Cloudinary URL drops version, transformations and extension', () => {
  assert.equal(cloudinaryPublicId(CLD), 'newsedition/articles/x7k2pq')
  assert.equal(
    cloudinaryPublicId('https://res.cloudinary.com/dd5jiblmk/image/upload/f_auto,q_auto,w_640,c_limit/v1765432100/newsedition/articles/x7k2pq.webp'),
    'newsedition/articles/x7k2pq'
  )
  assert.equal(cloudinaryPublicId('https://res.cloudinary.com/dd5jiblmk/image/upload/newsedition/articles/1765-photo.png'), 'newsedition/articles/1765-photo')
  assert.equal(cloudinaryPublicId('https://res.cloudinary.com/dd5jiblmk/video/upload/v1/clip.mp4'), null)
  assert.equal(cloudinaryPublicId('https://example.com/a.jpg'), null)
  assert.equal(cloudinaryPublicId(null), null)
})

test('a Blob URL maps back to its publicId', () => {
  assert.equal(blobPublicId(`${BASE}/covers/newsedition/articles/x7k2pq/full.webp`, BASE), 'newsedition/articles/x7k2pq')
  assert.equal(blobPublicId(`${BASE}/covers/newsedition/articles/x7k2pq/other.png`, BASE), null)
  assert.equal(blobPublicId('https://evil.example/covers/a/full.webp', BASE), null)
  assert.equal(mediaKey(`${BASE}/covers/a/b/640.webp`, BASE), 'a/b')
})

test('with the switch off nothing changes but Cloudinary transformations', () => {
  assert.equal(mediaVariantUrl('https://example.com/a.jpg', 'full.webp', ''), 'https://example.com/a.jpg')
  assert.equal(mediaVariantUrl(CLD, 'full.jpg', ''), CLD.replace('/upload/', '/upload/c_limit,w_1600,f_jpg,q_auto:good/'))
  assert.equal(shareImageUrl(CLD, ''), CLD)
  assert.equal(rewriteHtmlMedia(`<img src="${CLD}">`, ''), `<img src="${CLD}">`)
})

test('with the switch on old and new URLs point at the Blob copies', () => {
  assert.equal(mediaVariantUrl(CLD, '640.webp', BASE), `${BASE}/covers/newsedition/articles/x7k2pq/640.webp`)
  assert.equal(shareImageUrl(CLD, BASE), `${BASE}/covers/newsedition/articles/x7k2pq/full.jpg`)
  assert.equal(shareImageUrl('https://upload.wikimedia.org/a.jpg', BASE), 'https://upload.wikimedia.org/a.jpg')
  assert.equal(
    rewriteHtmlMedia(`<p>x</p><img src="${CLD}" alt="a"><img src="https://example.com/b.jpg">`, BASE),
    `<p>x</p><img src="${blobUrl(BASE, 'newsedition/articles/x7k2pq', 'full.webp')}" alt="a"><img src="https://example.com/b.jpg">`
  )
  assert.deepEqual(cloudinaryUrlsInHtml(`<img src="${CLD}"> and ${CLD}`), [CLD, CLD])
})

test('every transformation the code asks Cloudinary for has a stored stand-in', () => {
  for (const t of [X_IMAGE, TELEGRAM_IMAGE, INSTAGRAM_IMAGE, REEL_PHOTO]) assert.ok(VARIANT_FOR_TRANSFORMATION[t], t)
})
