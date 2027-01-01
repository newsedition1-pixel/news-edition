import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { iansCronMode } from '@/lib/ians/cronMode'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const WORKFLOW_URL = 'https://api.github.com/repos/newsedition1-pixel/news-edition/actions/workflows/ians-auto.yml/dispatches'

/**
 * Starts ians-auto.yml from the site's timer (vercel.json), like the newsroom and the statement cards. GitHub's own schedule
 * dropped nearly every IANS run (31 Dec 2026: three runs on 30 Dec, all hours late, none from 3:24 AM to 10:45 AM IST), so
 * no IANS clip went out. Every 15 minutes from 7:30 AM to 11:15 PM IST: the hourly statement Reel at :00 IST, the news packages
 * at 11:30 AM, 5:30 PM and 9:30 PM IST, the Haryana packages at 7:30 AM and 2:15 PM IST, the long UP bulletin at 10:15 PM IST (31 Dec 2026), and the breaking fast lane at the other quarters (lib/ians/cronMode.ts). The repository
 * variables (IANS_VIDEO, IANS_AUTO, IANS_BREAKING, IANS_PACKAGES, IANS_HARYANA) still decide in the workflow whether anything is posted.
 * Needs NEWSROOM_GITHUB_TOKEN.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const mode = iansCronMode(new Date())
  if (!mode) return NextResponse.json({ skipped: 'outside the IANS hours (7:30 AM to 11:15 PM IST)' })
  const token = process.env.NEWSROOM_GITHUB_TOKEN
  if (!token) return NextResponse.json({ error: 'NEWSROOM_GITHUB_TOKEN is not set' }, { status: 503 })
  try {
    const res = await fetch(WORKFLOW_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'master', inputs: { mode } }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      console.error('IANS dispatch failed:', res.status, (await res.text()).slice(0, 300))
      return NextResponse.json({ error: 'GitHub refused the run', status: res.status }, { status: 502 })
    }
    return NextResponse.json({ started: true, mode }, { status: 202 })
  } catch (error) {
    console.error('IANS dispatch error:', error)
    return NextResponse.json({ error: 'Could not reach GitHub' }, { status: 502 })
  }
}
