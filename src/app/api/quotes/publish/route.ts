import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { quotesPublish, type QuotePublishInput } from '@/lib/quotes/run'
import { hasPass, NO_PASS } from '@/lib/video/pass'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const TARGETS = ['instagram-image', 'instagram-reel', 'facebook-photo', 'facebook-video', 'x-image', 'x-video', 'telegram-photo', 'telegram-video', 'linkedin-image', 'linkedin-video', 'finish', 'record'] as const
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/** POST from `quote-cards.yml`: one post of a statement card (poster or Reel) to Instagram, Facebook, X, Telegram or LinkedIn, or a note of YouTube uploads. */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'quote-cards.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  const id = str(body.id, 40)
  const key = str(body.key, 40)
  const target = body.target as QuotePublishInput['target']
  if (!id || !/^[a-z0-9-]+$/.test(id) || !key || !/^[a-z0-9-]+$/.test(key) || !TARGETS.includes(target)) return NextResponse.json({ error: 'id, key and target are required' }, { status: 400 })
  // A card's video (and finishing one, `finish`) needs its pass from the quality gate (owner 1 Jan 2027); posters are pictures.
  if (/-(reel|video)$|^finish$/.test(target) && !hasPass(`card-${id}`, body.pass)) return NextResponse.json({ result: { ok: false, skipped: NO_PASS } })
  const youtube: Record<string, { id: string; privacy: string }> = {}
  if (body.youtube && typeof body.youtube === 'object') {
    for (const [k, v] of Object.entries(body.youtube as Record<string, unknown>).slice(0, 4)) {
      const o = (v ?? {}) as Record<string, unknown>
      const vid = str(o.id, 40)
      if (/^[a-z0-9-]{1,40}$/.test(k) && vid) youtube[k] = { id: vid, privacy: str(o.privacy, 12) ?? 'private' }
    }
  }
  try {
    return NextResponse.json(await quotesPublish({ id, key, target, url: str(body.url, 500), container: str(body.container, 64), caption: str(body.caption, 2200), youtube }))
  } catch (error) {
    console.error('Quote card publish error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
