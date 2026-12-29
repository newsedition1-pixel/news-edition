import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { issueMeta, parseIssues, parseMonth } from '@/lib/magazine/issue'
import { publishIssue } from '@/lib/magazine/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST { month, url, bytes, pages }: records the finished PDF on Admin > Magazine and mails the link to the owner (only `magazine.yml`). */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'magazine.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const b = (await request.json().catch(() => ({}))) as { month?: unknown; url?: unknown; bytes?: unknown; pages?: unknown }
  const month = String(b.month ?? '')
  if (!parseMonth(month)) return NextResponse.json({ error: 'bad month' }, { status: 400 })
  const issue = { month, label: issueMeta(month).label, url: String(b.url ?? ''), bytes: Number(b.bytes) || 0, pages: Number(b.pages) || 0, createdAt: new Date().toISOString() }
  if (!parseIssues(JSON.stringify([issue])).length) return NextResponse.json({ error: 'url must be the site Blob store' }, { status: 400 })
  return NextResponse.json(await publishIssue(issue))
}
