import 'server-only'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { and, desc, eq, gte } from 'drizzle-orm'
import { judgeSameEvent } from '@/lib/ai/sameEvent'
import { repeatedArticle, sameEventCandidates, SAME_EVENT_WINDOW_MS, type RecentOwn, type StoryForCheck } from './sameEvent'

/** `NEWS_SAME_EVENT_CHECK=off` switches the check off (default on). */
export function sameEventCheckOn(value: string | undefined): boolean {
  return (value ?? '').trim().toLowerCase() !== 'off'
}

/** Our published articles of the last 48 hours, newest first. */
export async function recentPublished(): Promise<RecentOwn[]> {
  return db
    .select({ slug: articles.slug, title: articles.title, excerpt: articles.excerpt, tags: articles.tags, createdAt: articles.createdAt })
    .from(articles)
    .where(and(eq(articles.status, 'published'), gte(articles.createdAt, new Date(Date.now() - SAME_EVENT_WINDOW_MS))))
    .orderBy(desc(articles.createdAt))
    .limit(300)
}

/**
 * The published article this story would repeat, or null. One database read and, only when some article shares
 * words with the story, one short model call. Never throws: a failure means "not a repeat".
 */
export async function findRepeatedArticle(story: StoryForCheck, recent?: RecentOwn[]): Promise<RecentOwn | null> {
  if (!sameEventCheckOn(process.env.NEWS_SAME_EVENT_CHECK)) return null
  try {
    const now = Date.now()
    const candidates = sameEventCandidates(story, recent ?? (await recentPublished()), now)
    if (candidates.length === 0) return null
    const answer = await judgeSameEvent(story, candidates, now)
    const repeat = repeatedArticle(answer, candidates, now)
    console.log(`Same event check: "${story.titles[0]?.slice(0, 80)}" -> ${answer ? `${answer.verdict}${repeat ? ` (as /article/${repeat.slug})` : ''}: ${answer.reason}` : 'no answer, written as usual'}`)
    return repeat
  } catch (err) {
    console.error('Same event check error:', err instanceof Error ? err.message : err)
    return null
  }
}
