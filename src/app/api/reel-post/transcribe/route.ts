import { NextRequest, NextResponse } from 'next/server'
import { authoriseAnyCron } from '@/lib/news/cronGate'
import { captionSegments } from '@/lib/reel/transcribePure'
import { listen, readParts } from '@/lib/video/quality'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST from `reel-post.yml` (IANS statement Reels) and `ians-auto.yml` (IANS news packages): { title, parts: [{ start, end,
 * mp3 }] } → { segments: [{ start, end, text }] }, the Hindi words spoken in the clip with their times, for on-screen captions
 * (30 Dec 2026 growth plan, owner "haan krdo"). OpenAI gpt-transcribe, $0.0045 a minute of audio. REEL_CAPTIONS=off stops it.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseAnyCron(request.headers, ['reel-post.yml', 'ians-auto.yml'])
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  if ((process.env.REEL_CAPTIONS ?? '').trim().toLowerCase() === 'off') return NextResponse.json({ skip: 'captions are off (REEL_CAPTIONS=off)' })
  if (!process.env.OPENAI_API_KEY) return NextResponse.json({ skip: 'OPENAI_API_KEY is not set' })
  const body = (await request.json().catch(() => null)) as { parts?: unknown; title?: unknown } | null
  const parts = readParts(body?.parts)
  if (!parts) return NextResponse.json({ error: 'Send JSON with parts: [{ start, end, mp3 }].' }, { status: 400 })
  try {
    const heard = await listen(parts, typeof body?.title === 'string' ? body.title : '')
    return NextResponse.json({ segments: captionSegments({ segments: heard }) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.warn(`Reel captions: ${error instanceof Error ? error.message : 'speech-to-text failed'}`)
    return NextResponse.json({ skip: 'speech-to-text failed' })
  }
}
