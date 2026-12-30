import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { youtubeAccessToken } from '@/lib/newsroom/youtube'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * A one-hour YouTube upload token for the `newsroom.yml` workflow (videos and Shorts) and the `quote-cards.yml` workflow
 * (statement Reels as Shorts, owner 23 Dec 2026) and the `reel-youtube.yml` workflow (the daily Reels' YouTube part, owner
 * 24 Dec 2026), or `{ skip }` when YouTube is not connected.
 */
export async function GET(request: NextRequest) {
  let auth = await authoriseCron(request.headers, 'newsroom.yml')
  // Statement-card Shorts (quote-cards.yml, 23 Dec 2026) and the daily YouTube tuner (yt-tuner.yml, 24 Dec 2026) use the same token.
  for (const wf of ['quote-cards.yml', 'yt-tuner.yml'] as const) {
    if (auth.ok) break
    const other = await authoriseCron(request.headers, wf)
    if (other.ok) auth = other
  }
  if (!auth.ok) {
    const reels = await authoriseCron(request.headers, 'reel-youtube.yml')
    if (reels.ok) auth = reels
  }
  if (!auth.ok) {
    const posts = await authoriseCron(request.headers, 'reel-post.yml')
    if (posts.ok) auth = posts
  }
  if (!auth.ok) {
    // Automatic IANS clips (ians-auto.yml, 30 Dec 2026) only read the channel's recent uploads, to skip clips already posted.
    const ians = await authoriseCron(request.headers, 'ians-auto.yml')
    if (ians.ok) auth = ians
  }
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  try {
    const t = await youtubeAccessToken()
    return NextResponse.json(t ? { token: t.token, channel: t.channel } : { skip: 'YouTube is not connected' }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('YouTube token error:', error)
    return NextResponse.json({ error: 'Could not get a YouTube token' }, { status: 502 })
  }
}
