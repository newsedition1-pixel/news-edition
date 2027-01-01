import 'server-only'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { and, count, desc, eq, gte, inArray, isNull, max, ne, or } from 'drizzle-orm'
import { discoverStories } from './feeds'
import { dropCoveredStories } from './fresh'
import { buildArticleFromStory, SkipStory, type StoryRef } from './pipeline'
import { saveBuiltArticle } from './publish'
import { alternativeCategories, classifyStory, DESKS, pickAuthorId, refileCategory, SCHEDULE_SLUGS, UP_SLUG, notUpStory } from './desks'
import { parseUpDailyCap, parseUpMaxAgeMin, rankUpStories, upLaneBlocked, upStoryRules } from './upDesk'
import { planStateSections, STATE_SECTION_SLUGS } from './stateSections'
import { revalidatePath } from 'next/cache'
import { findRepeatedArticle, recentPublished } from './sameEventDb'
import type { RecentOwn } from './sameEvent'
import { htmlToText } from '@/lib/seo'
import { categoryCounts24h, categoryViews } from './coverage'
import { appetiteFromViews, rankCandidates } from './viewership'
import { getNewsAutoPublish, getNewsScheduleEnabled, getNewsWordLength, getSetting, setSetting, NEWS_SCHEDULE_FAILED_KEY } from '@/lib/settings'
import { addFailed, hasFailed, parseFailed } from './failed'
import { expireBreaking } from './placementDb'
import type { Story } from './cluster'
import { allowedSoFar, istDayStart, parseDailyCap } from './pace'
import { xBreakingMinPublishers } from '@/lib/social/xplan'
import { flashMaxAgeMin, isFlashStory } from '@/lib/social/xflash'
import { orgOfPublisher } from '@/lib/social/xposts'
import { freshStories, parseMaxAgeMin, stillFresh } from './maxAge'
import { runClipLane } from '@/lib/ians/clipLane'
import { BREAKING_LANE_MAX_ATTEMPTS, BREAKING_LANE_MAX_TRIES, BREAKING_MIN_GAP_MS, breakingCandidates, parseBreakingExtra } from './breaking'

/** Two runs closer together than this are treated as one (GitHub can fire a late run right behind the next). */
const MIN_GAP_MS = 20 * 60 * 1000
/** Do not start another attempt after this long; one attempt can take about two minutes. */
const START_BUDGET_MS = 120_000
/** The function may run 300 seconds; the breaking watch has spent some of them before it calls this. */
const RUN_MS = 250_000
/** Stories written by the model (and rejected) in one run before it gives up. Unreadable pages cost no model call and do not count. */
const MAX_ATTEMPTS = 4
/**
 * Stories looked at in one run, readable or not. Raised from 9 (and 3 per category, 3 in the UP lane) on 24 Dec 2026:
 * stories with no primary material are now skipped before any model call, so a run looks at more of them to keep
 * the daily 8 + 6 articles.
 */
const MAX_TRIES = 14
/** Stories tried per category before moving on. */
const PER_CATEGORY = 5
/** How many of the top-ranked stories are written to the runtime log with their reasons. */
const RANK_LOG = 5
// Three at most since 24 Dec 2026: six FAQs mostly repeated the article (AdSense "Low-value content"); weak ones are dropped (contentFix.ts).
const SCHEDULE_FAQS = 3
/** Uttar Pradesh lane (lib/news/upDesk.ts): stories looked at, and written, in one run. */
const UP_LANE_MAX_TRIES = 5
const UP_LANE_MAX_ATTEMPTS = 2

/**
 * The State menu's sections (lib/news/stateSections.ts): renames Haryana News and Uttar Pradesh News to Haryana and Uttar Pradesh
 * (owner 24 Dec 2026), and creates the Uttar Pradesh (23 Dec) and Delhi, Maharashtra, Karnataka, Tamil Nadu and Kerala (24 Dec)
 * sections under State when they are missing. An admin may rename, move or switch them off afterwards; that is left alone.
 * Returns the Uttar Pradesh section's id, or null when there is none (Haryana missing too, or the insert failed).
 */
