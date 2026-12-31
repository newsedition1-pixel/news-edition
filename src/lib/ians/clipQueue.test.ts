import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  clipArticlesSince, clipStoryCandidates, expireClips, isArticleClipSlug, isoDuration, mergeClip, nextReadyClip, parseArticleVideo,
  parseClipDailyCap, parseClipMaxAgeMin, parseQueue, readClipPost, videoJsonLd, MAX_QUEUE, type ClipEntry,
} from './clipQueue'

const BLOB = 'https://abc.public.blob.vercel-storage.com/reels/2026-12-31/ians-x-web.mp4'
const POSTER = 'https://abc.public.blob.vercel-storage.com/reels/2026-12-31/ians-x-web-cover.jpg'

test('only single IANS clips become articles, never packages', () => {
  assert.equal(isArticleClipSlug('ians-30122026-ed-shorts-akhilesh'), true)
  assert.equal(isArticleClipSlug('ians-brk-30122026-x'), true)
  assert.equal(isArticleClipSlug('ians-pkg-20261231-pair'), false)
  assert.equal(isArticleClipSlug('daily-reel'), false)
  assert.equal(isArticleClipSlug('ians-Bad Slug'), false)
})

test('readClipPost checks the stage, the slug and that files are in our Blob store', () => {
  assert.equal(readClipPost({ stage: 'picked', slug: 'ians-a', title: 'अखिलेश यादव का बयान' }).ok, true)
  assert.equal(readClipPost({ stage: 'picked', slug: 'ians-a', title: '' }).ok, false)
  assert.equal(readClipPost({ stage: 'ready', slug: 'ians-a', title: 't', video: 'https://evil.example/x.mp4' }).ok, false)
  assert.equal(readClipPost({ stage: 'ready', slug: 'ians-a', title: 't', video: BLOB, poster: 'https://evil.example/p.jpg' }).ok, false)
  const r = readClipPost({ stage: 'ready', slug: 'ians-a', title: 't', video: BLOB, poster: POSTER, youtubeId: 'abc_DEF-12', duration: 33.4, width: 540, height: 960 })
  assert.equal(r.ok, true)
  if (r.ok && r.post.stage === 'ready') assert.equal(r.post.youtubeId, 'abc_DEF-12')
  assert.equal(readClipPost({ stage: 'other', slug: 'ians-a', title: 't' }).ok, false)
})

test('a clip is picked, then ready; a done clip keeps its outcome', () => {
  const now = new Date('2026-12-31T08:00:00Z')
  let q = mergeClip([], { stage: 'picked', slug: 'ians-a', name: 'a', title: 'हिंदी शीर्षक', text: 'आईएएनएस पाठ' }, now)
  assert.equal(q[0].status, 'waiting')
  q = mergeClip(q, { stage: 'ready', slug: 'ians-a', title: 'other', video: BLOB, poster: POSTER, frame: '', transcript: 'बोले', youtubeId: '', duration: 30, width: 540, height: 960 }, now)
  assert.equal(q[0].status, 'ready')
  assert.equal(q[0].title, 'हिंदी शीर्षक')
  assert.equal(q[0].text, 'आईएएनएस पाठ')
  assert.equal(q[0].video, BLOB)
  q = q.map((e) => ({ ...e, status: 'published' as const }))
  q = mergeClip(q, { stage: 'ready', slug: 'ians-a', title: 't', video: BLOB, poster: '', frame: '', transcript: '', youtubeId: '', duration: 30, width: 540, height: 960 }, now)
  assert.equal(q[0].status, 'published')
  // A hand-posted clip that was never "picked" becomes ready at once.
  q = mergeClip(q, { stage: 'ready', slug: 'ians-b', title: 'h', video: BLOB, poster: '', frame: '', transcript: '', youtubeId: '', duration: 30, width: 540, height: 960 }, now)
  assert.equal(q[0].slug, 'ians-b')
  assert.equal(q[0].status, 'ready')
})

test('the queue keeps at most MAX_QUEUE clips', () => {
  let q: ClipEntry[] = []
  for (let i = 0; i < MAX_QUEUE + 5; i++) q = mergeClip(q, { stage: 'picked', slug: `ians-${i}`, name: '', title: 'हिंदी', text: '' }, new Date())
  assert.equal(q.length, MAX_QUEUE)
  assert.equal(q[0].slug, `ians-${MAX_QUEUE + 4}`)
})

test('next ready clip: newest, not too old, not tried just now; old ones expire', () => {
  const now = Date.parse('2026-12-31T10:00:00Z')
  const base = { title: 't', tries: 0, video: BLOB }
  const q: ClipEntry[] = [
    { ...base, slug: 'ians-old', at: '2026-12-31T02:00:00Z', readyAt: '2026-12-31T02:00:00Z', status: 'ready' },
    { ...base, slug: 'ians-new', at: '2026-12-31T09:30:00Z', readyAt: '2026-12-31T09:30:00Z', status: 'ready', lastTryAt: '2026-12-31T09:55:00Z' },
    { ...base, slug: 'ians-mid', at: '2026-12-31T08:00:00Z', readyAt: '2026-12-31T08:00:00Z', status: 'ready' },
    { ...base, slug: 'ians-wait', at: '2026-12-31T09:50:00Z', status: 'waiting' },
  ]
  const max = 6 * 3_600_000
  assert.equal(nextReadyClip(q, now, max)?.slug, 'ians-mid')
  const ex = expireClips(q, now, max)
  assert.equal(ex.find((e) => e.slug === 'ians-old')?.status, 'expired')
  assert.equal(ex.find((e) => e.slug === 'ians-mid')?.status, 'ready')
  assert.equal(nextReadyClip(q.map((e) => ({ ...e, tries: 9 })), now, max), null)
})

