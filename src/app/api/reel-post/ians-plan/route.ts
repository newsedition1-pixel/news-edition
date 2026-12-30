import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { askJson } from '@/lib/social/xwriter'
import { checkPlan, planPrompt, type IansPlanClip, type IansPlanKind } from '@/lib/reel/iansPlan'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST from `ians-auto.yml`: { kind: 'pair' | 'roundup', clips: [{ id, title, text }] } → { plan: { ids, hook, outro } } or
 * { skip } (30 Dec 2026 growth plan, owner "haan krdo"). One short model call, a fraction of a rupee.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let kind: IansPlanKind
  let clips: IansPlanClip[]
  try {
    const body = (await request.json()) as { kind?: unknown; clips?: unknown }
    kind = body.kind === 'roundup' ? 'roundup' : 'pair'
    clips = (Array.isArray(body.clips) ? body.clips : [])
      .map((c) => c as Record<string, unknown>)
      .filter((c) => typeof c.id === 'string' && typeof c.title === 'string')
      .slice(0, 30)
      .map((c) => ({ id: String(c.id).slice(0, 40), title: String(c.title).slice(0, 200), text: typeof c.text === 'string' ? c.text.slice(0, 400) : undefined }))
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  if (clips.length < 2) return NextResponse.json({ skip: 'too few clips' })
  const p = planPrompt(kind, clips)
  const raw = await askJson([{ role: 'system', content: p.system }, { role: 'user', content: p.user }], 300)
  let parsed: unknown = null
  try {
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    parsed = null
  }
  const plan = checkPlan(kind, parsed, clips)
  return NextResponse.json(plan ? { plan } : { skip: 'no group of clips passed the checks' }, { headers: { 'Cache-Control': 'no-store' } })
}
