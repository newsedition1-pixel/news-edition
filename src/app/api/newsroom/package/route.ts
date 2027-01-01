import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { newsroomPackage } from '@/lib/newsroom/packageRun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * The 3D news package, called only by the `newsroom.yml` workflow (GitHub OIDC; or the CRON_SECRET).
 * GET answers with the next story, its checked package script and the upload words, or `{ skip }`.
 * ?desk=haryana takes only Haryana articles (a Haryana slot without footage, 1 Jan 2027).
 * ?again=1: another story for the same slot, when the quality check refused the first video.
 * ?test=1 reserves nothing, so a test run does not use up a story.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  try {
    return NextResponse.json(await newsroomPackage({ test: request.nextUrl.searchParams.get('test') === '1', again: request.nextUrl.searchParams.get('again') === '1', desk: request.nextUrl.searchParams.get('desk') === 'haryana' ? 'haryana' : undefined }))
  } catch (error) {
    console.error('Newsroom package error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
