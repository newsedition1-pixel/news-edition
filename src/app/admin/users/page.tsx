import type { Metadata } from 'next'
import { requireOwner } from '@/lib/dal'
import { db } from '@/lib/db'
import { articles, users } from '@/lib/db/schema'
import { count, desc } from 'drizzle-orm'
import { UsersManager } from './UsersManager'
import styles from './page.module.scss'

export const metadata: Metadata = { title: 'Users' }

export default async function UsersPage() {
  const session = await requireOwner()
  const [allUsers, perAuthor] = await Promise.all([
    db.select().from(users).orderBy(desc(users.createdAt)),
    db.select({ authorId: articles.authorId, n: count() }).from(articles).groupBy(articles.authorId),
  ])
  const articleCounts = Object.fromEntries(perAuthor.map((r) => [r.authorId, Number(r.n)]))

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Users</h1>
        <p className={styles.subtitle}>{allUsers.length} users</p>
      </div>
      <UsersManager users={allUsers} currentUserId={session.user.id} articleCounts={articleCounts} />
    </div>
  )
}
