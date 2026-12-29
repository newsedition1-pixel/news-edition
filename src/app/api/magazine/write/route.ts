import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { parseMonth, SECTIONS, type Section, type Story } from '@/lib/magazine/issue'
import { writeFront, writeStory } from '@/lib/magazine/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Monthly magazine, step 2 (only `magazine.yml`): POST
 *   { month, step: "story", page: "p05", cover?: true, item: { section, ids, angle } } -> { story, photo, issues }
 *   { month, step: "front", stories: [...] } -> editor's note, month at a glance, numbers, quotes, quiz, next month
 * Every story is written only from its own published articles and checked (quotes must be in them, no outlet names).
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'magazine.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Send JSON' }, { status: 400 })
  }
  const month = String(body.month ?? '')
  if (!parseMonth(month)) return NextResponse.json({ error: 'month must look like 2026-12' }, { status: 400 })
  try {
    if (body.step === 'story') {
      const item = body.item as { section?: unknown; ids?: unknown; angle?: unknown } | undefined
      const section = SECTIONS.includes(item?.section as Section) ? (item!.section as Section) : null
      const ids = Array.isArray(item?.ids) ? item!.ids.map(Number).filter(Number.isInteger).slice(0, 3) : []
      const page = typeof body.page === 'string' && /^p\d{2}$/.test(body.page) ? body.page : null
      if (!section || !ids.length || !page) return NextResponse.json({ error: 'item.section, item.ids and page are needed' }, { status: 400 })
      return NextResponse.json(await writeStory(month, { section, ids, angle: String(item?.angle ?? '').slice(0, 200) }, page, body.cover === true))
    }
    if (body.step === 'front') {
      const stories = (Array.isArray(body.stories) ? body.stories : []) as Story[]
      if (stories.length < 10) return NextResponse.json({ error: 'stories missing' }, { status: 400 })
      return NextResponse.json(await writeFront(month, stories.slice(0, 40)))
    }
    return NextResponse.json({ error: 'step must be story or front' }, { status: 400 })
  } catch (error) {
    console.error('Magazine write error:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Server error' }, { status: 500 })
  }
}
