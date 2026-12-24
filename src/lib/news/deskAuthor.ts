import 'server-only'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { categories, users } from '@/lib/db/schema'
import { bylineAfterMove, deskForSlug, pickAuthorId } from './desks'

/**
 * Bylines by section (owner 20 Nov 2026, again 24 Dec 2026: "Jo jis department/sector ki news article honge jis author ko diya hua
 * hai uske byline se publish ho jaya krenge"). The desks are in desks.ts; these helpers find the account in the database.
 */

async function people() {
  return db.select({ id: users.id, name: users.name, role: users.role, banned: users.banned, createdAt: users.createdAt }).from(users).limit(2000)
}

async function slugOf(categoryId: number | null | undefined): Promise<string | null> {
  if (!categoryId) return null
  const [row] = await db.select({ slug: categories.slug }).from(categories).where(eq(categories.id, categoryId)).limit(1)
  return row?.slug ?? null
}

/** The account of the desk that publishes this category, or null when the category has no desk or the account is missing. */
export async function deskAuthorIdForCategory(categoryId: number | null | undefined): Promise<string | null> {
  const slug = await slugOf(categoryId)
  const desk = slug ? deskForSlug(slug) : null
  if (!desk) return null
  return pickAuthorId(await people(), desk.authorName)
}

/**
 * When an article moves to another category: the new desk's account if the byline is the old desk's, else null (keep it).
 * An article an editor wrote under their own name keeps their name.
 */
export async function bylineIdAfterMove(currentAuthorId: string | null, fromCategoryId: number | null, toCategoryId: number | null): Promise<string | null> {
  if (!currentAuthorId || !toCategoryId || fromCategoryId === toCategoryId) return null
  const [from, to, everyone] = await Promise.all([slugOf(fromCategoryId), slugOf(toCategoryId), people()])
  const current = everyone.find((p) => p.id === currentAuthorId)
  const name = bylineAfterMove(current?.name, from, to)
  return name ? pickAuthorId(everyone, name) : null
}
