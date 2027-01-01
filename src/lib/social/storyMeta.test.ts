import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lookAtPost, sendFacebookStory, sendInstagramStory } from './storyMeta'
import { breakingStoryCard, coverStoryCard } from './storyCard'
import type { ChannelConfig } from './channels'

const cfg = { graphVersion: 'v23.0', xLinkMode: 'never', facebook: { pageId: '111', token: 'FBTOKEN' }, instagram: { accountId: '222', token: 'IGTOKEN' } } as ChannelConfig
type Call = { url: string; method: string; body: URLSearchParams; headers: Record<string, string> }
function fake(answer: (c: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = []
  const fetch = async (url: string, init?: RequestInit) => {
    const c = { url, method: init?.method ?? 'GET', body: new URLSearchParams(typeof init?.body === 'string' ? init.body : ''), headers: (init?.headers ?? {}) as Record<string, string> }
    calls.push(c)
    const a = answer(c)
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 })
  }
  return { calls, deps: { fetch, sleep: async () => undefined, waitMs: 1000 } }
}
const V = { kind: 'video' as const, url: 'https://a.public.blob.vercel-storage.com/reels/2027-01-02/x-story.mp4' }
const P = { kind: 'picture' as const, url: 'https://a.public.blob.vercel-storage.com/stories/2027-01-02/x.jpg' }

test('Instagram: a STORIES container with no caption, then publish', async () => {
  const f = fake((c) => (c.url.endsWith('/222/media') ? { body: { id: 'c1' } } : c.url.includes('/c1?') ? { body: { status_code: 'FINISHED' } } : { body: { id: 'm1' } }))
  assert.deepEqual(await sendInstagramStory(cfg, V, f.deps), { ok: true, ref: 'm1' })
  assert.equal(f.calls[0].body.get('media_type'), 'STORIES')
  assert.equal(f.calls[0].body.get('video_url'), V.url)
  assert.equal(f.calls[0].body.get('caption'), null)
  assert.match(f.calls[2].url, /\/222\/media_publish$/)
  const pic = fake((c) => (c.url.endsWith('/222/media') ? { body: { id: 'c1' } } : c.url.includes('/c1?') ? { body: { status_code: 'FINISHED' } } : { body: { id: 'm1' } }))
  await sendInstagramStory(cfg, P, pic.deps)
  assert.equal(pic.calls[0].body.get('image_url'), P.url)
  assert.equal(pic.calls[0].body.get('video_url'), null)
})

test('Instagram: still working is pending with its container, an error says why', async () => {
  const slow = fake((c) => (c.url.endsWith('/media') ? { body: { id: 'c1' } } : { body: { status_code: 'IN_PROGRESS' } }))
  assert.deepEqual(await sendInstagramStory(cfg, V, { ...slow.deps, waitMs: 0 }), { ok: false, pending: 'c1' })
  const bad = fake(() => ({ status: 400, body: { error: { message: 'bad media', code: 36003 } } }))
  const r = await sendInstagramStory(cfg, V, bad.deps)
  assert.ok(!r.ok && /bad media/.test(r.error!))
  assert.equal(bad.calls.length, 1)
})

test('Facebook picture: uploaded unpublished, then photo_stories', async () => {
  const f = fake((c) => (c.url.endsWith('/111/photos') ? { body: { id: 'ph1' } } : { body: { success: true, post_id: '900' } }))
  assert.deepEqual(await sendFacebookStory(cfg, P, f.deps), { ok: true, ref: '900' })
  assert.equal(f.calls[0].body.get('published'), 'false')
  assert.match(f.calls[1].url, /\/111\/photo_stories$/)
  assert.equal(f.calls[1].body.get('photo_id'), 'ph1')
})

test('Facebook video: start, file by address, finish; the token goes to Facebook only', async () => {
  const run = (upload_url: string) => fake((c) => {
    if (c.url.includes('rupload')) return { body: { success: true } }
    if (c.url.includes('?fields=status')) return { body: { status: { video_status: 'ready' } } }
    return c.body.get('upload_phase') === 'start' ? { body: { video_id: 'v1', upload_url } } : { body: { success: true, post_id: '901' } }
  })
  const f = run('https://rupload.facebook.com/video-upload/v23.0/v1')
  assert.deepEqual(await sendFacebookStory(cfg, V, f.deps), { ok: true, ref: '901' })
  assert.match(f.calls[0].url, /\/111\/video_stories$/)
  assert.equal(f.calls[1].headers.file_url, V.url)
  assert.equal(f.calls[2].body.get('upload_phase'), 'finish')
  const evil = run('https://evil.example/upload')
  await sendFacebookStory(cfg, V, evil.deps)
  assert.ok(evil.calls.every((c) => /^https:\/\/(graph|rupload)\.facebook\.com\//.test(c.url)))
})

test('Facebook video: refused while processing is a failure', async () => {
  const f = fake((c) => {
    if (c.url.includes('rupload')) return { body: { success: true } }
    if (c.url.includes('?fields=status')) return { body: { status: { video_status: 'error', processing_phase: { status: 'error', error: { message: 'too small' } } } } }
    return c.body.get('upload_phase') === 'start' ? { body: { video_id: 'v1' } } : { body: { success: true, post_id: '901' } }
  })
  const r = await sendFacebookStory(cfg, V, f.deps)
  assert.ok(!r.ok && /too small/.test(r.error!))
})

test('a post that was taken down is gone; any other trouble leaves it standing', async () => {
  const look = (status: number, body: unknown, ref = '18385841701212404') => lookAtPost(cfg, 'instagram', ref, fake(() => ({ status, body })).deps)
  assert.deepEqual(await look(200, { id: '1', like_count: 4, comments_count: 1 }), { gone: false, likes: 4, comments: 1 })
  assert.equal((await look(400, { error: { code: 100, error_subcode: 33, message: 'does not exist' } })).gone, true)
  assert.equal((await look(400, { error: { code: 100, message: 'nonexisting field' } })).gone, false)
  assert.equal((await look(403, { error: { code: 10 } })).gone, false)
  assert.equal((await look(500, {})).gone, false)
  assert.equal((await look(200, {}, '../me')).gone, false)
})

test('drawn stories are 1080x1920 JPEGs under Instagram\'s 8 MB, also for a long line', async () => {
  const long = 'ब्रेकिंग: पाकिस्तान का कहना है कि बलूचिस्तान और खैबर पख्तूनख्वा प्रांतों में दो अलग-अलग झड़पों में 45 लड़ाके और 23 सैनिक मारे गए, दोनों तरफ की कार्रवाई अब भी जारी है और सेना ने इलाके को घेर लिया है।'
  const cover = await sharp({ create: { width: 1080, height: 1920, channels: 3, background: '#09142e' } }).jpeg().toBuffer()
  for (const jpg of [await breakingStoryCard({ line: long, desk: 'world', at: new Date('2027-01-02T03:00:00Z') }), await coverStoryCard(cover)]) {
    const m = await sharp(jpg).metadata()
    assert.deepEqual([m.format, m.width, m.height, m.space], ['jpeg', 1080, 1920, 'srgb'])
    assert.ok(jpg.length < 4_000_000)
  }
})
