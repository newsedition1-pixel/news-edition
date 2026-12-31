import { NextRequest, NextResponse } from 'next/server'
import { listen, reviewVideo } from '@/lib/video/quality'
import { readHeard, readMeasured, readMeta } from '@/lib/video/qualityPure'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Test only, never merged: runs the gate on the measured old videos of the branch quality-gate-data. Writes nothing, posts nothing. */
export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview') return new NextResponse(null, { status: 404 })
  const name = request.nextUrl.searchParams.get('case') ?? ''
  if (!/^[a-z0-9-]{3,80}$/.test(name)) return NextResponse.json({ error: 'case' }, { status: 400 })
  const res = await fetch(`https://raw.githubusercontent.com/newsedition1-pixel/news-edition/quality-gate-data/${name}.json`, { cache: 'no-store' })
  if (!res.ok) return NextResponse.json({ error: `case ${res.status}` }, { status: 404 })
  const c = await res.json()
  const meta = readMeta(c.meta)
  const m = readMeasured(c.measured)
  if (!meta || !m) return NextResponse.json({ error: 'bad case' }, { status: 400 })
  const q = request.nextUrl.searchParams
  try {
    const parts = ((c.parts ?? []) as { start: number; end: number; mp3: string }[]).map((p) => ({ start: p.start, end: p.end, mp3: Buffer.from(p.mp3, 'base64') }))
    const heard = c.segments ? readHeard(c.segments) : meta.kind === 'card' ? [] : await listen(parts, meta.title)
    const r = await reviewVideo(meta, m, heard, c.sheets ?? [], { model: q.get('model') ?? undefined, effort: q.get('effort') ?? undefined })
    return NextResponse.json({ name, title: meta.title, ...r, heard })
  } catch (e) {
    return NextResponse.json({ name, error: String(e) }, { status: 500 })
  }
}
