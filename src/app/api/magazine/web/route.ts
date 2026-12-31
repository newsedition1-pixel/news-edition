import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { parseIssues, parseMonth } from '@/lib/magazine/issue'
import { saveWebIssue } from '@/lib/magazine/public'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST { month, cover?, web: { editorsNote, numbers, stories } } (only `magazine.yml`): saves the issue's public E-Magazine page
 * (/magazine/<month>-<year>) and its cover, linking every story to its full article. Mails nothing.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'magazine.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const b = (await request.json().catch(() => ({}))) as { month?: unknown; cover?: unknown; web?: unknown }
  const month = String(b.month ?? '')
  if (!parseMonth(month)) return NextResponse.json({ error: 'bad month' }, { status: 400 })
  const cover = typeof b.cover === 'string' && b.cover ? b.cover : null
  if (cover && !parseIssues(JSON.stringify([{ month, url: cover }])).length) return NextResponse.json({ error: 'cover must be in the site Blob store' }, { status: 400 })
  try {
    const saved = await saveWebIssue(month, b.web, cover)
    if (!saved) return NextResponse.json({ error: 'web issue needs at least 10 stories' }, { status: 400 })
    return NextResponse.json({ saved: true, ...saved })
  } catch (error) {
    console.error('Magazine web error:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Server error' }, { status: 500 })
  }
}
