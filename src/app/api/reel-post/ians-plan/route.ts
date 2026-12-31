import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { askJson } from '@/lib/social/xwriter'
import { applyFacts, checkPlan, factPrompt, planPrompt, planSkip, type IansPlanClip, type IansPlanKind } from '@/lib/reel/iansPlan'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST from `ians-auto.yml`: { kind: 'pair' | 'roundup', clips: [{ id, title, text }] } → { plan: { ids, hook, outro } } or
 * { skip } (30 Dec 2026 growth plan, owner "haan krdo"). Since 31 Dec 2026 the plan also carries the narrator's intro and links,
 * fact-checked by a second call against the clips (unsupported lines dropped). Two short model calls, under a rupee.
 * `note`: why the quality check rejected the last version (1 Jan 2027). kind 'top': the biggest stories from anywhere.
 * kind 'bulletin' (31 Dec 2026): the evening long UP bulletin, 5 to 10 clips (ians/bulletin.mjs).
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let kind: IansPlanKind
  let clips: IansPlanClip[]
  let note = ''
  try {
    const body = (await request.json()) as { kind?: unknown; clips?: unknown; note?: unknown }
    kind = body.kind === 'roundup' || body.kind === 'top' || body.kind === 'bulletin' ? body.kind : 'pair'
    note = typeof body.note === 'string' ? body.note.slice(0, 500) : ''
    clips = (Array.isArray(body.clips) ? body.clips : [])
      .map((c) => c as Record<string, unknown>)
      .filter((c) => typeof c.id === 'string' && typeof c.title === 'string')
      .slice(0, 30)
      .map((c) => ({ id: String(c.id).slice(0, 40), title: String(c.title).slice(0, 200), text: typeof c.text === 'string' ? c.text.slice(0, 400) : undefined }))
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  if (clips.length < 2) return NextResponse.json({ skip: 'too few clips' })
  const p = planPrompt(kind, clips, note)
  const raw = await askJson([{ role: 'system', content: p.system }, { role: 'user', content: p.user }], kind === 'bulletin' ? 1200 : 600)
  let parsed: unknown = null
  try {
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    parsed = null
  }
  let plan = checkPlan(kind, parsed, clips)
  if (plan && (plan.intro || plan.links.some(Boolean))) {
    const f = factPrompt(plan, clips)
    const checked = await askJson([{ role: 'system', content: f.system }, { role: 'user', content: f.user }], kind === 'bulletin' ? 300 : 150)
    let verdict: unknown = null
    try {
      verdict = checked ? JSON.parse(checked) : null
    } catch {
      verdict = null
    }
    plan = applyFacts(plan, verdict)
  }
  const body = plan ? { plan } : { skip: 'no group of clips passed the checks', why: planSkip(kind, parsed, clips) }
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } })
}