test('clip articles counted per IST day; caps and ages parsed', () => {
  const q = [
    { slug: 'ians-a', title: 't', at: 'x', tries: 1, status: 'published' as const, doneAt: '2026-12-31T05:00:00Z' },
    { slug: 'ians-b', title: 't', at: 'x', tries: 1, status: 'attached' as const, doneAt: '2026-12-31T05:00:00Z' },
    { slug: 'ians-c', title: 't', at: 'x', tries: 1, status: 'published' as const, doneAt: '2026-12-30T05:00:00Z' },
  ]
  assert.equal(clipArticlesSince(q, new Date('2026-12-30T18:30:00Z')), 1)
  assert.equal(parseClipDailyCap(undefined), 6)
  assert.equal(parseClipDailyCap('99'), 14)
  assert.equal(parseClipDailyCap('0'), 0)
  assert.equal(parseClipMaxAgeMin('5'), 60)
  assert.equal(parseQueue('not json').length, 0)
})

test('article video record and its structured data', () => {
  const v = parseArticleVideo(JSON.stringify({ video: BLOB, poster: POSTER, youtubeId: 'abc123XYZ', duration: 65, width: 540, height: 960, title: 'Akhilesh Yadav on X', at: '2026-12-31T08:00:00Z', clipSlug: 'ians-a' }))
  assert.ok(v)
  assert.equal(parseArticleVideo(JSON.stringify({ video: 'https://evil.example/x.mp4', title: 't' })), null)
  const ld = videoJsonLd(v!, { description: 'd', publishedAt: '2026-12-31T08:10:00Z' })
  assert.equal(ld['@type'], 'VideoObject')
  assert.equal(ld.duration, 'PT1M5S')
  assert.equal(ld.embedUrl, 'https://www.youtube.com/embed/abc123XYZ')
  assert.deepEqual(ld.thumbnailUrl, [POSTER])
  assert.equal(isoDuration(9), 'PT9S')
})

test('story candidates need the speaker and two shared words', () => {
  const st = { speaker: 'Akhilesh Yadav', keywords: ['Samajwadi Party', 'SIR', 'voter list', 'Lucknow'], headline: 'Akhilesh Yadav attacks BJP over voter list revision' }
  const stories = [
    { id: 1, items: [{ title: 'Akhilesh Yadav says voter list revision is a conspiracy', summary: 'Samajwadi Party chief in Lucknow' }] },
    { id: 2, items: [{ title: 'Yogi Adityanath opens expressway', summary: 'Lucknow event' }] },
    { id: 3, items: [{ title: 'Akhilesh Yadav birthday', summary: '' }] },
  ]
  const c = clipStoryCandidates(st, stories)
  assert.deepEqual(c.map((x) => x.story.id), [1])
})

test('a story on the matter the speaker reacts to counts too, without the speaker', () => {
  // 31 Dec 2026: Mohammed Shami asked about Jayant Chaudhary's wife entering politics.
  const st = { speaker: 'Mohammed Shami', keywords: ['Jayant Chaudhary', 'wife', 'politics', 'RLD'], headline: "Mohammed Shami on Jayant Chaudhary's wife entering politics" }
  const stories = [
    { id: 1, items: [{ title: 'Shami returns to Bengal squad', summary: 'pacer fit again' }] },
    { id: 2, items: [{ title: "Jayant Chaudhary's wife Charu joins politics, RLD says", summary: '' }] },
    { id: 3, items: [{ title: 'Delhi weather: cold wave', summary: '' }] },
  ]
  assert.deepEqual(clipStoryCandidates(st, stories).map((x) => x.story.id), [2])
})

test('any named speaker or a news event may become an article; sightings never (owner 31 Dec 2026)', async () => {
  const { clipNotEligible, clipKind, clipRank, readyClips } = await import('./clipQueue')
  assert.equal(clipNotEligible({ kind: 'statement', isStatement: true, newsValue: 55 }, 40), null) // e.g. an actor or a player speaking
  assert.equal(clipNotEligible({ kind: 'event', isStatement: false, newsValue: 50 }, 40), null) // e.g. a fire with reports on it
  assert.match(clipNotEligible({ kind: 'none', isStatement: false, newsValue: 70 }, 40)!, /sighting/)
  assert.match(clipNotEligible({ kind: 'event', isStatement: false, newsValue: 30 }, 40)!, /news value 30/)
  // Translations saved before kinds existed.
  assert.equal(clipKind({ isStatement: true }), 'statement')
  assert.equal(clipKind({ isStatement: false }), 'none')
  assert.ok(clipRank(40, 80) > clipRank(90, 30))
  const now = Date.parse('2026-12-31T14:00:00Z')
  const q = [
    { slug: 'ians-a', title: 't', at: '2026-12-31T12:00:00Z', readyAt: '2026-12-31T12:00:00Z', tries: 0, status: 'ready' as const, video: BLOB },
    { slug: 'ians-b', title: 't', at: '2026-12-31T13:00:00Z', readyAt: '2026-12-31T13:00:00Z', tries: 0, status: 'ready' as const, video: BLOB },
  ]
  assert.deepEqual(readyClips(q, now, 6 * 3_600_000).map((e) => e.slug), ['ians-b', 'ians-a'])
})
