import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { requireOwner } from '@/lib/dal'
import { db } from '@/lib/db'
import { articles, users } from '@/lib/db/schema'
import { eq, inArray } from 'drizzle-orm'

/**
 * POST /api/users/{id}/move-articles  { toUserId }
 * Owner only. Moves every article of account {id} to another author account (owner or admin), e.g. the old articles
 * published under the login "Admin" to the person who actually ran the site. Dates and text are not touched.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireOwner()
    const { id } = await params
    const { toUserId } = await request.json()
    if (typeof toUserId !== 'string' || !toUserId || toUserId === id) {
      return NextResponse.json({ error: 'Choose another author to move the articles to' }, { status: 400 })
    }

    const found = await db.select({ id: users.id, role: users.role, banned: users.banned })
      .from(users).where(inArray(users.id, [id, toUserId]))
    const target = found.find((u) => u.id === toUserId)
    if (!found.some((u) => u.id === id) || !target) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    if ((target.role !== 'owner' && target.role !== 'admin') || target.banned) {
      return NextResponse.json({ error: 'Articles can only be moved to an active owner or admin account' }, { status: 400 })
    }

    const moved = await db.update(articles).set({ authorId: toUserId })
      .where(eq(articles.authorId, id)).returning({ id: articles.id })

    // Bylines are on every listing and article page.
    revalidatePath('/', 'layout')
    return NextResponse.json({ moved: moved.length })
  } catch (error) {
    console.error('Move articles error:', error)
    return NextResponse.json({ error: 'Failed to move articles' }, { status: 500 })
  }
}
