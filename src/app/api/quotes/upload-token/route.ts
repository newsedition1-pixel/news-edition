import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { isQuotePath, quoteUploadToken } from '@/lib/quotes/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST { pathname: "quotes/YYYY-MM-DD/<id>-poster.jpg" | "...-reel.mp4" } -> { token } for the `quote-cards.yml` workflow. */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'quote-cards.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let pathname: unknown
  try {
    pathname = ((await request.json()) as { pathname?: unknown }).pathname
  } catch {
    return NextResponse.json({ error: 'Send JSON with "pathname".' }, { status: 400 })
  }
  if (typeof pathname !== 'string' || !isQuotePath(pathname)) return NextResponse.json({ error: 'pathname must look like quotes/YYYY-MM-DD/<id>-poster.jpg or -reel.mp4' }, { status: 400 })
  const token = await quoteUploadToken(pathname)
  if (!token) return NextResponse.json({ error: 'Vercel Blob is not connected (BLOB_READ_WRITE_TOKEN)' }, { status: 503 })
  return NextResponse.json({ token })
}