async function ensureStateSections(): Promise<number | null> {
  const rows = await db
    .select({ id: categories.id, slug: categories.slug, name: categories.name, parentId: categories.parentId, color: categories.color, sortOrder: categories.sortOrder })
    .from(categories)
    .where(inArray(categories.slug, STATE_SECTION_SLUGS))
  const plan = planStateSections(rows)
  let upId = rows.find((r) => r.slug === UP_SLUG)?.id ?? null
  for (const r of plan.renames) {
    await db.update(categories).set({ name: r.to, updatedAt: new Date() }).where(eq(categories.id, r.id))
    console.log(`Renamed category ${r.slug} to "${r.to}"`)
  }
  for (const c of plan.creates) {
    const [made] = await db
      .insert(categories)
      .values({ name: c.name, slug: c.slug, description: c.description, color: c.color ?? undefined, parentId: c.parentId, sortOrder: c.sortOrder, isActive: true })
      .onConflictDoNothing({ target: categories.slug })
      .returning({ id: categories.id })
    if (made) console.log(`Created category ${c.name} (${c.slug}) under State`)
    if (made && c.slug === UP_SLUG) upId = made.id
  }
  // The menu is in every page, and article pages are kept until they are purged: purge them all once, so no page shows old names.
  if (plan.renames.length > 0 || plan.creates.length > 0) {
    try {
      revalidatePath('/', 'layout')
    } catch (err) {
      console.error('Menu refresh after the State sections change failed:', err)
    }
  }
  return upId
}

/** UP articles (AI, published) since `since`, and when the last UP AI article was saved. */
async function upActivity(upId: number, since: Date): Promise<{ today: number; lastAt: number | null }> {
  const [[{ n }], [{ at }]] = await Promise.all([
    db
      .select({ n: count() })
      .from(articles)
      .where(and(eq(articles.isAiGenerated, true), eq(articles.status, 'published'), eq(articles.categoryId, upId), gte(articles.publishedAt, since))),
    db
      .select({ at: max(articles.createdAt) })
      .from(articles)
      .where(and(eq(articles.isAiGenerated, true), eq(articles.categoryId, upId))),
  ])
  return { today: n, lastAt: at ? new Date(at as unknown as string | Date).getTime() : null }
}

export interface DeskStatus {
  authorName: string
  /** The author account used for this desk, or null when no such account exists. */
  authorId: string | null
  categories: { slug: string; name: string | null; active: boolean }[]
}

/** Which author account and which categories each desk resolves to right now. */
export async function loadDesks(): Promise<DeskStatus[]> {
  const [people, cats] = await Promise.all([
    db.select({ id: users.id, name: users.name, role: users.role, banned: users.banned, createdAt: users.createdAt }).from(users).limit(2000),
    db.select({ id: categories.id, slug: categories.slug, name: categories.name, isActive: categories.isActive }).from(categories).where(inArray(categories.slug, SCHEDULE_SLUGS)),
  ])
  return DESKS.map((d) => ({
    authorName: d.authorName,
    authorId: pickAuthorId(people, d.authorName),
    categories: d.slugs.map((slug) => {
      const c = cats.find((x) => x.slug === slug)
      return { slug, name: c?.name ?? null, active: !!c?.isActive }
    }),
  }))
}

export interface ScheduleStatus {
  enabled: boolean
  autoPublish: boolean
  desks: DeskStatus[]
  last: { title: string; slug: string; publishedAt: string | null; authorName: string | null; category: string | null } | null
}

export async function getScheduleStatus(): Promise<ScheduleStatus> {
  const [enabled, autoPublish, desks, lastRows] = await Promise.all([
    getNewsScheduleEnabled(),
    getNewsAutoPublish(),
    loadDesks(),
    db
      .select({ title: articles.title, slug: articles.slug, publishedAt: articles.publishedAt, authorName: users.name, category: categories.name })
      .from(articles)
      .leftJoin(users, eq(articles.authorId, users.id))
      .leftJoin(categories, eq(articles.categoryId, categories.id))
      .where(and(eq(articles.isAiGenerated, true), eq(articles.status, 'published')))
      .orderBy(desc(articles.publishedAt))
      .limit(1),
  ])
  const l = lastRows[0]
  return {
    enabled,
    autoPublish,
    desks,
    last: l ? { title: l.title, slug: l.slug, publishedAt: l.publishedAt ? l.publishedAt.toISOString() : null, authorName: l.authorName, category: l.category } : null,
  }
}

