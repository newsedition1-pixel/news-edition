import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { isMagazineCoverPath, isMagazinePath } from '@/lib/magazine/issue'
import { magazineUploadToken } from '@/lib/magazine/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST { pathname: "magazine/2026-12/newsedition-magazine-december-2026.pdf" } -> { token }: a one-hour Blob token for that one PDF,
 * or for its web cover "magazine/2026-12/cover-december-2026.jpg" (only `magazine.yml`).
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'magazine.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const pathname = ((await request.json().catch(() => ({}))) as { pathname?: unknown }).pathname
  if (typeof pathname !== 'string' || !(isMagazinePath(pathname) || isMagazineCoverPath(pathname))) return NextResponse.json({ error: 'pathname must look like magazine/YYYY-MM/newsedition-magazine-<month>-<year>.pdf or magazine/YYYY-MM/cover-<month>-<year>.jpg' }, { status: 400 })
  const token = await magazineUploadToken(pathname)
  if (!token) return NextResponse.json({ error: 'Vercel Blob is not connected (BLOB_READ_WRITE_TOKEN)' }, { status: 503 })
  return NextResponse.json({ token })
}
