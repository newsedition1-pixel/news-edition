import { NextRequest, NextResponse } from 'next/server'
import { authoriseAnyCron } from '@/lib/news/cronGate'
import { reelPublish } from '@/lib/reel/post'
import { REEL_POST_TARGETS, type ReelPostTarget } from '@/lib/reel/postPure'
import { hasPass, NO_PASS } from '@/lib/video/pass'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined)

/** POST from `reel-post.yml`: one post of a daily Reel to Instagram or Facebook ({ slug, target, url | container, caption, test }), or `story`: the posted Reel may become a story. */
export async function POST(request: NextRequest) {
  // IANS packages (ians-auto.yml, 30 Dec 2026) are posted by the same steps as a Reel.
  const auth = await authoriseAnyCron(request.headers, ['reel-post.yml', 'ians-auto.yml'])
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  const slug = str(body.slug, 200)?.trim()
  const target = body.target as ReelPostTarget
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !REEL_POST_TARGETS.includes(target)) return NextResponse.json({ error: 'slug and target are required' }, { status: 400 })
  // Only a video that passed the quality gate is posted (owner 1 Jan 2027, /api/video-check); a test run posts nothing.
  if (body.test !== true && !hasPass(slug, body.pass)) return NextResponse.json({ result: { ok: false, skipped: NO_PASS }, state: {} })
  try {
    return NextResponse.json(await reelPublish({ slug, target, url: str(body.url, 500), container: str(body.container, 64), caption: str(body.caption, 2400), cover: str(body.cover, 500), title: str(body.title, 300), graphic: str(body.graphic, 20), seconds: typeof body.seconds === 'number' ? body.seconds : undefined, test: body.test === true }))
  } catch (error) {
    console.error('Reel publish error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
