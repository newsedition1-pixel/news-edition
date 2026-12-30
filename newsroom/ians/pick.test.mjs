import test from 'node:test'
import assert from 'node:assert/strict'
import { alreadyPosted, captionFor, clipSlug, listItems, looksThirdParty, marker, postedToday, readClip, score } from './pick.mjs'

const item = {
  id: 7,
  title: 'कांग्रेस से गठबंधन पर अखिलेश यादव का बड़ा बयान!',
  description: 'दिल्ली: सीट बंटवारे की बातचीत पर सपा अध्यक्ष अखिलेश यादव ने कहा... (बाइट - अखिलेश, सपा प्रमुख)',
  created_at: '2026-12-30T07:17:00Z',
  video: { watermark: 'https://d2lnbwhcsmj8tp.cloudfront.net/videos_watermark/30122026_ed_shorts_parliament_akhilesh_yadav.mp4' },
}

test('listItems finds the list in usual shapes', () => {
  assert.equal(listItems({ results: [1, 2] }).length, 2)
  assert.equal(listItems({ data: { results: [1] } }).length, 1)
  assert.equal(listItems({ hits: { hits: [{ _source: { a: 1 } }] } })[0].a, 1)
  assert.equal(listItems([1]).length, 1)
})

test('readClip takes the Hindi title, the time and the RAW file (guessed from the watermarked one)', () => {
  const c = readClip(item)
  assert.equal(c.title, 'कांग्रेस से गठबंधन पर अखिलेश यादव का बड़ा बयान!')
  assert.equal(c.name, '30122026_ed_shorts_parliament_akhilesh_yadav')
  assert.deepEqual(c.files, ['https://d2lnbwhcsmj8tp.cloudfront.net/videos/30122026_ed_shorts_parliament_akhilesh_yadav-raw.mp4'])
  assert.equal(c.at, Date.parse('2026-12-30T07:17:00Z'))
  assert.equal(readClip({ title: 'English only title here', video: item.video }), null)
  assert.equal(readClip({ title: item.title, video: 'https://evil.example/x.mp4' }), null)
})

test('looksThirdParty catches "Source:" footage', () => {
  assert.equal(looksThirdParty('Source: Yogi Adityanath/YT'), true)
  assert.equal(looksThirdParty('सोर्स: एक्स'), true)
  assert.equal(looksThirdParty('बाइट - अखिलेश, सपा प्रमुख'), false)
})

test('score puts UP stories first, then newer', () => {
  const now = Date.parse('2026-12-30T08:00:00Z')
  const up = { title: 'लखनऊ में बड़ा फैसला', text: '', at: now - 3_600_000 }
  const other = { title: 'दिल्ली में ठंड', text: '', at: now - 60_000 }
  assert.ok(score(up, now) > score(other, now))
})

test('slug, marker, dedupe and daily count', () => {
  assert.equal(clipSlug('3012_Sunita%20Ahuja_REEL_NO_LOGO'), 'ians-3012-sunita-ahuja-reel-no-logo')
  assert.match(clipSlug('x'.repeat(200)), /^ians-x{64}$/)
  const now = Date.parse('2026-12-30T12:00:00Z')
  const uploads = [
    { snippet: { description: `a\n\n${marker('n1')}`, publishedAt: '2026-12-30T05:00:00Z' } },
    { snippet: { description: `${marker('n2')}`, publishedAt: '2026-12-29T10:00:00Z' } },
    { snippet: { description: 'other Short', publishedAt: '2026-12-30T06:00:00Z' } },
  ]
  assert.equal(postedToday(uploads, now), 1)
  assert.equal(alreadyPosted(uploads, 'n2'), true)
  assert.equal(alreadyPosted(uploads, 'n3'), false)
  assert.match(captionFor('लखनऊ में बड़ा फैसला'), /#UttarPradesh$/)
})
