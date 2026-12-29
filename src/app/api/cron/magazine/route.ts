import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const WORKFLOW_URL = 'https://api.github.com/repos/newsedition1-pixel/news-edition/actions/workflows/magazine.yml/dispatches'

/**
 * Starts the monthly magazine (owner 29 Dec 2026: "1st jan se every month morning 9 AM par magzine create kr deni hai"). The
 * site's Vercel cron calls it at 8:15 AM IST on the 1st (vercel.json) so the PDF is ready by about 9 AM; GitHub's own timer is
 * only a back-up, since it can start late. Uses NEWSROOM_GITHUB_TOKEN (Actions read and write on this repository).
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'magazine.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const token = process.env.NEWSROOM_GITHUB_TOKEN
  if (!token) return NextResponse.json({ error: 'NEWSROOM_GITHUB_TOKEN is not set' }, { status: 503 })
  const res = await fetch(WORKFLOW_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'master', inputs: { scheduled: 'true' } }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null)
  if (!res?.ok) return NextResponse.json({ error: 'GitHub refused the run', status: res?.status ?? 0 }, { status: 502 })
  return NextResponse.json({ started: true }, { status: 202 })
}
