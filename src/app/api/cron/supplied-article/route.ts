import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { deskAuthorIdForCategory } from '@/lib/news/deskAuthor'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { blobStoreOn, storeImageInBlob } from '@/lib/media/blobStore'
import { notifyIndexing } from '@/lib/googleIndexing'
import { shareArticle } from '@/lib/social/share'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

interface Supplied {
  slug: string
  title: string
  excerpt: string
  content: string
  category: string
  coverImageAlt: string
  tags: string[]
  seoTitle: string
  seoDescription: string
}

const TEXT_FIELDS = ['slug', 'title', 'excerpt', 'content', 'category', 'coverImageAlt', 'seoTitle', 'seoDescription'] as const

function parseSupplied(raw: string): Supplied | null {
  try {
    const v = JSON.parse(raw) as Record<string, unknown>
    if (!TEXT_FIELDS.every((k) => typeof v[k] === 'string' && (v[k] as string).trim())) return null
    if (!/^[a-z0-9-]+$/.test(v.slug as string)) return null
    if (!Array.isArray(v.tags) || !v.tags.every((t) => typeof t === 'string')) return null
    return v as unknown as Supplied
  } catch {
    return null
  }
}

/**
 * Publishes an article the owner supplied himself (an interview, say), with his own picture: the same row as Admin > New Article
 * makes, never featured or breaking, under the section's desk byline. It is not an AI article, so the final desks and the night fix
 * leave its words alone. The files are in content/supplied/<slug>/ and `supplied-article.yml` (GitHub OIDC, master only) sends them.
 *
 * POST multipart: article (JSON), cover (picture), publish=1 (else only checked), share=1 (social posts as for every article).
 * A slug that exists is never published twice.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'supplied-article.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  try {
    const form = await request.formData()
    const a = parseSupplied(String(form.get('article') ?? ''))
    const cover = form.get('cover')
    if (!a) return NextResponse.json({ error: 'article.json is not complete' }, { status: 400 })
    if (!(cover instanceof File) || !/^image\/(jpeg|png|webp)$/.test(cover.type)) return NextResponse.json({ error: 'no cover picture' }, { status: 400 })

    const [category] = await db.select({ id: categories.id, name: categories.name }).from(categories).where(eq(categories.slug, a.category)).limit(1)
    if (!category) return NextResponse.json({ error: `no section ${a.category}` }, { status: 400 })
    const authorId = await deskAuthorIdForCategory(category.id)
    if (!authorId) return NextResponse.json({ error: `no author for ${category.name}` }, { status: 400 })
    if (!blobStoreOn()) return NextResponse.json({ error: 'the picture store is off' }, { status: 503 })
    const taken = await db.select({ status: articles.status }).from(articles).where(eq(articles.slug, a.slug)).limit(1)
    if (taken.length > 0) return NextResponse.json({ error: `already on the site (${taken[0].status})` }, { status: 409 })
    if (form.get('publish') !== '1') return NextResponse.json({ published: false, ready: true, slug: a.slug, section: category.name })

    const image = await storeImageInBlob(Buffer.from(await cover.arrayBuffer()), { folder: 'newsedition/covers', name: a.slug })
    const now = new Date()
    const [row] = await db
      .insert(articles)
      .values({
        title: a.title,
        slug: a.slug,
        content: a.content,
        excerpt: a.excerpt,
        coverImage: image.url,
        coverImageAlt: a.coverImageAlt,
        coverImagePublicId: image.publicId,
        categoryId: category.id,
        authorId,
        status: 'published',
        isFeatured: false,
        isBreaking: false,
        tags: a.tags.length ? a.tags : null,
        seoTitle: a.seoTitle,
        seoDescription: a.seoDescription,
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: articles.id, slug: articles.slug })

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'
    notifyIndexing(`${siteUrl}/article/${row.slug}`, 'URL_UPDATED')
    revalidatePath(`/article/${row.slug}`)
    revalidatePath('/')
    const shared = form.get('share') === '1' ? await shareArticle(row.id) : null
    return NextResponse.json({ published: true, slug: row.slug, section: category.name, social: shared?.results ?? null })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }, { status: 500 })
  }
}
