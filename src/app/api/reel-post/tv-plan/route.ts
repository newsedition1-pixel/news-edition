import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { applyTvFacts, checkTv, readTvSource, tvFactPrompt, tvPrompt } from '@/lib/reel/tvPlan'
import type { Message } from '@/lib/social/xcopy'
import { askJson } from '@/lib/social/xwriter'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 240

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/**
 * POST from `ians-auto.yml` (ians/tv-package.mjs, owner 2 Jan 2027, the TV-style package with an anchor):
 *   { clips: [{ title, text }], segments: [{ clip, start, end, text }], maxChars, place, politics, note } → { plan } or { skip }:
 *   the checked script (lib/reel/tvPlan.ts), at most two tries, two model calls each.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const src = readTvSource(await request.json().catch(() => null))
  if (!src) return NextResponse.json({ error: 'clips with text and maxChars are required' }, { status: 400 })
  const p = tvPrompt(src)
  const messages: Message[] = [{ role: 'system', content: p.system }, { role: 'user', content: p.user }]
  let issues: string[] = []
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await askJson(messages, 2200, 70_000)
    if (!raw) return NextResponse.json({ skip: 'the writer did not answer', retry: true })
    const checked = checkTv(parse(raw), src, attempt === 0)
    issues = checked.issues
    if (checked.plan) {
      const f = tvFactPrompt(checked.plan, src)
      const verdict = applyTvFacts(checked.plan, parse(await askJson([{ role: 'system', content: f.system }, { role: 'user', content: f.user }], 400, 40_000)))
      if (verdict.plan) return NextResponse.json({ plan: verdict.plan }, { headers: { 'Cache-Control': 'no-store' } })
      issues = verdict.issues
    }
    messages.push({ role: 'assistant', content: raw }, { role: 'user', content: `Fix these and answer the whole JSON again:\n- ${issues.join('\n- ')}` })
  }
  return NextResponse.json({ skip: `no script passed the checks: ${issues.join('; ').slice(0, 300)}` }, { headers: { 'Cache-Control': 'no-store' } })
}