export interface ScheduleOutcome {
  /** 'waiting' = written, and read by the final desks in the next 2-minute run (finalDeskRun.ts). */
  status: 'published' | 'waiting' | 'draft' | 'skipped' | 'disabled' | 'failed'
  message: string
  category?: string
  author?: string
  title?: string
  slug?: string
  /** Desks that could not be used and why (missing author account, missing category). */
  notices: string[]
  attempts: { title: string; category: string; result: string }[]
}

/** " (featured, breaking)" for the log line, or nothing. */
function placementLabel(p: { featured: boolean; breaking: boolean }): string {
  const tags = [p.breaking ? 'breaking' : '', p.featured ? 'featured' : ''].filter(Boolean)
  return tags.length ? ` (${tags.join(', ')})` : ''
}

function toStoryRef(s: Story): StoryRef {
  return { title: s.lead.title, sources: s.publishers.map((p) => ({ name: p.name, url: p.url, title: p.title })), trendTerm: s.trendMatch }
}

/**
 * One scheduled run: rank every fresh story by expected readership (lib/news/viewership.ts, owner 22 Dec 2026) and write the
 * highest under its category's author. If it fails the checks, try the next one. Publishes at most one article per run.
 * Until 22 Dec 2026 the run took the category that had waited longest first, whatever its stories were worth.
 *
 * Breaking news goes first (owner decision 28 Nov 2026, lib/news/breaking.ts): a fresh story carried by 2+ trusted
 * publishers with an urgent headline is written before the category rotation, may use the gap after a recent article
 * (5 minutes instead of 20) and the room beyond the daily pace (up to NEWS_BREAKING_EXTRA more articles a day), and
 * is handed to X as breaking news. It still has to pass the fact check and the audit.
 *
 * `breakingOnly` is the breaking watch (`GET /api/cron/breaking`, called every few minutes): only the fast lane runs, the normal flow
 * never does. `stories` hands over a discovery the caller has already made, so the feeds are read once per call.
 */
