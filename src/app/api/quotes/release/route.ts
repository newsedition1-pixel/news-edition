import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { quotesRelease } from '@/lib/quotes/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST from `quote-cards.yml`: give back a card that will not be made (no real, licensed photo of the leader). */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'quote-cards.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  try {
    return NextResponse.json(await quotesRelease(id, typeof body.reason === 'string' ? body.reason : ''))
  } catch (error) {
    console.error('Quote card release error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
