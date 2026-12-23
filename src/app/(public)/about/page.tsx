import type { Metadata } from 'next'
import Link from 'next/link'
import { db } from '@/lib/db'
import { articles, users } from '@/lib/db/schema'
import { and, count, desc, eq, or, sql } from 'drizzle-orm'
import { siteUrl, pageAlternates, authorPath, aboutPageJsonLd, ABOUT_DESCRIPTION, EDITOR_IN_CHIEF } from '@/lib/seo'
import styles from '../static.module.scss'

// The founder's author page is read from the database (rebuilt once a day); the rest of the page is static.
export const revalidate = 86400

export const metadata: Metadata = {
  title: 'About Us',
  // One complete sentence under 155 characters (the old text was 175 and was cut in search results).
  description: ABOUT_DESCRIPTION,
  // pageAlternates keeps the RSS <link rel="alternate"> of the root layout.
  alternates: pageAlternates(`${siteUrl}/about`),
}

/**
 * Author page of the founder and Editor-in-Chief: the staff account with his name that has the most published
 * articles. Null when it cannot be found (the page then shows his name without a link).
 */
async function getFounderProfilePath(): Promise<string | null> {
  try {
    const [row] = await db.select({ id: users.id, name: users.name, n: count() })
      .from(articles)
      .innerJoin(users, eq(articles.authorId, users.id))
      .where(and(
        eq(articles.status, 'published'),
        sql`lower(${users.name}) = ${EDITOR_IN_CHIEF.toLowerCase()}`,
        or(eq(users.role, 'owner'), eq(users.role, 'admin')),
      ))
      .groupBy(users.id, users.name)
      .orderBy(desc(count()))
      .limit(1)
    return row ? authorPath(row) : null
  } catch (error) {
    console.error('About page founder lookup failed:', error)
    return null
  }
}

const SOCIAL = [
  {
    label: 'Twitter / X',
    href: 'https://x.com/NewsEdition_1',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.737-8.835L1.254 2.25H8.08l4.258 5.63L18.244 2.25zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77z" />
      </svg>
    ),
  },
  {
    label: 'Facebook',
    href: 'https://www.facebook.com/profile.php?id=61574145775907',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    ),
  },
  {
    label: 'Instagram',
    href: 'https://www.instagram.com/newseditionofficial',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
      </svg>
    ),
  },
  {
    label: 'YouTube',
    href: 'https://www.youtube.com/@NewsEdition1',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
      </svg>
    ),
  },
  {
    label: 'Telegram',
    href: 'https://t.me/newsedition',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
        <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
      </svg>
    ),
  },
]

const LINKEDIN_ICON = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
  </svg>
)

export default async function AboutPage() {
  const founderPath = await getFounderProfilePath()
  const ld = aboutPageJsonLd(founderPath ? `${siteUrl}${founderPath}` : null)

  return (
    <div className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <div className={styles.hero}>
        <span className={styles.eyebrow}>About Us</span>
        <h1 className={styles.title}>India&apos;s Voice for News That Matters</h1>
        <p className={styles.lead}>
          NewsEdition is an independent digital news platform delivering accurate, timely coverage
          of business, politics, and every major story shaping India and the world. We believe
          that an informed citizen is an empowered citizen.
        </p>
      </div>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <div className={styles.statValue}>2024</div>
          <div className={styles.statLabel}>Founded</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statValue}>24/7</div>
          <div className={styles.statLabel}>Coverage</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statValue}>100%</div>
          <div className={styles.statLabel}>Independent</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statValue}>🇮🇳</div>
          <div className={styles.statLabel}>India-first</div>
        </div>
      </div>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Our Mission</h2>
        <div className={styles.body}>
          <p>
            NewsEdition was founded with a clear purpose — to make quality journalism accessible
            to every Indian. We focus primarily on business and politics, the forces that shape
            economies and lives, while ensuring no important story from any domain goes unreported.
          </p>
          <p>
            We are committed to factual, unbiased reporting. Our stories are based on reports from
            established Indian and international news organisations,
            and they are checked against those reports before they go live. Our{' '}
            <Link href="/editorial-policy">Editorial Policy</Link> explains how we use automated tools
            and when an editor reads a story first, and you can report a mistake on our{' '}
            <Link href="/corrections">Corrections page</Link>. We believe the press exists to inform,
            not to sensationalise.
          </p>
        </div>
      </div>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Leadership</h2>
        <div className={styles.teamCard}>
          <div className={styles.teamAvatar}>A</div>
          <div>
            <div className={styles.teamName}>
              {founderPath ? <Link href={founderPath}>{EDITOR_IN_CHIEF}</Link> : EDITOR_IN_CHIEF}
            </div>
            <div className={styles.teamRole}>Founder &amp; Editor-in-Chief</div>
          </div>
        </div>
        <div className={styles.body}>
          <p>
            Meet everyone who publishes on NewsEdition, and see the sections they cover, on our{' '}
            <Link href="/team">Team page</Link>.
          </p>
        </div>
      </div>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Ownership</h2>
        <div className={styles.body}>
          <p>
            NewsEdition is owned by Amit Gautam, who is also its Editor-in-Chief and Grievance Officer.
            Our address, email and phone number are on the <Link href="/contact">Contact page</Link>, and
            complaints about content go to the <Link href="/grievance">Grievance Officer</Link>.
          </p>
        </div>
      </div>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Follow Us</h2>
        <div className={styles.social}>
          {SOCIAL.map(s => (
            <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className={styles.socialLink}>
              {s.icon}
              {s.label}
            </a>
          ))}
          <a href="https://www.linkedin.com/company/newsedition-in/" target="_blank" rel="noopener noreferrer" className={styles.socialLink}>
            {LINKEDIN_ICON}
            LinkedIn
          </a>
        </div>
      </div>
    </div>
  )
}
