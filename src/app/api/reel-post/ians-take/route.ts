import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { checkTake, takePrompt } from '@/lib/reel/iansTake'
import { askWords } from '@/lib/video/quality'
import { readHeard } from '@/lib/video/qualityPure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST from `ians-auto.yml` (ians/package.mjs): { title, text, segments: [{ start, end, text }], maxSeconds } → { take: { start,
 * end, headline } }, the complete statement of a clip that goes into a news package, or { why } when it has none (owner 1 Jan
 * 2027). One short model call, about 30 paise.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const pieces = readHeard(body?.segments)
  const maxSeconds = Math.min(60, Math.max(6, Number(body?.maxSeconds) || 15))
  if (typeof body?.title !== 'string' || !pieces.length) return NextResponse.json({ error: 'title and segments are required' }, { status: 400 })
  const p = takePrompt(body.title.slice(0, 300), typeof body.text === 'string' ? body.text : '', pieces, maxSeconds)
  const raw = await askWords(p.system, p.user)
  return NextResponse.json(raw ? checkTake(raw, pieces, maxSeconds) : { why: 'no answer from the model' }, { headers: { 'Cache-Control': 'no-store' } })
}
