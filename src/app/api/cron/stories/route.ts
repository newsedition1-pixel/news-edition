import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { runStories } from '@/lib/social/storyRun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * The day's stories on Instagram and Facebook (lib/social/stories.ts). Vercel's timer calls it every 15 minutes from 8:35 AM to
 * 11:20 PM IST; outside the five story times it answers at once without touching the database. `?dry=1` says what would go out now
 * and sends nothing.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'news-schedule.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  try {
    const r = await runStories({ dry: request.nextUrl.searchParams.get('dry') === '1' })
    if (r.slot) console.log(`Stories ${r.slot}: ${r.lines.join(' | ')}`)
    return NextResponse.json(r)
  } catch (error) {
    console.error('Stories error:', error)
    return NextResponse.json({ error: 'The stories run failed' }, { status: 500 })
  }
}
