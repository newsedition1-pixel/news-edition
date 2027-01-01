import 'server-only'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { notifyIndexing } from '@/lib/googleIndexing'
import { shareArticle } from '@/lib/social/share'
import { slugFromTitle } from './meta'
import { decidePlacement, type Placement } from './placement'
import { loadPlacementContext } from './placementDb'
import { recordAudit } from './auditDb'
import type { BuiltArticle } from './pipeline'
import { finalDeskOn } from './finalDesks'
import { queueForDesks, runDesksFor } from './finalDeskRun'

/** A desk round with one correction takes about a minute; with less time than this left, the next 2-minute run does it. */
const DESK_MIN_MS = 100_000

export interface SavedArticle {
  id: number
  slug: string
  title: string
  published: boolean
  /** Why the article was kept as a draft although publishing was on, if it was. */
  holdReason: string | null
  /** Written and waiting for the final desks (finalDeskRun.ts): it goes live on their pass, a few minutes later. */
  waiting: boolean
  /** Whether the article was marked featured and/or breaking (chosen by rules, see placement.ts). */
  placement: Placement
}

/**
 * Saves a finished article. When `autoPublish` is on and the article has nothing left to doubt
 * (`stats.holdReason` is empty) it goes live: Google is told and the home and article pages are
 * refreshed and, when sharing is on, the article goes out on social media. Otherwise it is a draft for an editor.
 *
 * Since 1 Jan 2027 the final desks (finalDesks.ts) read it first: it is saved as a draft with a waiting note, read at once when this
 * run has the time (else by the next 2-minute run), and goes live only on their pass. NEWS_FINAL_DESK=off publishes as before.
 */
export async function saveBuiltArticle(
  built: BuiltArticle,
  authorId: string,
  autoPublish: boolean,
  /**
   * `strength`: how many trusted publishers carried the story (+1 if trending); leave out for an editor's own run.
   * `publishers`: how many trusted publishers carried it (falls back to the reports the article was written from).
   * `breaking`: the scheduler picked this story through the breaking fast lane (lib/news/breaking.ts); X then tweets it at once.
   * `flash`: the schedule's verdict on whether the story just broke (lib/social/xflash.ts); false keeps it off X as breaking news.
   * `deadline`: when (ms) this function call must be done, so the final desks know whether they still have time in it.
   */
  opts: { strength?: number; publishers?: number; breaking?: boolean; flash?: boolean; deadline?: number } = {},
): Promise<SavedArticle> {
  const baseSlug = slugFromTitle(built.title)
  const taken = await db.select({ id: articles.id }).from(articles).where(eq(articles.slug, baseSlug)).limit(1)
  const slug = taken.length > 0 ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug

  const holdReason = built.stats.holdReason
  const cleared = autoPublish && !holdReason
  const viaDesks = cleared && finalDeskOn(process.env.NEWS_FINAL_DESK)
  const publish = cleared && !viaDesks
  const now = new Date()

  // Featured / breaking are chosen by rules (placement.ts); a draft gets neither.
  let placement: Placement = { featured: false, breaking: false, reason: 'not published' }
  if (publish) {
    try {
      placement = decidePlacement(
        {
          publishers: opts.publishers ?? built.stats.sourcesUsed.length,
          title: built.title,
          wordCount: built.stats.wordCount,
          cover: built.stats.imageSource,
          auditScore: built.stats.audit?.score ?? null,
        },
        await loadPlacementContext(built.categoryId, now),
      )
    } catch (err) {
      console.error('Placement error:', err)
      placement = { featured: false, breaking: false, reason: 'placement failed' }
    }
  }

  const [article] = await db
    .insert(articles)
    .values({
      title: built.title,
      slug,
      content: built.content,
      excerpt: built.excerpt || null,
      coverImage: built.coverImage,
      coverImageAlt: built.coverImageAlt,
      coverImagePublicId: built.coverImagePublicId,
      categoryId: built.categoryId,
      authorId,
      status: publish ? 'published' : 'draft',
      tags: built.tags.length ? built.tags : null,
      faqs: built.faqs,
      seoTitle: built.seoTitle || null,
      seoDescription: built.seoDescription || null,
      sourceUrl: built.sourceUrl,
      isAiGenerated: true,
      isFeatured: placement.featured,
      isBreaking: placement.breaking,
      publishedAt: publish ? now : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning()

  if (publish) {
    console.log(`Placement: ${article.slug}: ${placement.reason}`)
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'
    notifyIndexing(`${siteUrl}/article/${article.slug}`, 'URL_UPDATED')
    revalidatePath(`/article/${article.slug}`)
    revalidatePath('/')
    // Social media (off unless the owner turned it on); never throws.
    await shareArticle(article.id, { strength: opts.strength, publishers: opts.publishers, breaking: opts.breaking, flash: opts.flash })
  }
  revalidatePath('/admin/articles')

  // What the audit found, for the admin screen (never throws).
  const audit = built.stats.audit
  if (audit && audit.mode !== 'off') {
    await recordAudit({
      at: now.toISOString(),
      title: article.title,
      slug: article.slug,
      mode: audit.mode,
      attempts: built.stats.attempts,
      published: publish,
      held: viaDesks ? 'waiting for the final desks' : holdReason,
      summary: audit,
    })
  }

  if (!viaDesks) return { id: article.id, slug: article.slug, title: article.title, published: publish, holdReason, waiting: false, placement }

  await queueForDesks({
    id: article.id,
    at: now.toISOString(),
    material: built.material.text,
    outlets: built.material.outlets,
    primaryKind: built.stats.primaryKind,
    photoCover: built.stats.imageSource === 'commons' || built.stats.imageSource === 'publisher',
    tries: 0,
    share: { strength: opts.strength, publishers: opts.publishers, breaking: opts.breaking, flash: opts.flash },
    placement: { publishers: opts.publishers ?? built.stats.sourcesUsed.length, wordCount: built.stats.wordCount, cover: built.stats.imageSource, auditScore: built.stats.audit?.score ?? null },
  })
  const left = opts.deadline ? opts.deadline - Date.now() : 0
  const run = left >= DESK_MIN_MS ? await runDesksFor(article.id, opts.deadline) : null
  const waiting = !run || run.state === 'waiting' || run.state === 'none'
  return {
    id: article.id,
    slug: run?.slug ?? article.slug,
    title: run?.title ?? article.title,
    published: run?.state === 'published',
    holdReason: run?.state === 'published' ? null : waiting ? 'waiting for the final desks' : `final desks: ${run?.reason ?? ''}`,
    waiting,
    placement: run?.placement ?? placement,
  }
}
