import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { isNewsroomPath, newsroomUploadToken } from '@/lib/newsroom/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST { pathname: "newsroom/2026-12-20/<slug>-long.mp4" } -> { token }: a one-hour client token that lets the
 * `newsroom.yml` workflow put that one MP4 in the site's Blob store (Instagram and Facebook fetch videos by URL).
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let pathname: unknown
  try {
    pathname = ((await request.json()) as { pathname?: unknown }).pathname
  } catch {
    return NextResponse.json({ error: 'Send JSON with "pathname".' }, { status: 400 })
  }
  if (typeof pathname !== 'string' || !isNewsroomPath(pathname)) return NextResponse.json({ error: 'pathname must look like newsroom/YYYY-MM-DD/<slug>-long.mp4 (or <slug>-cover.jpg)' }, { status: 400 })
  const token = await newsroomUploadToken(pathname)
  if (!token) return NextResponse.json({ error: 'Vercel Blob is not connected (BLOB_READ_WRITE_TOKEN)' }, { status: 503 })
  return NextResponse.json({ token })
}
