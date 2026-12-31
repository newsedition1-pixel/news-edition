import 'server-only'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { getSetting, setSetting } from '@/lib/settings'
import { translateClip, matchClipToReport } from '@/lib/ai/clipStatement'
import { buildArticleFromStory, SkipStory, type StoryRef } from '@/lib/news/pipeline'
import { saveBuiltArticle } from '@/lib/news/publish'
import { findRepeatedArticle, recentPublished } from '@/lib/news/sameEventDb'
import { classifyStory, UP_SLUG, notUpStory } from '@/lib/news/desks'
import { upStoryRules } from '@/lib/news/upDesk'
import { freshStories } from '@/lib/news/maxAge'
import { istDayStart } from '@/lib/news/pace'
import { htmlToText } from '@/lib/seo'
import type { Story } from '@/lib/news/cluster'
import type { ScheduleOutcome } from '@/lib/news/scheduler'
import {
  articleVideoKey,
  CLIP_QUEUE_KEY,
  clipArticlesSince,
  clipLaneOn,
  clipStoryCandidates,
  expireClips,
  nextReadyClip,
  parseClipDailyCap,
  parseClipMaxAgeMin,
  parseClipMinValue,
  parseQueue,
  updateClip,
  videoFromClip,
  type ClipEntry,
} from './clipQueue'

/** Reports on the clip's story may be this old: the clip is the news, the reports are only context. */
const CONTEXT_MAX_AGE_MIN = 720

type Target = { id: number; slug: string; name: string; authorId: string; authorName: string }

export interface ClipLaneContext {
  usable: Map<string, Target>
  /** Why a non-UP article may not go out now (daily pace, 20-minute gap), or null. */
  normalBlocked: string | null
  /** Why a UP article may not go out now, or null. */
  upBlocked: string | null
  /** Stories not covered yet (all reports, any age). */
  stories: Story[]
  wordLength: number
  autoPublish: boolean
  faqCount: number
}

async function saveQueue(q: ClipEntry[]) {
  await setSetting(CLIP_QUEUE_KEY, JSON.stringify(q))
}

/** Re-reads the queue and applies one clip's change (the workflows may have added clips meanwhile). */
async function patchClip(slug: string, patch: Partial<ClipEntry>) {
  const q = parseQueue(await getSetting(CLIP_QUEUE_KEY))
  await saveQueue(updateClip(q, slug, patch))
}

function toRef(s: Story): StoryRef {
  return { title: s.lead.title, sources: s.publishers.map((p) => ({ name: p.name, url: p.url, title: p.title })), trendTerm: s.trendMatch }
}

/** Puts the clip's video on an article (one video per article; an article that has one keeps it). */
async function attachVideo(articleId: number, slug: string, clip: ClipEntry, title: string): Promise<boolean> {
  const key = articleVideoKey(articleId)
  if (await getSetting(key)) return false
  const v = videoFromClip(clip, title, new Date())
  if (!v) return false
  await setSetting(key, JSON.stringify(v))
  try {
    revalidatePath(`/article/${slug}`)
  } catch (err) {
    console.error('Clip video: page refresh failed:', err)
  }
  return true
}

/**
 * One IANS clip per run (owner 31 Dec 2026, lib/ians/clipQueue.ts). Returns the outcome when an article was saved, else null (the
 * other lanes then run as usual). A new article uses the same budget as any other: UP clips the UP lane's, the rest the normal pace.
 */