export async function runScheduledArticle(opts: { force?: boolean; breakingOnly?: boolean; stories?: Story[] } = {}): Promise<ScheduleOutcome> {
  const startedAt = Date.now()
  const out: ScheduleOutcome = { status: 'skipped', message: '', notices: [], attempts: [] }

  if (!(await getNewsScheduleEnabled())) return { ...out, status: 'disabled', message: 'The schedule is paused in Admin → News Automation.' }

  // Breaking is for the first hours only: take the flag off AI articles that are older than that.
  await expireBreaking().catch((err) => console.error('Expire breaking failed:', err))

  // Why the normal flow must not run now (null = it may), and whether breaking news may still go out.
  let blocked: string | null = null
  let breakingRoom = true
  // The Uttar Pradesh section and its own daily budget (lib/news/upDesk.ts): UP articles do not count against NEWS_DAILY_CAP.
  const upId = await ensureStateSections().catch((err) => {
    console.error('State sections check failed:', err)
    return null
  })
  const upCap = parseUpDailyCap(process.env.UP_DAILY_CAP)
  const upToday = upId !== null && upCap > 0 ? await upActivity(upId, istDayStart(new Date())).catch(() => null) : null
  const upRoom = upToday !== null && upToday.today < upCap
  if (!opts.force) {
    const [recent] = await db
      .select({ createdAt: articles.createdAt })
      .from(articles)
      .where(eq(articles.isAiGenerated, true))
      .orderBy(desc(articles.createdAt))
      .limit(1)
    const sinceLast = recent ? Date.now() - recent.createdAt.getTime() : Number.POSITIVE_INFINITY
    if (sinceLast < BREAKING_MIN_GAP_MS) {
      return { ...out, message: 'An AI article was saved less than 5 minutes ago, so this run did nothing.' }
    }

    // Daily volume (owner decision 25 Nov 2026): about NEWS_DAILY_CAP (default 20) a day, spread evenly over the IST day.
    const now = new Date()
    const cap = parseDailyCap(process.env.NEWS_DAILY_CAP)
    const allowed = allowedSoFar(now, cap)
    const [{ n }] = await db
      .select({ n: count() })
      .from(articles)
      .where(
        and(
          eq(articles.isAiGenerated, true),
          eq(articles.status, 'published'),
          gte(articles.publishedAt, istDayStart(now)),
          ...(upId !== null ? [or(isNull(articles.categoryId), ne(articles.categoryId, upId))] : []),
        ),
      )
    if (sinceLast < MIN_GAP_MS) blocked = 'An AI article was saved less than 20 minutes ago, so this run did nothing.'
    else if (n >= allowed) blocked = `Daily pace: ${n} AI articles published today, ${allowed} of ${cap} allowed by now, so this run did nothing.`
    // Breaking news may go beyond the normal volume, up to a hard ceiling for the day.
    breakingRoom = n < cap + parseBreakingExtra(process.env.NEWS_BREAKING_EXTRA)
    if (blocked && !breakingRoom && !upRoom) return { ...out, message: blocked }
  }

  // Which categories can be used: the category must exist and be active, and its author account must exist.
  const desks = await loadDesks()
  const cats = await db
    .select({ id: categories.id, slug: categories.slug, name: categories.name })
    .from(categories)
    .where(and(inArray(categories.slug, SCHEDULE_SLUGS), eq(categories.isActive, true)))
  const usable = new Map<string, { id: number; slug: string; name: string; authorId: string; authorName: string }>()
  for (const d of desks) {
    if (!d.authorId) out.notices.push(`No author account named "${d.authorName}" — its categories (${d.categories.map((c) => c.slug).join(', ')}) are skipped. Create the account in Admin → Users.`)
    for (const c of d.categories) {
      const cat = cats.find((x) => x.slug === c.slug)
      if (!cat) {
        out.notices.push(`Category "${c.slug}" does not exist or is inactive, so it is skipped.`)
        continue
      }
      if (d.authorId) usable.set(c.slug, { ...cat, authorId: d.authorId, authorName: d.authorName })
    }
  }
  if (usable.size === 0) return { ...out, status: 'failed', message: 'No category has both an active category and an author account, so nothing can be published.' }

  // When each category last had a scheduled article: the most recent one's category gets a small penalty in the ranking.
  const lastRows = await db
    .select({ slug: categories.slug, at: max(articles.publishedAt) })
    .from(articles)
    .innerJoin(categories, eq(articles.categoryId, categories.id))
    .where(and(eq(articles.isAiGenerated, true), eq(articles.status, 'published'), inArray(categories.slug, [...usable.keys()])))
    .groupBy(categories.slug)
  const last: Record<string, number | null> = {}
  for (const slug of usable.keys()) last[slug] = null
  for (const r of lastRows) last[r.slug] = r.at ? new Date(r.at as unknown as string | Date).getTime() : null
  const lastSlug = Object.entries(last).reduce<[string, number] | null>((best, [slug, at]) => (at !== null && (!best || at > best[1]) ? [slug, at] : best), null)?.[0] ?? null

  const stories = opts.stories ?? (await discoverStories('')).stories
  if (stories.length === 0) return { ...out, message: 'No stories could be loaded from the trusted publishers right now.' }
  const notCovered = await dropCoveredStories(stories)
  if (notCovered.length === 0) return { ...out, message: 'Every current story has already been covered.' }
  // Only the latest news (owner 21 Dec 2026, lib/news/maxAge.ts): every report used must be at most NEWS_MAX_AGE_MIN (90) minutes old
  // by the publisher's own time. Covered stories are dropped first, on all their reports, so an old report we used still counts.
  const maxAgeMin = parseMaxAgeMin(process.env.NEWS_MAX_AGE_MIN)
  const fresh = freshStories(notCovered, Date.now(), maxAgeMin)
  if (fresh.length === 0) return { ...out, message: `No new story from the last ${maxAgeMin} minutes, so this run did nothing.` }

  const byCategory = new Map<string, Story[]>()
  const alternatives = new Map<Story, string[]>()
  const slugOf = new Map<Story, string>()
  for (const s of fresh) {
    const text = { title: s.lead.title, summary: s.lead.summary, publisherKeys: s.publishers.map((p) => p.key) }
    const slug = classifyStory(text)
    slugOf.set(s, slug)
    byCategory.set(slug, [...(byCategory.get(slug) ?? []), s])
    alternatives.set(s, alternativeCategories(text))
  }
  // Every category should get an article every day: one with none in the last 24 hours gets a bonus in the ranking and may
  // also take a story that fits it second best.
  const [counts, views] = await Promise.all([
    categoryCounts24h([...usable.keys()]).catch(() => ({}) as Record<string, number>),
    categoryViews([...usable.keys()]).catch(() => []),
  ])
  const overdue = new Set([...usable.keys()].filter((slug) => counts[slug] === 0))
  // How well each category is read on the site (1 = average, or not enough data yet).
  const appetite = appetiteFromViews(views)

  const [wordLength, autoPublish] = await Promise.all([getNewsWordLength(), getNewsAutoPublish()])

  // Stories that failed recently are not tried again (they would fail the same way).
  let failed = parseFailed(await getSetting(NEWS_SCHEDULE_FAILED_KEY), Date.now())
  let modelAttempts = 0
  let looked = 0

  type Target = { id: number; slug: string; name: string; authorId: string; authorName: string }
  // Our published articles of the last 48 hours, read once per run for the same-event check.
  let recentOwn: RecentOwn[] | undefined

  /**
   * Writes and saves one story. Returns the outcome when an article (or a draft) was saved. Otherwise it was refused:
   * `cheap` means no model call was spent (already covered, page unreadable), so the next story may be tried at once.
   */
  const tryStory = async (
    story: Story,
    slug: string,
    target: Target,
    breaking: boolean,
    extra: { extraRules?: string[]; maxAgeMin?: number } = {},
  ): Promise<{ outcome: ScheduleOutcome } | { cheap: boolean }> => {
    const ageLimit = extra.maxAgeMin ?? maxAgeMin
    const ref = toStoryRef(story)
    const urls = ref.sources.map((x) => x.url)
    const attempt = { title: ref.title, category: slug, result: '' }
    out.attempts.push(attempt)
    try {
      const dupe = await db.select({ id: articles.id }).from(articles).where(inArray(articles.sourceUrl, urls)).limit(1)
      if (dupe.length > 0) {
        attempt.result = 'already covered'
        return { cheap: true }
      }
      // Same event as one of our articles of the last 48 hours, told in other words (lib/news/sameEvent.ts, 16 Dec 2026)?
      recentOwn ??= await recentPublished().catch(() => [])
      const repeat = await findRepeatedArticle({ titles: story.items.map((i) => i.title), summary: story.lead.summary }, recentOwn)
      if (repeat) {
        attempt.result = `already covered: same event as /article/${repeat.slug}`
        failed = addFailed(failed, urls, Date.now())
        await setSetting(NEWS_SCHEDULE_FAILED_KEY, JSON.stringify(failed)).catch(() => undefined)
        return { cheap: true }
      }
      const built = await buildArticleFromStory(ref, {
        categories: [{ id: target.id, slug: target.slug, name: target.name }],
        fixedCategoryId: target.id,
        wordLength,
        faqCount: SCHEDULE_FAQS,
        imageMode: 'licensed_first',
        uploadedBy: target.authorId,
        ...(extra.extraRules?.length ? { extraRules: extra.extraRules } : {}),
      })
      // Final category check on the written article (desks.ts refileCategory, 16 Dec 2026): the planned category came
      // from a headline and a feed summary; the finished text can show that the story belongs to another desk.
      // A UP article stays in the UP section, and an article of another desk is never moved into it (it has its own lane and budget).
      const refiled =
        target.slug === UP_SLUG
          ? null
          : refileCategory({ title: built.title, excerpt: built.excerpt, text: htmlToText(built.content) }, target.slug, [...usable.keys()].filter((s) => s !== UP_SLUG))
      // 25 Dec 2026 check: a Delhi court case went into Uttar Pradesh because the complainant grew up in a UP district. A UP-lane
      // article that names other places more often than UP is not filed under UP; the lane tries its next story.
      if (target.slug === UP_SLUG && notUpStory(built.title, `${built.excerpt ?? ''}\n${htmlToText(built.content)}`)) {
        throw new SkipStory('not a UP story (set elsewhere, or a national story that names UP only in passing)')
      }
      const planned = target
      if (refiled) {
        target = usable.get(refiled) ?? target
        built.categoryId = target.id
        console.log(`Category check: "${built.title.slice(0, 80)}" moved from ${planned.slug} to ${target.slug}`)
      }
      // Writing takes minutes: the reports must still be inside the age limit when the article goes out (lib/news/maxAge.ts).
      const age = stillFresh(story, Date.now(), ageLimit)
      if (!age.ok) throw new SkipStory(`news older than ${ageLimit} minutes by the time the article was ready (oldest report ${age.oldestMin ?? '?'} min)`)
      // Only a story that just broke goes to X as breaking news (owner 18 Dec 2026, "naa ki koi purani news breaking krk post"); the
      // site's own publishing, ticker and placement do not change.
      const flash = isFlashStory(
        story.items.map((i) => i.title),
        story.items.map((i) => i.publishedAt),
        Date.now(),
        flashMaxAgeMin(process.env.X_FLASH_MAX_AGE_MIN),
        story.items.map((i) => orgOfPublisher(i.publisherKey)),
      )
      const saved = await saveBuiltArticle(built, target.authorId, autoPublish, {
        strength: story.publisherCount + (story.trendMatch ? 1 : 0),
        publishers: story.publisherCount,
        ...(breaking ? { breaking: true } : {}),
        flash,
        deadline: startedAt + RUN_MS,
      })
      attempt.result = (saved.published ? 'published' : saved.waiting ? 'written, waiting for the final desks' : `draft (${saved.holdReason ?? 'auto-publish is off'})`) + (target !== planned ? ` (moved from ${planned.slug} to ${target.slug})` : '') + ` (news ${age.oldestMin} min old)`
      const lane = breaking ? ' through the breaking lane' : ''
      return {
        outcome: {
          ...out,
          status: saved.published ? 'published' : saved.waiting ? 'waiting' : 'draft',
          message: saved.waiting ? `Written${lane}; goes live when the final desks pass it.` : saved.published ? `Published${lane}${placementLabel(saved.placement)}.` : `Saved as a draft${lane}: ${saved.holdReason ?? 'auto-publish is off'}.`,
          category: target.name,
          author: target.authorName,
          title: saved.title,
          slug: saved.slug,
        },
      }
    } catch (err) {
      const unreadable = err instanceof SkipStory && err.kind === 'unreadable'
      attempt.result = err instanceof SkipStory ? `skipped: ${err.message}` : `failed: ${err instanceof Error ? err.message : 'unknown error'}`
      if (!(err instanceof SkipStory)) console.error('Scheduled article error:', urls[0], err)
      failed = addFailed(failed, urls, Date.now())
      await setSetting(NEWS_SCHEDULE_FAILED_KEY, JSON.stringify(failed)).catch(() => undefined)
      return { cheap: unreadable }
    }
  }

  // Breaking news first: no category rotation, no daily pace, a 5-minute gap instead of 20 (lib/news/breaking.ts).
  if (breakingRoom) {
    // A story the audit holds as a draft does not go out: the next breaking story is tried, and the draft is reported if none goes live.
    let draft: ScheduleOutcome | null = null
    for (const story of breakingCandidates(fresh, Date.now(), xBreakingMinPublishers(process.env.X_BREAKING_MIN_PUBLISHERS))) {
      if (modelAttempts >= BREAKING_LANE_MAX_ATTEMPTS || looked >= BREAKING_LANE_MAX_TRIES || Date.now() - startedAt > START_BUDGET_MS) break
      const slug = slugOf.get(story)
      const target = slug ? usable.get(slug) : undefined
      // UP stories go through the UP lane below, with its 40-minute window and its own budget.
      if (!slug || !target || slug === UP_SLUG) continue
      if (hasFailed(failed, story.publishers.map((p) => p.url))) continue
      looked++
      const r = await tryStory(story, slug, target, true)
      if ('outcome' in r) {
        if (r.outcome.status !== 'draft') return r.outcome
        draft ??= r.outcome
        modelAttempts++
      } else if (!r.cheap) modelAttempts++
    }
    if (draft) return draft
  }

  const upTarget = usable.get(UP_SLUG)

  // IANS clips as articles (owner 31 Dec 2026, "iska to article hona chahiye ... vo clip/bytes website me add kr sakte ho";
  // lib/ians/clipLane.ts): the newest clip the workflows sent becomes an article on the statement, with the video on the page,
  // ahead of the UP lane and the normal flow but inside their budgets (a UP clip takes a UP slot, any other clip a normal one).
  if (!opts.force && Date.now() - startedAt < START_BUDGET_MS) {
    const upBlocked = upTarget && upToday ? upLaneBlocked({ now: new Date(), cap: upCap, publishedToday: upToday.today, lastUpAt: upToday.lastAt }) : 'the UP section is not available'
    const clipOut = await runClipLane({ usable, normalBlocked: blocked, upBlocked, stories: notCovered, wordLength, autoPublish, faqCount: SCHEDULE_FAQS, deadline: startedAt + RUN_MS }).catch((err) => {
      console.error('IANS clip lane error:', err)
      return null
    })
    if (clipOut) return clipOut
  }

  // Uttar Pradesh lane (owner 23 Dec 2026, lib/news/upDesk.ts): the freshest (at most 40 minutes) and most read UP story, under
  // Amit Gautam, on its own daily budget. Runs in the 30-minute call and in the 10-minute breaking watch.
  if (upTarget && upToday) {
    const why = upLaneBlocked({ now: new Date(), cap: upCap, publishedToday: upToday.today, lastUpAt: upToday.lastAt })
    if (why) console.log(`UP lane: ${why}`)
    else {
      const upMaxAge = parseUpMaxAgeMin(process.env.UP_MAX_AGE_MIN)
      const upFresh = freshStories(notCovered, Date.now(), upMaxAge).filter(
        (s) => classifyStory({ title: s.lead.title, summary: s.lead.summary, publisherKeys: s.publishers.map((p) => p.key) }) === UP_SLUG && !hasFailed(failed, s.publishers.map((p) => p.url)),
      )
      const upRanked = rankUpStories(upFresh, Date.now(), appetite[UP_SLUG] ?? 1)
      console.log(`UP lane (${upMaxAge} min window): ${upRanked.slice(0, RANK_LOG).map((c) => `[${c.score}] ${c.story.lead.title.slice(0, 70)} (${c.reasons.join(', ')})`).join(' | ') || 'no fresh UP story'}`)
      let upDraft: ScheduleOutcome | null = null
      let upTries = 0
      let upAttempts = 0
      for (const c of upRanked) {
        if (upTries >= UP_LANE_MAX_TRIES || upAttempts >= UP_LANE_MAX_ATTEMPTS || Date.now() - startedAt > START_BUDGET_MS) break
        upTries++
        const r = await tryStory(c.story, UP_SLUG, upTarget, false, { extraRules: upStoryRules(c.story), maxAgeMin: upMaxAge })
        if ('outcome' in r) {
          if (r.outcome.status !== 'draft') return r.outcome
          upDraft ??= r.outcome
          upAttempts++
        } else if (!r.cheap) upAttempts++
      }
      if (upDraft) return upDraft
    }
  }

  if (opts.breakingOnly) return { ...out, message: 'No breaking or Uttar Pradesh story to write right now.' }
  // Nothing breaking or UP went out; the normal flow only runs when its own guards allow it.
  if (blocked) return { ...out, message: blocked }

  // Most readers first (lib/news/viewership.ts): reader reach, Google search demand and the site's own views per category.
  const ranked = rankCandidates({
    stories: fresh.filter((s) => !hasFailed(failed, s.publishers.map((p) => p.url))),
    slugOf,
    alternatives,
    usable: new Set([...usable.keys()].filter((s) => s !== UP_SLUG)),
    overdue,
    appetite,
    lastSlug,
    now: Date.now(),
  })
  console.log(`Story ranking (expected readers): ${ranked.slice(0, RANK_LOG).map((c) => `[${c.score}] ${c.slug}: ${c.story.lead.title.slice(0, 70)} (${c.reasons.join(', ')})`).join(' | ') || 'none'}`)
  const perCategory = new Map<string, number>()
  const rejected = new Set<string>()
  for (const c of ranked) {
    const target = usable.get(c.slug)
    if (!target || rejected.has(c.slug) || (perCategory.get(c.slug) ?? 0) >= PER_CATEGORY) continue
    if (modelAttempts >= MAX_ATTEMPTS || looked >= MAX_TRIES || Date.now() - startedAt > START_BUDGET_MS) {
      return { ...out, message: 'No article passed the checks in this run (time or attempt limit reached).' }
    }
    looked++
    perCategory.set(c.slug, (perCategory.get(c.slug) ?? 0) + 1)
    const r = await tryStory(c.story, c.slug, target, false)
    if ('outcome' in r) return r.outcome
    if (r.cheap) continue // cheap: try the next story
    modelAttempts++
    rejected.add(c.slug) // the model wrote it and the checks said no: this category sits out the rest of the run
  }
  return { ...out, message: 'No fresh story matched a category that could be published, or none passed the checks.' }
}
