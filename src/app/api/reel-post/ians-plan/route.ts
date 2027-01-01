import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { askJson } from '@/lib/social/xwriter'
import { applyFacts, checkPlan, factPrompt, planPrompt, planSkip, type IansPlanClip, type IansPlanKind } from '@/lib/reel/iansPlan'
import { applyBulletinFacts, bulletinFactPrompt, bulletinPrompt, checkBulletin, UP_WORDS, type BulletinClip } from '@/lib/reel/bulletinPlan'
import { enoughForMorning, MORNING, morningPrompt, usefulFirst } from '@/lib/reel/morningPlan'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { and, desc, eq, gte } from 'drizzle-orm'
import { htmlToText } from '@/lib/seo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300 // the bulletin's plan writes ten scripts, the morning edition's up to eighteen

/**
 * POST from `ians-auto.yml`: { kind: 'pair' | 'roundup', clips: [{ id, title, text }] } → { plan: { ids, hook, outro } } or
 * { skip } (30 Dec 2026 growth plan, owner "haan krdo"). Since 31 Dec 2026 the plan also carries the narrator's intro and links,
 * fact-checked by a second call against the clips (unsupported lines dropped). Two short model calls, under a rupee.
 * `note`: why the quality check rejected the last version (1 Jan 2027). kind 'top': the biggest stories from anywhere.
 * kind 'bulletin' (v2, 1 Jan 2027): the evening UP bulletin, UP stories only, a TV script per story with the speaker's name and
 * post, checked against each clip (lib/reel/bulletinPlan.ts; ians/bulletin.mjs).
 * kind 'morning' (1 Jan 2027): the morning UP bulletin, 12 to 18 stories from clips and the site's own reports (lib/reel/morningPlan.ts).
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'ians-auto.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let kind: IansPlanKind | 'bulletin' | 'morning'
  let clips: IansPlanClip[]
  let note = ''
  try {
    const body = (await request.json()) as { kind?: unknown; clips?: unknown; note?: unknown }
    kind = body.kind === 'roundup' || body.kind === 'top' || body.kind === 'bulletin' || body.kind === 'morning' ? body.kind : 'pair'
    note = typeof body.note === 'string' ? body.note.slice(0, 500) : ''
    clips = (Array.isArray(body.clips) ? body.clips : [])
      .map((c) => c as Record<string, unknown>)
      .filter((c) => typeof c.id === 'string' && typeof c.title === 'string')
      .slice(0, 40)
      .map((c) => ({ id: String(c.id).slice(0, 40), title: String(c.title).slice(0, 200), text: typeof c.text === 'string' ? c.text.slice(0, 600) : undefined }))
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  if (kind === 'morning') return morning(clips, note)
  if (clips.length < 2) return NextResponse.json({ skip: 'too few clips' })
  if (kind === 'bulletin') return bulletin(clips, note)
  const p = planPrompt(kind, clips, note)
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
  const own = await upArticles().catch(() => [] as BulletinClip[])
  const p = bulletinPrompt(clips, note, own)
  const plan = checkBulletin(parse(await askJson([{ role: 'system', content: p.system }, { role: 'user', content: p.user }], 3600, 80_000)), clips, own)
  if (!plan) return NextResponse.json({ skip: 'fewer than 6 good UP stories' }, { headers: { 'Cache-Control': 'no-store' } })
  const f = bulletinFactPrompt(plan, clips, own)
  const checked = applyBulletinFacts(plan, parse(await askJson([{ role: 'system', content: f.system }, { role: 'user', content: f.user }], 300, 35_000)))
  return NextResponse.json(checked ? { plan: checked } : { skip: 'fewer than 6 stories passed the fact check' }, { headers: { 'Cache-Control': 'no-store' } })
}

/** The morning UP bulletin: clips and the site's own UP reports of the last day together, useful stories first. */
async function morning(clips: IansPlanClip[], note = '') {
  const answer = (b: object) => NextResponse.json(b, { headers: { 'Cache-Control': 'no-store' } })
  const own = await upArticles(26, 24).catch(() => [] as BulletinClip[])
  if (!enoughForMorning(clips, own)) return answer({ skip: `fewer than ${MORNING.min} UP stories in the last day` })
  const p = morningPrompt(clips, own, note)
  const plan = checkBulletin(parse(await askJson([{ role: 'system', content: p.system }, { role: 'user', content: p.user }], 8000, 170_000)), clips, own, MORNING)
  if (!plan) return answer({ skip: `fewer than ${MORNING.min} good UP stories` })
  const f = bulletinFactPrompt(plan, clips, own)
  const checked = applyBulletinFacts(plan, parse(await askJson([{ role: 'system', content: f.system }, { role: 'user', content: f.user }], 400, 60_000)), MORNING)
  return answer(checked ? { plan: { ...checked, stories: usefulFirst(checked.stories) } } : { skip: `fewer than ${MORNING.min} stories passed the fact check` })
}

/**
 * The site's own UP stories of the last 20 hours (ids a0, a1 …), for the graphics stories on a day with too few clips
 * (1 Jan 2027: under the one-story-per-speaker rule 31 Dec had 5 clip stories, so no bulletin). Only their text is used.
 */
async function upArticles(hours = 20, most = 12): Promise<BulletinClip[]> {
  const since = new Date(Date.now() - hours * 3600_000)
  const rows = await db.select({ title: articles.title, excerpt: articles.excerpt, content: articles.content }).from(articles)
    .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, since))).orderBy(desc(articles.publishedAt)).limit(60)
  return rows
    .map((r) => ({ title: r.title, text: `${r.excerpt ?? ''} ${htmlToText(r.content)}`.replace(/\s+/g, ' ').trim().slice(0, 900) }))
    .filter((r) => UP_WORDS.test(`${r.title}\n${r.text}`))
    .slice(0, most)
    .map((r, i) => ({ id: `a${i}`, title: r.title, text: r.text }))
}
