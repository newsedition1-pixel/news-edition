import { NextRequest, NextResponse } from 'next/server'
import { TTS_STYLE_HINDI } from '@/lib/social/xwriter'
import { REALTIME_VOICES, pcmToWav, readingMatch, realtimeSpeak, REALTIME_TTS_DEFAULT } from '@/lib/social/xvoice'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

// TEMPORARY (30 Dec 2026): a test clip of the new X video voice on the preview deployment only. Removed before merge.
const SAMPLE =
  'उत्तर प्रदेश में घने कोहरे के कारण कई ट्रेनें देरी से चल रही हैं। मौसम विभाग ने अगले दो दिन के लिए चेतावनी जारी की है। ' +
  'लखनऊ और कानपुर में दृश्यता पचास मीटर से कम रही। यात्रियों से सफ़र से पहले ट्रेन की स्थिति जांचने को कहा गया है।'

export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const key = process.env.OPENAI_API_KEY
  if (!key) return NextResponse.json({ error: 'no key' }, { status: 500 })
  if (request.nextUrl.searchParams.get('old') === '1') {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: 'onyx', input: SAMPLE, response_format: 'mp3', instructions: TTS_STYLE_HINDI }),
    })
    return new NextResponse(await res.arrayBuffer(), { status: res.status, headers: { 'Content-Type': 'audio/mpeg' } })
  }
  const asked = request.nextUrl.searchParams.get('voice') ?? 'cedar'
  const voice = (REALTIME_VOICES as readonly string[]).includes(asked) ? asked : 'cedar'
  const said = await realtimeSpeak({ key, model: REALTIME_TTS_DEFAULT, voice, text: SAMPLE, style: TTS_STYLE_HINDI })
  if (!said) return NextResponse.json({ error: 'realtime failed (see logs)' }, { status: 502 })
  return new NextResponse(Buffer.from(pcmToWav(said.pcm)), {
    headers: {
      'Content-Type': 'audio/wav',
      'X-Voice-Match': readingMatch(SAMPLE, said.transcript).toFixed(3),
      'X-Voice-Transcript': encodeURIComponent(said.transcript.slice(0, 1500)),
    },
  })
}
