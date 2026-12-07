import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { and, count, desc, eq, isNull, or } from 'drizzle-orm'
import { siteUrl, SITE_NAME, pageAlternates, cleanName, authorPath, authorRoleLabel, publisherJsonLd } from '@/lib/seo'
import { fallbackAuthorBio } from '@/lib/authors'
import styles from '../static.module.scss'

// Who publishes NewsEdition: every author with at least one published article, with role, profile and main sections.
// Added Dec 2026 for the AdSense review (a reviewer, like a reader, looks for the people behind a news site).
export const revalidate = 3600

const title = 'Our Team'
const description = 'The editors and writers who publish NewsEdition, the sections they cover and links to all their articles.'

export const metadata: Metadata = {
  title,
  description,
  alternates: pageAlternates(`${siteUrl}/team`),
}

async function getTeam() {
  const published = and(eq(articles.status, 'published'), or(isNull(users.banned), eq(users.banned, false)))
  const [people, sections] = await Promise.all([
    db.select({
      id: users.id, name: users.name, image: users.image, role: users.role, bio: users.bio, n: count(),
    })
      .from(articles)
      .innerJoin(users, eq(articles.authorId, users.id))
      .where(published)
      .groupBy(users.id, users.name, users.image, users.role, users.bio)
      .orderBy(desc(count())),
    db.select({ authorId: articles.authorId, name: categories.name, n: count() })
      .from(articles)
      .innerJoin(users, eq(articles.authorId, users.id))
      .innerJoin(categories, eq(articles.categoryId, categories.id))
      .where(published)
      .groupBy(articles.authorId, categories.name)
      .orderBy(desc(count())),
  ])
  const top = new Map<string, string[]>()
  for (const s of sections) {
    if (!s.authorId) continue
    const list = top.get(s.authorId) ?? []
    if (list.length < 3) list.push(s.name)
    top.set(s.authorId, list)
  }
  // Owner first, then editors, then by number of articles.
  const rank = (r: string | null) => (r === 'owner' ? 0 : r === 'admin' ? 1 : 2)
  return people
    .map((p) => ({ ...p, n: Number(p.n), sections: top.get(p.id) ?? [] }))
    .sort((a, b) => rank(a.role) - rank(b.role) || b.n - a.n)
}

export default async function TeamPage() {
  let team: Awaited<ReturnType<typeof getTeam>> = []
  try {
    team = await getTeam()
  } catch (error) {
    console.error('Team page query failed:', error)
  }

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    name: `${title} | ${SITE_NAME}`,
    url: `${siteUrl}/team`,
    description,
    publisher: publisherJsonLd(),
  }

  return (
    <div className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <div className={styles.hero}>
        <span className={styles.eyebrow}>About NewsEdition</span>
        <h1 className={styles.title}>Our Team</h1>
        <p className={styles.lead}>
          The people who publish NewsEdition. Every article carries the name of the person or desk that published it,
          and each name below links to a profile with all of their articles.
        </p>
      </div>

      <div className={styles.section}>
        <div className={styles.teamList}>
          {team.map((p) => {
            const name = cleanName(p.name)
            const role = authorRoleLabel(p.role, p.name)
            const bio = p.bio?.trim() || fallbackAuthorBio({ name, roleLabel: role, total: p.n, topCategories: p.sections })
            return (
              <div key={p.id} className={styles.teamCard}>
                <div className={styles.teamAvatar}>
                  {p.image ? <Image src={p.image} alt={name} width={64} height={64} /> : name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <Link href={authorPath(p)} className={styles.teamName}>{name}</Link>
                  <div className={styles.teamRole}>{role}</div>
                  <p className={styles.teamBio}>{bio}</p>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>How we work</h2>
        <div className={styles.body}>
          <p>
            Our <Link href="/editorial-policy">Editorial Policy</Link> explains what we cover and how we use AI tools.
            To report a mistake, see <Link href="/corrections">Corrections</Link>; for a complaint about content, write to
            our <Link href="/grievance">Grievance Officer</Link>. You can reach the newsroom through the{' '}
            <Link href="/contact">Contact page</Link>.
          </p>
        </div>
      </div>
    </div>
  )
}
