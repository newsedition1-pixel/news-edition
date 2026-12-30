import { NextRequest, NextResponse } from 'next/server'
import { authoriseAnyCron } from '@/lib/news/cronGate'
import { reelUploadToken } from '@/lib/reel/post'
import { isReelBlobPath } from '@/lib/reel/postPure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST { pathname: "reels/YYYY-MM-DD/<slug>.mp4" } -> { token } for the `reel-post.yml` workflow. */
export async function POST(request: NextRequest) {
  // IANS packages (ians-auto.yml, 30 Dec 2026) are posted by the same steps as a Reel.
  const auth = await authoriseAnyCron(request.headers, ['reel-post.yml', 'ians-auto.yml'])
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let pathname: unknown
  try {
    pathname = ((await request.json()) as { pathname?: unknown }).pathname
  } catch {
    return NextResponse.json({ error: 'Send JSON with "pathname".' }, { status: 400 })
  }
  if (typeof pathname !== 'string' || !isReelBlobPath(pathname)) return NextResponse.json({ error: 'pathname must look like reels/YYYY-MM-DD/<slug>.mp4 (or <slug>-cover.jpg)' }, { status: 400 })
  const token = await reelUploadToken(pathname)
  if (!token) return NextResponse.json({ error: 'Vercel Blob is not connected (BLOB_READ_WRITE_TOKEN)' }, { status: 503 })
  return NextResponse.json({ token })
}
