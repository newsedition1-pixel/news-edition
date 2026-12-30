import test from 'node:test'
import assert from 'node:assert/strict'
import { alreadyPosted, cleanCaption, xReelText, igHasRoom, isOwnReelBlob, isOwnReelCover, isReelBlobPath, parsePostState, reelBlobPath, waitForSlotMs } from './postPure'

test('reelBlobPath and isReelBlobPath agree, and refuse odd slugs', () => {
  const p = reelBlobPath('gold-hits-a-record', '2026-12-26')
  assert.equal(p, 'reels/2026-12-26/gold-hits-a-record.mp4')
  assert.equal(isReelBlobPath(p!), true)
  assert.equal(reelBlobPath('../x', '2026-12-26'), null)
  assert.equal(isReelBlobPath('quotes/2026-12-26/a.mp4'), false)
  assert.equal(isReelBlobPath(reelBlobPath('a-'.repeat(60) + 'b', '2026-12-26')!), true)
})

test('isOwnReelBlob accepts only the site Blob store under /reels/', () => {
  assert.equal(isOwnReelBlob('https://abc.public.blob.vercel-storage.com/reels/2026-12-26/x.mp4'), true)
  assert.equal(isOwnReelBlob('https://abc.public.blob.vercel-storage.com/quotes/x.mp4'), false)
  assert.equal(isOwnReelBlob('https://evil.example/reels/x.mp4'), false)
  assert.equal(isOwnReelBlob('not a url'), false)
})

test('cleanCaption keeps line breaks, drops control characters, caps the length', () => {
  assert.equal(cleanCaption('Line 1\r\n\r\n\r\n• point\u0007'), 'Line 1\n\n• point')
  assert.equal(cleanCaption('x'.repeat(3000)).length, 2000)
})

test('waitForSlotMs: no wait for an empty or past slot, at most 3 hours', () => {
  const now = Date.parse('2026-12-26T03:00:00Z')
  assert.equal(waitForSlotMs('', now), 0)
  assert.equal(waitForSlotMs('2026-12-26T02:00:00Z', now), 0)
  assert.equal(waitForSlotMs('2026-12-26T04:00:00Z', now), 3_600_000)
  assert.equal(waitForSlotMs('2026-12-27T04:00:00Z', now), 3 * 3_600_000)
})

test('alreadyPosted and igHasRoom', () => {
  const s = parsePostState(JSON.stringify({ 'instagram-reel': { ok: false, pending: 'c1', at: '' }, 'facebook-reel': { ok: false, error: 'x', at: '' } }))
  assert.equal(alreadyPosted(s, 'instagram-reel'), true)
  assert.equal(alreadyPosted(s, 'facebook-reel'), false)
  assert.equal(alreadyPosted(parsePostState('nope'), 'instagram-reel'), false)
  assert.equal(igHasRoom(null), true)
  assert.equal(igHasRoom(47), true)
  assert.equal(igHasRoom(48), false)
})

test('a Reel cover picture is allowed next to its MP4, nothing else', () => {
  assert.equal(isReelBlobPath('reels/2026-12-26/some-story-cover.jpg'), true)
  assert.equal(isReelBlobPath('reels/2026-12-26/some-story-test-cover.jpg'), true)
  assert.equal(isReelBlobPath('reels/2026-12-26/some-story.jpg'), false)
  assert.equal(isReelBlobPath('reels/2026-12-26/some-story-cover.png'), false)
  assert.equal(isOwnReelCover('https://abc.public.blob.vercel-storage.com/reels/2026-12-26/x-cover.jpg'), true)
  assert.equal(isOwnReelCover('https://abc.public.blob.vercel-storage.com/reels/2026-12-26/x.mp4'), false)
  assert.equal(isOwnReelCover('https://evil.example.com/reels/2026-12-26/x-cover.jpg'), false)
})

test('xReelText: caption lines without links or hashtag lines, at most 270 characters', () => {
  assert.equal(xReelText('अखिलेश यादव का बड़ा बयान\nपूरी खबर https://newsedition.in/x\n#UP #News'), 'अखिलेश यादव का बड़ा बयान\nपूरी खबर')
  assert.ok(xReelText('क '.repeat(400)).length <= 270)
  assert.equal(xReelText(''), '')
})

test('alreadyPosted knows the X post of a Reel', () => {
  assert.equal(alreadyPosted({ 'x-reel': { ok: true, ref: '1', at: 'x' } }, 'x-reel'), true)
  assert.equal(alreadyPosted({}, 'x-reel'), false)
})