export async function runClipLane(ctx: ClipLaneContext): Promise<ScheduleOutcome | null> {
  if (!clipLaneOn(process.env.IANS_ARTICLES)) return null
  const now = Date.now()
  const maxAgeMs = parseClipMaxAgeMin(process.env.IANS_ARTICLE_MAX_AGE_MIN) * 60_000
  let queue = parseQueue(await getSetting(CLIP_QUEUE_KEY))
  if (queue.length === 0) return null
  const expired = expireClips(queue, now, maxAgeMs)
  if (expired.some((e, i) => e.status !== queue[i].status)) await saveQueue(expired)
  queue = expired
  const cap = parseClipDailyCap(process.env.IANS_ARTICLE_DAILY_CAP)
  if (clipArticlesSince(queue, istDayStart(new Date(now))) >= cap) return null
  const clip = nextReadyClip(queue, now, maxAgeMs)
  if (!clip) return null
  // Nothing may go out in either lane: no translation is spent, the clip waits.
  if (ctx.normalBlocked && ctx.upBlocked) {
    console.log(`IANS clip lane [${clip.slug}]: waits (no article slot now: ${ctx.normalBlocked} / UP: ${ctx.upBlocked})`)
    return null
  }
  const log = (s: string) => console.log(`IANS clip lane [${clip.slug}]: ${s}`)

  let st = clip.statement
  if (!st) {
    st = (await translateClip({ title: clip.title, text: clip.text, transcript: clip.transcript })) ?? undefined
    if (!st) {
      // Twice in a row is the clip, not the model: a clip with almost no speech (31 Dec 2026, a celebrity "spotted" at an airport,
      // four failed tries) gives no usable translation. It is skipped then.
      const giveUp = clip.tries + 1 >= 2
      await patchClip(clip.slug, { tries: clip.tries + 1, lastTryAt: new Date().toISOString(), ...(giveUp ? { status: 'skipped' as const, doneAt: new Date().toISOString(), result: 'no article: no usable translation (too little speech)' } : { result: 'translation failed, tried again later' }) })
      log(giveUp ? 'skipped (no usable translation twice)' : 'translation failed')
      return null
    }
    await patchClip(clip.slug, { statement: st })
  }
  const minValue = parseClipMinValue(process.env.IANS_ARTICLE_MIN_VALUE)
  if (!st.isStatement || st.newsValue < minValue) {
    const why = !st.isStatement ? 'no named person speaking on the record' : `news value ${st.newsValue} under ${minValue}`
    await patchClip(clip.slug, { status: 'skipped', doneAt: new Date().toISOString(), result: `no article: ${why}` })
    log(`skipped (${why})`)
    return null
  }

  const slug = st.up ? UP_SLUG : classifyStory({ title: st.headline, summary: st.summary })
  const target = ctx.usable.get(slug) ?? (slug === UP_SLUG ? undefined : ctx.usable.get('india'))
  const blocked = slug === UP_SLUG ? ctx.upBlocked : ctx.normalBlocked
  if (!target) {
    await patchClip(clip.slug, { status: 'skipped', doneAt: new Date().toISOString(), result: `no article: section ${slug} cannot be used` })
    return null
  }
  // The section's budget is full right now: the clip waits for a later run (its translation is kept).
  if (blocked) {
    log(`waits: ${blocked}`)
    return null
  }
  const tryAt = new Date().toISOString()
  const tries = clip.tries + 1

  // Same event as one of our articles of the last 48 hours: the video goes on that article, no second article.
  const repeat = await findRepeatedArticle({ titles: [st.headline], summary: st.summary }, await recentPublished().catch(() => []))
  if (repeat) {
    const [row] = await db.select({ id: articles.id }).from(articles).where(eq(articles.slug, repeat.slug)).limit(1)
    const added = row ? await attachVideo(row.id, repeat.slug, clip, st.headline) : false
    await patchClip(clip.slug, { status: added ? 'attached' : 'skipped', tries, lastTryAt: tryAt, doneAt: tryAt, articleSlug: repeat.slug, result: added ? `video added to /article/${repeat.slug}` : `same event as /article/${repeat.slug}, which already has a video` })
    log(added ? `video added to /article/${repeat.slug}` : `same event as /article/${repeat.slug} (already has a video)`)
    return null
  }

  // The publishers' reports on the same statement or event: without them there is too little to write 600 checked words.
  const pool = freshStories(ctx.stories, now, CONTEXT_MAX_AGE_MIN)
  const cands = clipStoryCandidates(st, pool)
  const pick = await matchClipToReport(
    st,
    cands.map((c) => ({ title: c.story.lead.title, summary: c.story.items.map((i) => i.summary ?? '').find((x) => x.length > 30) ?? c.story.lead.summary ?? '' })),
  )
  if (pick === null) {
    await patchClip(clip.slug, { tries, lastTryAt: tryAt, result: `no report on this yet (${cands.length} looked at), tried again later` })
    log(`no matching report (${cands.length} candidates${cands.length ? `: ${cands.map((c) => c.story.lead.title.slice(0, 60)).join(' | ')}` : ''})`)
    return null
  }
  const story = cands[pick].story
  const frame = clip.frame ?? clip.poster
  try {
    const built = await buildArticleFromStory(
      toRef(story),
      {
        categories: [{ id: target.id, slug: target.slug, name: target.name }],
        fixedCategoryId: target.id,
        wordLength: ctx.wordLength,
        faqCount: ctx.faqCount,
        imageMode: 'licensed_first',
        uploadedBy: target.authorId,
        ...(slug === UP_SLUG ? { extraRules: upStoryRules(story) } : {}),
      },
      // The frame is padded to 16:9 whatever its shape (a vertical clip gives a vertical frame).
      { statement: st, videoUrl: clip.video!, frameUrl: frame, portrait: true },
    )
    if (slug === UP_SLUG && notUpStory(built.title, `${built.excerpt ?? ''}\n${htmlToText(built.content)}`)) throw new SkipStory('not a UP story')
    const saved = await saveBuiltArticle(built, target.authorId, ctx.autoPublish, { strength: story.publisherCount, publishers: story.publisherCount })
    await attachVideo(saved.id, saved.slug, clip, st.headline)
    const done = new Date().toISOString()
    await patchClip(clip.slug, { status: saved.published ? 'published' : 'draft', tries, lastTryAt: tryAt, doneAt: done, articleSlug: saved.slug, result: saved.published ? `article /article/${saved.slug}` : `draft (${saved.holdReason ?? 'auto-publish is off'})` })
    log(saved.published ? `published /article/${saved.slug}` : `draft: ${saved.holdReason}`)
    return {
      status: saved.published ? 'published' : 'draft',
      message: saved.published ? 'Published from an IANS clip.' : `Saved as a draft from an IANS clip: ${saved.holdReason ?? 'auto-publish is off'}.`,
      category: target.name,
      author: target.authorName,
      title: saved.title,
      slug: saved.slug,
      notices: [],
      attempts: [{ title: st.headline, category: target.slug, result: saved.published ? 'published (IANS clip)' : 'draft (IANS clip)' }],
    }
  } catch (err) {
    const why = err instanceof Error ? err.message.slice(0, 200) : 'unknown error'
    if (!(err instanceof SkipStory)) console.error('IANS clip article error:', clip.slug, err)
    // One written attempt per clip: an article the checks refused is not written again (each attempt costs model calls).
    // Only a report page that could not be read (no model call spent) is tried again later.
    const unreadable = err instanceof SkipStory && err.kind === 'unreadable'
    await patchClip(clip.slug, { tries, lastTryAt: tryAt, result: `not written: ${why}`, ...(unreadable ? {} : { status: 'skipped' as const, doneAt: new Date().toISOString() }) })
    log(`not written: ${why}`)
    return null
  }
}
