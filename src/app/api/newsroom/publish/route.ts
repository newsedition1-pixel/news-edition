import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { newsroomPublish, type PublishInput } from '@/lib/newsroom/run'
import { hasPass, NO_PASS } from '@/lib/video/pass'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/**
 * POST JSON from the `newsroom.yml` workflow, one upload at a time: the 16:9 video to the Facebook Page, a vertical
 * clip as an Instagram Reel or to X, Telegram or LinkedIn, finishing a Reel that was still processing, or a note of its YouTube uploads.
 * Posts only when the site's social posting is on, and records every result in the newsroom log.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  const articleId = Number(body.articleId)
  const lang = body.lang
  if (!Number.isInteger(articleId) || articleId <= 0 || (lang !== 'hi' && lang !== 'en')) return NextResponse.json({ error: 'articleId and lang are required' }, { status: 400 })
  const target = body.target
  const TARGETS = ['facebook', 'instagram', 'finish', 'record', 'x', 'telegram', 'linkedin', 'story'] as const
  if (!TARGETS.includes(target as (typeof TARGETS)[number])) return NextResponse.json({ error: `target must be one of ${TARGETS.join(', ')}` }, { status: 400 })
  const key = str(body.key, 40)
  if (!key || !/^[a-z0-9-]+$/.test(key)) return NextResponse.json({ error: 'key is required' }, { status: 400 })
  // Every target but the note of YouTube uploads posts a video: only one that passed the quality gate (owner 1 Jan 2027).
  if (target !== 'record' && !hasPass(`newsroom-${articleId}`, body.pass)) return NextResponse.json({ result: { ok: false, skipped: NO_PASS }, results: {} })
  const youtube: Record<string, { id: string; privacy: string }> = {}
  if (body.youtube && typeof body.youtube === 'object') {
    for (const [k, v] of Object.entries(body.youtube as Record<string, unknown>).slice(0, 8)) {
      const o = (v ?? {}) as Record<string, unknown>
      const id = str(o.id, 40)
      if (/^[a-z0-9-]{1,40}$/.test(k) && id) youtube[k] = { id, privacy: str(o.privacy, 12) ?? 'private' }
    }
  }
  const input: PublishInput = {
    articleId,
    lang,
    target: target as PublishInput['target'],
    key,
    url: str(body.url, 500),
    container: str(body.container, 64),
    title: str(body.title, 250),
    caption: str(body.caption, 2200),
    youtube,
    cover: str(body.cover, 500),
    desk: body.desk === 'haryana' ? 'haryana' : undefined,
    aiNote: body.aiNote === false ? false : undefined,
    seconds: typeof body.seconds === 'number' ? body.seconds : undefined,
  }
  try {
    return NextResponse.json(await newsroomPublish(input))
  } catch (error) {
    console.error('Newsroom publish error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
