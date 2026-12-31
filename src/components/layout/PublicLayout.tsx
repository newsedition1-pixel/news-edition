import { Header } from './Header'
import { Footer } from './Footer'
import { db } from '@/lib/db'
import { categories } from '@/lib/db/schema'
import { eq, asc } from 'drizzle-orm'
import { publicIssues } from '@/lib/magazine/public'

async function getCategories() {
  return db.select({ id: categories.id, name: categories.name, slug: categories.slug, color: categories.color, parentId: categories.parentId })
    .from(categories)
    .where(eq(categories.isActive, true))
    .orderBy(asc(categories.sortOrder))
}

export async function PublicLayout({ children }: { children: React.ReactNode }) {
  // The E-Magazine link shows once an issue exists (and the section is not switched off with MAGAZINE_PUBLIC=off).
  const [cats, issues] = await Promise.all([getCategories(), publicIssues()])
  const showMagazine = issues.length > 0

  return (
    <>
      <Header categories={cats} showMagazine={showMagazine} />
      <main id="main-content">{children}</main>

      <Footer categories={cats} showMagazine={showMagazine} />
      {/* The LCP background layer (noise div + theme-colored cover) lives in
          the root layout — see src/app/layout.tsx. */}
    </>
  )
}
