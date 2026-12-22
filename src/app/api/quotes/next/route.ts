import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { quotesNext } from '@/lib/quotes/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Statement cards, called only by the `quote-cards.yml` workflow (GitHub OIDC; or the CRON_SECRET).
 * GET -> the next card (a leader's exact words from a Hindi report, checked) or `{ skip }`. ?test=1 reserves nothing.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'quote-cards.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  try {
    return NextResponse.json(await quotesNext({ test: request.nextUrl.searchParams.get('test') === '1' }))
  } catch (error) {
    console.error('Quote card error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
