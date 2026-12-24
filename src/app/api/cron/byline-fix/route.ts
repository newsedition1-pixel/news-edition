import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { deskForSlug, normalizeName, pickAuthorId } from '@/lib/news/desks'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** At most this many articles are changed in one call; run it again for the rest. */
const APPLY_LIMIT = 300

/**
 * Bylines by section (owner 24 Dec 2026): lists the published AI articles whose byline is not their section's desk (desks.ts),
 * for example an article moved from Uttar Pradesh to Politics that still carried the Uttar Pradesh byline. Articles written by
 * hand are never listed. GET ?apply=1 moves the listed ones to the desk's account (only after the owner's yes); without it, it
 * only reports. GitHub OIDC (`byline-fix.yml`, master only).
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'byline-fix.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const apply = request.nextUrl.searchParams.get('apply') === '1'

  const [people, rows] = await Promise.all([
    db.select({ id: users.id, name: users.name, role: users.role, banned: users.banned, createdAt: users.createdAt }).from(users).limit(2000),
    db
      .select({ id: articles.id, slug: articles.slug, updatedAt: articles.updatedAt, authorId: articles.authorId, authorName: users.name, category: categories.slug })
      .from(articles)
      .innerJoin(categories, eq(articles.categoryId, categories.id))
      .leftJoin(users, eq(articles.authorId, users.id))
      .where(and(eq(articles.isAiGenerated, true), eq(articles.status, 'published'))),
  ])

  const wrong: { slug: string; category: string; from: string; to: string; toId: string | null }[] = []
  for (const r of rows) {
    const desk = deskForSlug(r.category)
    if (!desk) continue
    // Compared by name: the site has two accounts named "Amit Gautam", and either is the right byline.
    if (r.authorName && normalizeName(r.authorName) === normalizeName(desk.authorName)) continue
    wrong.push({ slug: r.slug, category: r.category, from: r.authorName ?? '(none)', to: desk.authorName, toId: pickAuthorId(people, desk.authorName) })
  }

  const byMove: Record<string, number> = {}
  for (const w of wrong) {
    const key = `${w.category}: ${w.from} -> ${w.to}`
    byMove[key] = (byMove[key] ?? 0) + 1
  }

  let changed = 0
  if (apply) {
    for (const w of wrong.slice(0, APPLY_LIMIT)) {
      if (!w.toId) continue
      const row = rows.find((r) => r.slug === w.slug)
      if (!row) continue
      await db.update(articles).set({ authorId: w.toId, updatedAt: row.updatedAt }).where(eq(articles.id, row.id))
      revalidatePath(`/article/${row.slug}`)
      changed++
    }
    if (changed > 0) revalidatePath('/')
  }

  return NextResponse.json({
    apply,
    checked: rows.length,
    wrong: wrong.length,
    changed,
    byMove,
    sample: wrong.slice(0, 40).map(({ toId: _toId, ...w }) => w),
  })
}
