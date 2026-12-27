import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { and, eq, inArray } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { deskForSlug, DESKS, normalizeName, pickAuthorId } from '@/lib/news/desks'
import { getSetting, setSetting } from '@/lib/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** At most this many articles are changed in one call; run it again for the rest. */
const APPLY_LIMIT = 500
/** Updates sent to the database at the same time. */
const BATCH = 20
/** Every byline this route changed, as [articleId, previous authorId], so `restore=1` can put them back. */
const MOVED_KEY = 'bylines_moved'

type Moved = [number, string | null][]

function parseMoved(raw: string | null): Moved {
  try {
    const v = JSON.parse(raw ?? '[]')
    return Array.isArray(v) ? v.filter((x) => Array.isArray(x) && typeof x[0] === 'number') : []
  } catch {
    return []
  }
}

/**
 * Bylines by section (owner 24 Dec 2026): lists the published AI articles whose byline is not their section's desk (desks.ts),
 * for example an article moved from Uttar Pradesh to Politics that still carried the Uttar Pradesh byline. Articles written by
 * hand are never listed. GitHub OIDC (`byline-fix.yml`, master only).
 * - Without `apply=1` it only reports.
 * - `scope=desk` (owner 24 Dec 2026, "Sirf 334 badlo") leaves out articles whose byline is a person who is not one of the desks'
 *   authors (Aastha Dhingra, Prabhakar Chaturvedi): only bylines that are another desk's author move.
 * - `apply=1` first saves every article's current byline (setting `bylines_moved`), then moves it to the desk's account.
 * - `restore=1` puts the saved bylines back.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'byline-fix.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const params = request.nextUrl.searchParams
  const apply = params.get('apply') === '1'
  const restore = params.get('restore') === '1'
  const deskOnly = params.get('scope') === 'desk'

  if (restore) {
    const moved = parseMoved(await getSetting(MOVED_KEY))
    let restored = 0
    for (let i = 0; i < moved.length; i += BATCH) {
      const part = moved.slice(i, i + BATCH)
      await Promise.all(part.map(([id, authorId]) => db.update(articles).set({ authorId }).where(eq(articles.id, id))))
      restored += part.length
    }
    if (restored > 0) {
      const rows = await db.select({ slug: articles.slug }).from(articles).where(inArray(articles.id, moved.map((m) => m[0])))
      for (const r of rows) revalidatePath(`/article/${r.slug}`)
      revalidatePath('/')
      await setSetting(MOVED_KEY, '[]')
    }
    return NextResponse.json({ restore: true, restored })
  }

  const [people, rows] = await Promise.all([
    db.select({ id: users.id, name: users.name, role: users.role, banned: users.banned, createdAt: users.createdAt }).from(users).limit(2000),
    db
      .select({ id: articles.id, slug: articles.slug, updatedAt: articles.updatedAt, authorId: articles.authorId, authorName: users.name, category: categories.slug })
      .from(articles)
      .innerJoin(categories, eq(articles.categoryId, categories.id))
      .leftJoin(users, eq(articles.authorId, users.id))
      .where(and(eq(articles.isAiGenerated, true), eq(articles.status, 'published'))),
  ])
  const deskNames = new Set(DESKS.map((d) => normalizeName(d.authorName)))

  const wrong: { id: number; slug: string; updatedAt: Date; authorId: string | null; category: string; from: string; to: string; toId: string | null }[] = []
  let leftOut = 0
  for (const r of rows) {
    const desk = deskForSlug(r.category)
    if (!desk) continue
    // Compared by name: the site has two accounts named "Amit Gautam", and either is the right byline.
    if (r.authorName && normalizeName(r.authorName) === normalizeName(desk.authorName)) continue
    if (deskOnly && !(r.authorName && deskNames.has(normalizeName(r.authorName)))) {
      leftOut++
      continue
    }
    wrong.push({ id: r.id, slug: r.slug, updatedAt: r.updatedAt, authorId: r.authorId, category: r.category, from: r.authorName ?? '(none)', to: desk.authorName, toId: pickAuthorId(people, desk.authorName) })
  }

  const byMove: Record<string, number> = {}
  for (const w of wrong) {
    const key = `${w.category}: ${w.from} -> ${w.to}`
    byMove[key] = (byMove[key] ?? 0) + 1
  }

  let changed = 0
  if (apply) {
    const todo = wrong.slice(0, APPLY_LIMIT).filter((w) => w.toId)
    // Saved before anything changes, added to what an earlier call saved, so `restore=1` can undo every call.
    const earlier = parseMoved(await getSetting(MOVED_KEY))
    const known = new Set(earlier.map((m) => m[0]))
    await setSetting(MOVED_KEY, JSON.stringify([...earlier, ...todo.filter((w) => !known.has(w.id)).map((w): [number, string | null] => [w.id, w.authorId])]))
    for (let i = 0; i < todo.length; i += BATCH) {
      const part = todo.slice(i, i + BATCH)
      await Promise.all(part.map((w) => db.update(articles).set({ authorId: w.toId, updatedAt: w.updatedAt }).where(eq(articles.id, w.id))))
      for (const w of part) revalidatePath(`/article/${w.slug}`)
      changed += part.length
    }
    if (changed > 0) revalidatePath('/')
  }

  return NextResponse.json({
    apply,
    scope: deskOnly ? 'desk' : 'all',
    checked: rows.length,
    wrong: wrong.length,
    leftOut,
    changed,
    byMove,
    sample: wrong.slice(0, 40).map((w) => ({ slug: w.slug, category: w.category, from: w.from, to: w.to })),
  })
}
