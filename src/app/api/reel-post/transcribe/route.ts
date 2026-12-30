import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { captionSegments, MAX_AUDIO_BYTES } from '@/lib/reel/transcribePure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST from `reel-post.yml` (IANS statement Reels) and `newsroom.yml` (IANS footage in news packages): { audio: base64 MP3 } →
 * { segments: [{ start, end, text }] }, the Hindi words spoken in the clip with their times, for on-screen captions
 * (30 Dec 2026 growth plan, owner "haan krdo"). OpenAI whisper-1, about $0.006 a minute of audio. REEL_CAPTIONS=off stops it.
 */
export async function POST(request: NextRequest) {
  let auth = await authoriseCron(request.headers, 'reel-post.yml')
  if (!auth.ok) {
    const pkg = await authoriseCron(request.headers, 'newsroom.yml')
    if (pkg.ok) auth = pkg
  }
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  if ((process.env.REEL_CAPTIONS ?? '').trim().toLowerCase() === 'off') return NextResponse.json({ skip: 'captions are off (REEL_CAPTIONS=off)' })
  const key = process.env.OPENAI_API_KEY
  if (!key) return NextResponse.json({ skip: 'OPENAI_API_KEY is not set' })
  let audio: Buffer
  try {
    const body = (await request.json()) as { audio?: unknown }
    if (typeof body.audio !== 'string') throw new Error('no audio')
    audio = Buffer.from(body.audio, 'base64')
  } catch {
    return NextResponse.json({ error: 'Send JSON with audio (base64 MP3).' }, { status: 400 })
  }
  if (audio.byteLength < 1000 || audio.byteLength > MAX_AUDIO_BYTES) return NextResponse.json({ error: 'audio too small or too large' }, { status: 400 })
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/mpeg' }), 'clip.mp3')
  form.append('model', 'whisper-1')
  form.append('language', 'hi')
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'segment')
  try {
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(90_000) })
    if (!res.ok) {
      console.warn(`Reel captions: speech-to-text answered ${res.status}`)
      return NextResponse.json({ skip: `speech-to-text answered ${res.status}` })
    }
    return NextResponse.json({ segments: captionSegments(await res.json()) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Reel captions error:', error)
    return NextResponse.json({ skip: 'speech-to-text failed' })
  }
}
