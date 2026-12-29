import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { issueMeta, parseMonth, previousMonth } from '@/lib/magazine/issue'
import { listIssues, planIssue } from '@/lib/magazine/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Monthly magazine, step 1 (only the `magazine.yml` workflow, by GitHub OIDC): GET ?month=YYYY-MM (default: the month just ended,
 * in IST) answers with the issue's details, whether it is already published, and the 31 planned story pages.
 * ?check=1 only says whether the month is already published (so a second start on the same day does nothing).
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'magazine.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const asked = request.nextUrl.searchParams.get('month')
  const month = asked ?? previousMonth(new Date())
  if (!parseMonth(month)) return NextResponse.json({ error: 'month must look like 2026-12' }, { status: 400 })
  const published = (await listIssues()).some((i) => i.month === month)
  if (request.nextUrl.searchParams.get('check') === '1') return NextResponse.json({ month, published })
  try {
    const plan = await planIssue(month)
    return NextResponse.json({ meta: issueMeta(month), published, ...plan })
  } catch (error) {
    console.error('Magazine plan error:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Server error' }, { status: 500 })
  }
}
