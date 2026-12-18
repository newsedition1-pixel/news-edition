import { NextRequest, NextResponse } from 'next/server'
import { head } from '@vercel/blob'
import { like } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles, assets } from '@/lib/db/schema'
import { blobBase, blobUrl, cloudinaryPublicId, cloudinaryUrlsInHtml, MEDIA_VARIANTS } from '@/lib/media/keys'
import { blobConnected, copyCloudinaryToBlob } from '@/lib/media/blobStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const DEFAULT_LIMIT = 30
const CONCURRENCY = 4

/**
 * One-off copy of every picture from Cloudinary into Vercel Blob (December 2026), run in batches by the
 * `media-copy.yml` workflow (GitHub OIDC; or the CRON_SECRET). Nothing in the database changes: old
 * Cloudinary URLs map to their Blob copies by publicId (lib/media/keys.ts).
 *
 * GET ?cursor=<n>&limit=<n> copies pictures cursor..cursor+limit of the sorted list and answers with
 * the counts and the next cursor (null when the list is done). Pictures already in Blob are skipped,
 * so a run can be repeated safely; `?check=1` only counts what is missing, copying nothing.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'media-copy.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  if (!blobConnected()) return NextResponse.json({ error: 'Vercel Blob is not connected (BLOB_READ_WRITE_TOKEN, MEDIA_BLOB_BASE_URL)' }, { status: 503 })

  const params = request.nextUrl.searchParams
  const cursor = Math.max(0, Number(params.get('cursor') ?? 0) || 0)
  const limit = Math.min(100, Math.max(1, Number(params.get('limit') ?? DEFAULT_LIMIT) || DEFAULT_LIMIT))

  try {
    const [assetRows, coverRows, contentRows] = await Promise.all([
      db.select({ url: assets.url }).from(assets).where(like(assets.url, '%res.cloudinary.com%')),
      db.select({ url: articles.coverImage }).from(articles).where(like(articles.coverImage, '%res.cloudinary.com%')),
      db.select({ content: articles.content }).from(articles).where(like(articles.content, '%res.cloudinary.com%')),
    ])
    const byKey = new Map<string, string>()
    const add = (url: string | null) => {
      const key = cloudinaryPublicId(url)
      if (url && key && !byKey.has(key)) byKey.set(key, url)
    }
    coverRows.forEach((r) => add(r.url))
    assetRows.forEach((r) => add(r.url))
    contentRows.forEach((r) => cloudinaryUrlsInHtml(r.content).forEach(add))
    const all = [...byKey.entries()].sort(([a], [b]) => a.localeCompare(b))
    const batch = all.slice(cursor, cursor + limit)

    const counts = { copied: 0, exists: 0, failed: 0, skipped: 0 }
    const failed: string[] = []
    const check = params.get('check') === '1'
    let i = 0
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (i < batch.length) {
          const [key, url] = batch[i++]
          const outcome = check ? await copyCheckOnly(url) : await copyCloudinaryToBlob(url)
          counts[outcome]++
          if (outcome === 'failed') failed.push(key)
        }
      })
    )
    const next = cursor + limit < all.length ? cursor + limit : null
    return NextResponse.json({ total: all.length, cursor, limit, next, ...counts, failedKeys: failed })
  } catch (error) {
    console.error('Media copy error:', error)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}

/** For ?check=1: 'exists' when the picture is in Blob, 'failed' when it is not (nothing is copied). */
async function copyCheckOnly(url: string): Promise<'exists' | 'failed'> {
  const key = cloudinaryPublicId(url)
  if (!key) return 'failed'
  try {
    await Promise.all(MEDIA_VARIANTS.map((v) => head(blobUrl(blobBase(), key, v))))
    return 'exists'
  } catch {
    return 'failed'
  }
}
