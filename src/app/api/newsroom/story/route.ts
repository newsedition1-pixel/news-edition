import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { newsroomStory } from '@/lib/newsroom/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * The AI newsroom, called only by the `newsroom.yml` workflow (GitHub OIDC; or the CRON_SECRET).
 * GET ?lang=hi|en answers with the next story, its checked video script and the upload words, or `{ skip }`.
 * ?test=1 reserves nothing, so a test run does not use up a story.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const lang = request.nextUrl.searchParams.get('lang')
  if (lang !== 'hi' && lang !== 'en') return NextResponse.json({ error: 'lang must be hi or en' }, { status: 400 })
  try {
    return NextResponse.json(await newsroomStory(lang, { test: request.nextUrl.searchParams.get('test') === '1' }))
  } catch (error) {
    console.error('Newsroom story error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
