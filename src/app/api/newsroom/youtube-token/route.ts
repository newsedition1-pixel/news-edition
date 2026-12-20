import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { youtubeAccessToken } from '@/lib/newsroom/youtube'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** A one-hour YouTube upload token for the `newsroom.yml` workflow, or `{ skip }` when YouTube is not connected. */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  try {
    const t = await youtubeAccessToken()
    return NextResponse.json(t ? { token: t.token, channel: t.channel } : { skip: 'YouTube is not connected' }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('YouTube token error:', error)
    return NextResponse.json({ error: 'Could not get a YouTube token' }, { status: 502 })
  }
}
