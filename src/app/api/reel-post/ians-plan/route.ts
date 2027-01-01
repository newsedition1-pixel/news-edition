import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { askJson } from '@/lib/social/xwriter'
import { applyFacts, checkPlan, factPrompt, planPrompt, planSkip, type IansPlanClip, type IansPlanKind } from '@/lib/reel/iansPlan'
import { applyBulletinFacts, bulletinFactPrompt, bulletinPrompt, checkBulletin } from '@/lib/reel/bulletinPlan'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120 // the bulletin's plan writes ten scripts

/**
 * POST from `ians-auto.yml`: { kind: 'pair' | 'roundup', clips: [{ id, title, text }] } → { plan: { ids, hook, outro } } or
 * { skip } (30 Dec 2026 growth plan, owner "haan krdo"). Since 31 Dec 2026 the plan also carries the narrator's intro and links,
 * fact-checked by a second call against the clips (unsupported lines dropped). Two short model calls, under a rupee.
 * kind 'bulletin' (v2, 1 Jan 2027): the evening UP bulletin, UP stories only, a TV script per story with the speaker's name and
 * post, checked against each clip (lib/reel/bulletinPlan.ts; ians/bulletin.mjs).
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let kind: IansPlanKind | 'bulletin'
  let clips: IansPlanClip[]
  let note = ''
  try {
    const body = (await request.json()) as { kind?: unknown; clips?: unknown; note?: unknown }
    kind = body.kind === 'roundup' || body.kind === 'bulletin' ? body.kind : 'pair'
    note = typeof body.note === 'string' ? body.note.slice(0, 500) : ''
    clips = (Array.isArray(body.clips) ? body.clips : [])
      .map((c) => c as Record<string, unknown>)
      .filter((c) => typeof c.id === 'string' && typeof c.title === 'string')
      .slice(0, 40)
      .map((c) => ({ id: String(c.id).slice(0, 40), title: String(c.title).slice(0, 200), text: typeof c.text === 'string' ? c.text.slice(0, 600) : undefined }))
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  if (clips.length < 2) return NextResponse.json({ skip: 'too few clips' })
  if (kind === 'bulletin') return bulletin(clips, note)
  const p = planPrompt(kind, clips)
  const raw = await askJson([{ role: 'system', content: p.system }, { role: 'user', content: p.user }], 600)
  let parsed: unknown = null
  try {
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    parsed = null
  }
  let plan = checkPlan(kind, parsed, clips)
  if (plan && (plan.intro || plan.links.some(Boolean))) {
    const f = factPrompt(plan, clips)
    const checked = await askJson([{ role: 'system', content: f.system }, { role: 'user', content: f.user }], 150)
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

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/** The evening UP bulletin: stories with scripts, then a fact check that drops any story whose script its clip does not support. */
/** `note`: why the quality check rejected the last version (pipeline/quality.mjs), so the next one differs. */
async function bulletin(clips: IansPlanClip[], note = '') {
  const p = bulletinPrompt(clips, note)
  const plan = checkBulletin(parse(await askJson([{ role: 'system', content: p.system }, { role: 'user', content: p.user }], 3000, 75_000)), clips)
  if (!plan) return NextResponse.json({ skip: 'fewer than 6 good UP stories' }, { headers: { 'Cache-Control': 'no-store' } })
  const f = bulletinFactPrompt(plan, clips)
  const checked = applyBulletinFacts(plan, parse(await askJson([{ role: 'system', content: f.system }, { role: 'user', content: f.user }], 300, 35_000)))
  return NextResponse.json(checked ? { plan: checked } : { skip: 'fewer than 6 stories passed the fact check' }, { headers: { 'Cache-Control': 'no-store' } })
}
