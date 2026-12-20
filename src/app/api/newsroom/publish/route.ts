import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { newsroomPublish, type PublishInput } from '@/lib/newsroom/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/**
 * POST JSON from the `newsroom.yml` workflow after the render: the Blob addresses of the two MP4s and what it
 * uploaded to YouTube. Posts to Facebook and Instagram when social posting is on, and records the results.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  const articleId = Number(body.articleId)
  const lang = body.lang
  if (!Number.isInteger(articleId) || articleId <= 0 || (lang !== 'hi' && lang !== 'en')) return NextResponse.json({ error: 'articleId and lang are required' }, { status: 400 })
  const yt = (body.youtube ?? {}) as Record<string, unknown>
  const input: PublishInput = {
    articleId,
    lang,
    longUrl: str(body.longUrl, 500),
    shortUrl: str(body.shortUrl, 500),
    instagramContainer: str(body.instagramContainer, 64),
    title: str(body.title, 250),
    caption: str(body.caption, 2200),
    youtube: { long: str(yt.long, 40), short: str(yt.short, 40), privacy: str(yt.privacy, 12) },
  }
  try {
    return NextResponse.json(await newsroomPublish(input))
  } catch (error) {
    console.error('Newsroom publish error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
