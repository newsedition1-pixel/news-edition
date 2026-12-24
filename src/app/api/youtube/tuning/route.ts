import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { getSetting, setSetting } from '@/lib/settings'
import { computeTuning, parseTuning, TUNING_KEY, type TunerVideo } from '@/lib/youtube/tuning'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

function cleanVideos(raw: unknown): TunerVideo[] {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, 500)
    .map((x) => x as Record<string, unknown>)
    .filter((x) => typeof x.id === 'string' && typeof x.title === 'string' && typeof x.publishedAt === 'string')
    .map((x) => ({
      id: String(x.id).slice(0, 20),
      title: String(x.title).slice(0, 200),
      publishedAt: String(x.publishedAt).slice(0, 40),
      views: Math.max(0, Number(x.views) || 0),
      likes: Math.max(0, Number(x.likes) || 0),
      durationS: Math.max(0, Number(x.durationS) || 0),
    }))
}

/**
 * The daily YouTube tuner (yt-tuner.yml, owner 24 Dec 2026): POST the channel's recent uploads with their public counts; the
 * site works out the weights (src/lib/youtube/tuning.ts), keeps them in the settings table and returns them with a short report.
 * GET returns the latest weights.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'yt-tuner.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401, headers: NO_STORE })
  const body = (await request.json().catch(() => ({}))) as { videos?: unknown }
  const videos = cleanVideos(body.videos)
  if (videos.length === 0) return NextResponse.json({ error: 'no videos' }, { status: 400, headers: NO_STORE })
  const tuning = computeTuning(videos)
  await setSetting(TUNING_KEY, JSON.stringify(tuning))
  return NextResponse.json({ tuning }, { headers: NO_STORE })
}

export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'yt-tuner.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401, headers: NO_STORE })
  return NextResponse.json({ tuning: parseTuning(await getSetting(TUNING_KEY)) }, { headers: NO_STORE })
}
