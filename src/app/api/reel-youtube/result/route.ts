import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { getSetting, setSetting } from '@/lib/settings'
import { parseState, reelKey, type ReelYtState } from '@/lib/reel/youtubeQueue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** reel-youtube.yml reports how a Reel's YouTube upload ended: { slug, state: uploaded | skipped | failed, videoId?, note? }. */
export async function POST(request: NextRequest) {
  let auth = await authoriseCron(request.headers, 'reel-youtube.yml')
  if (!auth.ok) {
    const posts = await authoriseCron(request.headers, 'reel-post.yml')
    if (posts.ok) auth = posts
  }
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const body = (await request.json().catch(() => ({}))) as { slug?: string; state?: string; videoId?: string; note?: string }
  const slug = String(body.slug ?? '')
  const state = body.state
  if (!slug || (state !== 'uploaded' && state !== 'skipped' && state !== 'failed')) return NextResponse.json({ error: 'slug and state are required' }, { status: 400 })
  const key = reelKey(slug)
  const old = parseState(await getSetting(key))
  const rec: ReelYtState = {
    state,
    file: old?.file ?? '',
    at: new Date().toISOString(),
    ...(body.videoId ? { videoId: String(body.videoId).slice(0, 40) } : {}),
    ...(body.note ? { note: String(body.note).slice(0, 300) } : {}),
  }
  await setSetting(key, JSON.stringify(rec))
  return NextResponse.json({ saved: true })
}
