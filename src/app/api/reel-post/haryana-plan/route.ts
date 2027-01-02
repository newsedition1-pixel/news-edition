import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { applyStoryFacts, checkStory, readSource, storyFactPrompt, storyPrompt, type StoryPlan } from '@/lib/reel/haryanaPlan'
import { reelDone } from '@/lib/reel/post'
import type { Message } from '@/lib/social/xcopy'
import { askJson } from '@/lib/social/xwriter'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 180

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/**
 * POST from `ians-auto.yml` (ians/haryana-package.mjs, owner 31 Dec 2026, 2 Haryana packages a day):
 *   { done: [slug] } → { done: [slug] }: which of these stories already went out on Instagram or X (a clip YouTube's filter kept
 *     off the channel leaves no mark there, so the site's own record is asked too);
 *   { title, text, place, politics, voice, second, note, segments } → { plan } or { skip }: the checked script (lib/reel/haryanaPlan.ts), at most two tries,
 *     two short model calls each.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  if (Array.isArray(body.done)) {
    const slugs = body.done.filter((s): s is string => typeof s === 'string' && /^ians-pkg-haryana-[0-9a-f]{10}$/.test(s)).slice(0, 40)
    const flags = await Promise.all(slugs.map((s) => reelDone(s)))
    return NextResponse.json({ done: slugs.filter((_, i) => flags[i]) }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const src = readSource(body)
  if (!src) return NextResponse.json({ error: 'title and text are required' }, { status: 400 })
  const p = storyPrompt(src)
  const messages: Message[] = [{ role: 'system', content: p.system }, { role: 'user', content: p.user }]
  let issues: string[] = []
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await askJson(messages, 1200, 45_000)
    if (!raw) return NextResponse.json({ skip: 'the writer did not answer', retry: true })
    const checked = checkStory(parse(raw), src, attempt === 0)
    issues = checked.issues
    let plan: StoryPlan | null = checked.plan
    if (plan) {
      const f = storyFactPrompt(plan, src)
      const verdict = applyStoryFacts(plan, parse(await askJson([{ role: 'system', content: f.system }, { role: 'user', content: f.user }], 250, 30_000)), src.voice)
      plan = verdict.plan
      issues = verdict.issues
      if (plan) return NextResponse.json({ plan }, { headers: { 'Cache-Control': 'no-store' } })
    }
    messages.push({ role: 'assistant', content: raw }, { role: 'user', content: `Fix these and answer the whole JSON again:\n- ${issues.join('\n- ')}` })
  }
  return NextResponse.json({ skip: `no script passed the checks: ${issues.join('; ').slice(0, 300)}` }, { headers: { 'Cache-Control': 'no-store' } })
}
