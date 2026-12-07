import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { requireOwner } from '@/lib/dal'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireOwner()
    const { id } = await params
    const body = await request.json()
    const { role, banned, banReason, name, bio } = body
    // Name and bio may be edited on any account, the owner's own included (bylines, author pages, team page).
    // Role and ban stay off-limits on one's own account.
    if (id === session.user.id && (role !== undefined || banned !== undefined || banReason !== undefined)) {
      return NextResponse.json({ error: 'Cannot change your own role or ban status' }, { status: 400 })
    }

    let cleanName: string | undefined
    if (name !== undefined) {
      cleanName = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
      if (cleanName.length < 2 || cleanName.length > 60) {
        return NextResponse.json({ error: 'Name must be 2 to 60 characters' }, { status: 400 })
      }
    }
    let cleanBio: string | null | undefined
    if (bio !== undefined) {
      cleanBio = typeof bio === 'string' && bio.trim() ? bio.trim() : null
      if (cleanBio && cleanBio.length > 600) return NextResponse.json({ error: 'Bio must be 600 characters or less' }, { status: 400 })
    }

    const validRoles = ['user', 'admin', 'owner']
    if (role !== undefined && !validRoles.includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 })
    }

    const [updated] = await db.update(users).set({
      ...(role !== undefined ? { role } : {}),
      ...(banned !== undefined ? { banned: Boolean(banned) } : {}),
      ...(banReason !== undefined ? { banReason: banReason || null } : {}),
      ...(cleanName !== undefined ? { name: cleanName } : {}),
      ...(cleanBio !== undefined ? { bio: cleanBio } : {}),
      updatedAt: new Date(),
    }).where(eq(users.id, id)).returning()

    if (!updated) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    // A new name or bio shows in every byline: refresh the cached pages.
    if (cleanName !== undefined || cleanBio !== undefined) revalidatePath('/', 'layout')
    return NextResponse.json({ id: updated.id, role: updated.role, banned: updated.banned, name: updated.name, bio: updated.bio })
  } catch (error) {
    console.error('Update user error:', error)
    return NextResponse.json({ error: 'Failed to update user' }, { status: 500 })
  }
}
