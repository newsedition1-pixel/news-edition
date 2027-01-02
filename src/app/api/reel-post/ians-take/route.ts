import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { checkContext, checkTake, namedHeadline, takePrompt } from '@/lib/reel/iansTake'
import { askWords } from '@/lib/video/quality'
import { readHeard } from '@/lib/video/qualityPure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST from `ians-auto.yml` (ians/package.mjs): { title, text, segments: [{ start, end, text }], maxSeconds } → { take: { start,
 * end, headline } }, the complete statement of a clip that goes into a news package, or { why } when it has none (owner 1 Jan
 * 2027). One short model call, about 30 paise. With alone: true (a single Reel, ians/auto.mjs) the headline names whom the statement is
 * about, and take.context holds one sentence of background for the post; file: who speaks on what, by the agency's file name.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const pieces = readHeard(body?.segments)
  const maxSeconds = Math.min(60, Math.max(6, Number(body?.maxSeconds) || 15))
  if (typeof body?.title !== 'string' || !pieces.length) return NextResponse.json({ error: 'title and segments are required' }, { status: 400 })
  const alone = body.alone === true
  const text = typeof body.text === 'string' ? body.text : ''
  const file = typeof body.file === 'string' && /^[a-z0-9 ]{5,80}$/.test(body.file) ? body.file : ''
  const p = takePrompt(body.title.slice(0, 300), text, pieces, maxSeconds, alone, file)
  const raw = await askWords(p.system, p.user)
  const r = raw ? checkTake(raw, pieces, maxSeconds, alone) : { why: 'no answer from the model' }
  if (alone && 'take' in r) r.take.headline = namedHeadline(r.take.headline, (raw as { speaker?: unknown }).speaker, `${body.title} ${text}`, file)
  if (alone && 'take' in r) r.take.context = checkContext((raw as { context?: unknown }).context, `${body.title} ${text}`)
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } })
}
