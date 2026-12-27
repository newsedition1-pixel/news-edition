import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const WORKFLOW_URL = 'https://api.github.com/repos/newsedition1-pixel/news-edition/actions/workflows/quote-cards.yml/dispatches'

/**
 * Starts one statement card run (vercel.json: every 15 minutes; each run cards the newest fresh statement, if there is one). Like the newsroom timer, it only asks GitHub to run
 * quote-cards.yml with `scheduled: true`; the repository variable QUOTE_CARDS=off stops the runs there. Needs NEWSROOM_GITHUB_TOKEN.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'quote-cards.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const token = process.env.NEWSROOM_GITHUB_TOKEN
  if (!token) return NextResponse.json({ error: 'NEWSROOM_GITHUB_TOKEN is not set' }, { status: 503 })
  try {
    const res = await fetch(WORKFLOW_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'master', inputs: { scheduled: 'true' } }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      console.error('Quote cards dispatch failed:', res.status, (await res.text()).slice(0, 300))
      return NextResponse.json({ error: 'GitHub refused the run', status: res.status }, { status: 502 })
    }
    return NextResponse.json({ started: true }, { status: 202 })
  } catch (error) {
    console.error('Quote cards dispatch error:', error)
    return NextResponse.json({ error: 'Could not reach GitHub' }, { status: 502 })
  }
}
