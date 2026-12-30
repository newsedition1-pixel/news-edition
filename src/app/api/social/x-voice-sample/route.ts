import { put } from '@vercel/blob'
import { NextResponse } from 'next/server'
import { TTS_STYLE_HINDI } from '@/lib/social/xwriter'
import { REALTIME_VOICES, pcmToWav, readingMatch, realtimeSpeak, REALTIME_TTS_DEFAULT } from '@/lib/social/xvoice'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

// TEMPORARY (30 Dec 2026): a test clip of the new X video voice on the preview deployment only. Removed before merge.
const SAMPLE =
  'उत्तर प्रदेश में घने कोहरे के कारण कई ट्रेनें देरी से चल रही हैं। मौसम विभाग ने अगले दो दिन के लिए चेतावनी जारी की है। ' +
  'लखनऊ और कानपुर में दृश्यता पचास मीटर से कम रही। यात्रियों से सफ़र से पहले ट्रेन की स्थिति जांचने को कहा गया है।'

async function store(name: string, body: Buffer, contentType: string): Promise<string> {
  const blob = await put(`x-voice-test/${name}`, body, { access: 'public', addRandomSuffix: true, contentType })
  return blob.url
}

async function realtimeClip(key: string, voice: string) {
  const said = await realtimeSpeak({ key, model: REALTIME_TTS_DEFAULT, voice, text: SAMPLE, style: TTS_STYLE_HINDI })
  if (!said) return { voice, error: 'realtime failed (see logs)' }
  return {
    voice,
    seconds: +(said.pcm.byteLength / 48_000).toFixed(1),
    match: +readingMatch(SAMPLE, said.transcript).toFixed(3),
    transcript: said.transcript,
    url: await store(`new-${voice}.wav`, Buffer.from(pcmToWav(said.pcm)), 'audio/wav'),
  }
}

async function oldClip(key: string) {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: 'onyx', input: SAMPLE, response_format: 'mp3', instructions: TTS_STYLE_HINDI }),
  })
  if (!res.ok) return { voice: 'onyx (old)', error: `status ${res.status}` }
  return { voice: 'onyx (old)', url: await store('old-onyx.mp3', Buffer.from(await res.arrayBuffer()), 'audio/mpeg') }
}

export async function GET() {
  if (process.env.VERCEL_ENV !== 'preview') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const key = process.env.OPENAI_API_KEY
  if (!key) return NextResponse.json({ error: 'no key' }, { status: 500 })
  const voices = REALTIME_VOICES.filter((v) => v === 'cedar' || v === 'ash')
  const clips = await Promise.all([...voices.map((v) => realtimeClip(key, v)), oldClip(key)])
  return NextResponse.json({ sample: SAMPLE, clips })
}
