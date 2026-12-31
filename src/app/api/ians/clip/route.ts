import { NextRequest, NextResponse } from 'next/server'
import { authoriseAnyCron } from '@/lib/news/cronGate'
import { getSetting, setSetting } from '@/lib/settings'
import { CLIP_QUEUE_KEY, clipLaneOn, mergeClip, parseQueue, readClipPost } from '@/lib/ians/clipQueue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST from ians-auto.yml (stage "picked": the clip's Hindi headline and IANS's text) and reel-post.yml (stage "ready": the web
 * video, poster and frame in the site's Blob store, the words spoken, the YouTube id). Queues the clip for an article
 * (owner 31 Dec 2026; lib/ians/clipQueue.ts). IANS_ARTICLES=off on the site answers "skip" and queues nothing.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseAnyCron(request.headers, ['reel-post.yml', 'ians-auto.yml'])
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  if (!clipLaneOn(process.env.IANS_ARTICLES)) return NextResponse.json({ skip: 'clip articles are off (IANS_ARTICLES=off)' })
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  const read = readClipPost(body)
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 })
  const queue = mergeClip(parseQueue(await getSetting(CLIP_QUEUE_KEY)), read.post, new Date())
  await setSetting(CLIP_QUEUE_KEY, JSON.stringify(queue))
  const entry = queue.find((e) => e.slug === read.post.slug)
  return NextResponse.json({ ok: true, status: entry?.status ?? 'waiting', queued: queue.filter((e) => e.status === 'ready').length })
}
