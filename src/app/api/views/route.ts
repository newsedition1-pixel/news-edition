import { NextResponse, type NextRequest } from 'next/server'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { isLikelyBot, validSlug } from '@/lib/views'

/** One reader view of a published article (sent once per visit by components/news/ViewBeacon). See lib/views.ts. */
export async function POST(req: NextRequest) {
  if (isLikelyBot(req.headers.get('user-agent')) || req.headers.get('sec-purpose')?.includes('prefetch')) {
    return new NextResponse(null, { status: 204 })
  }
  let slug: string | null = null
  try {
    // sendBeacon posts text/plain; fetch fallback posts JSON. Both carry {"slug": "..."}.
    const body = JSON.parse((await req.text()).slice(0, 1000)) as { slug?: unknown }
    slug = validSlug(body.slug)
  } catch {
    slug = null
  }
  if (!slug) return new NextResponse(null, { status: 204 })
  try {
    await db
      .update(articles)
      .set({ viewCount: sql`${articles.viewCount} + 1` })
      .where(and(eq(articles.slug, slug), eq(articles.status, 'published')))
  } catch (err) {
    console.error('View count failed:', err)
  }
  return new NextResponse(null, { status: 204 })
}
