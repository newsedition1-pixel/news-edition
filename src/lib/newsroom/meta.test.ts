import { test } from 'node:test'
import assert from 'node:assert/strict'
import { igCoverFields, setFacebookThumbnail, startInstagramReel } from './meta'
import type { ChannelConfig } from '../social/channels'

const cfg = { graphVersion: 'v21.0', facebook: { pageId: 'P1', token: 'T' }, instagram: { accountId: 'IG1', token: 'T' } } as unknown as ChannelConfig

test('igCoverFields: a cover picture wins, else a moment of the video, else nothing', () => {
  assert.deepEqual(igCoverFields({ coverUrl: 'https://x/c.jpg', thumbOffsetMs: 4500 }), { cover_url: 'https://x/c.jpg' })
  assert.deepEqual(igCoverFields({ thumbOffsetMs: 4500 }), { thumb_offset: '4500' })
  assert.deepEqual(igCoverFields({ thumbOffsetMs: 0 }), {})
  assert.deepEqual(igCoverFields(undefined), {})
})

test('startInstagramReel sends the cover with the Reel container', async () => {
  let sent = ''
  const fetch = async (_u: string, i?: RequestInit) => {
    sent = String(i?.body ?? '')
    return new Response(JSON.stringify({ id: 'C1' }), { status: 200 })
  }
  const r = await startInstagramReel(cfg, { url: 'https://v/a.mp4', caption: 'x', cover: { coverUrl: 'https://b/c.jpg' } }, { fetch })
  assert.equal(r.ref, 'C1')
  assert.match(sent, /cover_url=https%3A%2F%2Fb%2Fc.jpg/)
  assert.match(sent, /media_type=REELS/)
})

test('setFacebookThumbnail uploads the picture as the preferred thumbnail, and reports a refusal without throwing', async () => {
  const calls: string[] = []
  const ok = async (u: string, i?: RequestInit) => {
    calls.push(u)
    if (u.endsWith('.jpg')) return new Response(new Uint8Array([255, 216, 255]), { status: 200 })
    assert.ok(i?.body instanceof FormData)
    assert.equal((i!.body as FormData).get('is_preferred'), 'true')
    return new Response(JSON.stringify({ success: true }), { status: 200 })
  }
  assert.equal(await setFacebookThumbnail(cfg, 'V1', 'https://b/c.jpg', { fetch: ok }), 'set')
  assert.match(calls[1], /\/V1\/thumbnails$/)
  const refused = async (u: string) => (u.endsWith('.jpg') ? new Response(new Uint8Array([1]), { status: 200 }) : new Response(JSON.stringify({ error: { message: 'nope', code: 100 } }), { status: 400 }))
  assert.match(await setFacebookThumbnail(cfg, 'V1', 'https://b/c.jpg', { fetch: refused }), /nope/)
})

test('a refused cover does not stop the Reel: the container is made again without it', async () => {
  const bodies: string[] = []
  const fetch = async (_u: string, i?: RequestInit) => {
    bodies.push(String(i?.body ?? ''))
    return bodies.length === 1 ? new Response(JSON.stringify({ error: { message: 'bad cover' } }), { status: 400 }) : new Response(JSON.stringify({ id: 'C2' }), { status: 200 })
  }
  const r = await startInstagramReel(cfg, { url: 'https://v/a.mp4', caption: 'x', cover: { thumbOffsetMs: 4500 } }, { fetch })
  assert.equal(r.ref, 'C2')
  assert.match(bodies[0], /thumb_offset=4500/)
  assert.doesNotMatch(bodies[1], /thumb_offset|cover_url/)
})
