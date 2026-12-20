import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { dispatchBody, slotLang } from '@/lib/newsroom/slots'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const WORKFLOW_URL = 'https://api.github.com/repos/newsedition1-pixel/news-edition/actions/workflows/newsroom.yml/dispatches'

/**
 * Starts one daily newsroom video (owner 20 Dec 2026: GitHub's own timer skipped the 14:00 IST run, so the site's
 * Vercel cron now starts the three slots, vercel.json). Vercel calls it with `Authorization: Bearer <CRON_SECRET>`
 * and the `x-vercel-cron-schedule` header; the slot decides the language (lib/newsroom/slots.ts).
 *
 * It only asks GitHub to run newsroom.yml with `scheduled: true`; the workflow itself still checks the
 * NEWSROOM_ENABLED and NEWSROOM_PUBLISH repository variables, so turning the newsroom off stays a GitHub switch.
 * Needs NEWSROOM_GITHUB_TOKEN: a fine-grained token for this repository with Actions read and write.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })

  const lang = slotLang(request.headers.get('x-vercel-cron-schedule'), request.nextUrl.searchParams.get('lang'))
  if (!lang) return NextResponse.json({ error: 'No newsroom slot: expected a slot schedule or ?lang=hi|en' }, { status: 400 })

  const token = process.env.NEWSROOM_GITHUB_TOKEN
  if (!token) return NextResponse.json({ error: 'NEWSROOM_GITHUB_TOKEN is not set' }, { status: 503 })

  try {
    const res = await fetch(WORKFLOW_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(dispatchBody(lang)),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300)
      console.error('Newsroom dispatch failed:', res.status, detail)
      return NextResponse.json({ error: 'GitHub refused the run', status: res.status }, { status: 502 })
    }
    return NextResponse.json({ started: true, lang }, { status: 202 })
  } catch (error) {
    console.error('Newsroom dispatch error:', error)
    return NextResponse.json({ error: 'Could not reach GitHub' }, { status: 502 })
  }
}
