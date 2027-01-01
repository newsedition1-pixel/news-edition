import 'server-only'
import { revalidatePath } from 'next/cache'
import { and, asc, eq, inArray, like } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles, categories, settings, users } from '@/lib/db/schema'
import { getSetting, NEWS_AUDIT_LOG_KEY, setSetting } from '@/lib/settings'
import { notifyIndexing } from '@/lib/googleIndexing'
import { shareArticle } from '@/lib/social/share'
import { reviewArticle } from '@/lib/ai/finalDesks'
import { getAuditLog } from './auditDb'
import { publishGate } from './contentFix'
import { bylineAfterMove, pickAuthorId, SCHEDULE_SLUGS, UP_SLUG } from './desks'
import {
  addDeskEntry, DESK_LOG_KEY, MAX_TRIES, parseDeskLog, parsePending, PENDING_PREFIX, pendingState, type DeskArticle, type DeskContext, type DeskLogEntry, type Pending,
} from './finalDesks'
import { slugFromTitle } from './meta'
import { decidePlacement, type Placement } from './placement'
import { loadPlacementContext } from './placementDb'
import { outletAttributions, htmlToText } from './quality'

/**
 * Takes a written article through the final desks (finalDesks.ts) and puts it live on their pass. `saveBuiltArticle` leaves every
 * article here as a draft with a waiting note and runs it at once when the run has time; the 2-minute cron picks up what is left,
 * so a desk that could not answer delays an article and never lets one through unread.
 */

type Row = typeof articles.$inferSelect

export const dateInIndia = (d = new Date()) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(d)

const keyOf = (id: number) => `${PENDING_PREFIX}${id}`

export async function queueForDesks(p: Pending): Promise<void> {
  await setSetting(keyOf(p.id), JSON.stringify(p))
}

export async function getDeskLog(): Promise<DeskLogEntry[]> {
  return parseDeskLog(await getSetting(DESK_LOG_KEY).catch(() => null))
}

async function log(e: DeskLogEntry): Promise<void> {
  try {
    await setSetting(DESK_LOG_KEY, JSON.stringify(addDeskEntry(await getDeskLog(), e)))
  } catch (err) {
    console.error('Final desks: log not saved:', err)
  }
}

/** The audit card names the article's end: live, or held by the desks. */
async function settleAudit(slug: string, to: { slug: string; title: string; published: boolean; held: string | null }): Promise<void> {
  try {
    const entries = await getAuditLog()
    if (entries.some((e) => e.slug === slug)) await setSetting(NEWS_AUDIT_LOG_KEY, JSON.stringify(entries.map((e) => (e.slug === slug ? { ...e, ...to } : e))))
  } catch (err) {
    console.error('Final desks: audit log not updated:', err)
  }
}

/** The sections an article may be moved to. Uttar Pradesh has its own lane and budget, so nothing is moved into it (scheduler.ts). */
export async function deskSections(current: string | null): Promise<(typeof categories.$inferSelect)[]> {
  const rows = await db.select().from(categories).where(and(inArray(categories.slug, SCHEDULE_SLUGS), eq(categories.isActive, true)))
  return rows.filter((c) => c.slug !== UP_SLUG || c.slug === current)
}

export function deskArticleOf(r: Row, section: string): DeskArticle {
  return { title: r.title, seoTitle: r.seoTitle ?? '', seoDescription: r.seoDescription ?? '', excerpt: r.excerpt ?? '', html: r.content, faqs: r.faqs ?? [], section }
}

async function goLive(r: Row, a: DeskArticle, sections: { id: number; slug: string }[], fromSlug: string | null, p: Pending): Promise<{ slug: string; placement: Placement }> {
  const now = new Date()
  const category = sections.find((c) => c.slug === a.section)
  const moved = category && category.slug !== fromSlug
  let authorId = r.authorId
  if (moved) {
    const people = await db.select({ id: users.id, name: users.name, role: users.role, banned: users.banned, createdAt: users.createdAt }).from(users)
    const name = bylineAfterMove(people.find((u) => u.id === r.authorId)?.name, fromSlug, category.slug)
    if (name) authorId = pickAuthorId(people, name) ?? authorId
  }
  let slug = r.slug
  if (a.title !== r.title) {
    // Nobody has the address yet, so it follows the corrected headline.
    const wanted = slugFromTitle(a.title)
    const taken = await db.select({ id: articles.id }).from(articles).where(eq(articles.slug, wanted)).limit(1)
    slug = taken.length === 0 || taken[0].id === r.id ? wanted : `${wanted}-${now.getTime().toString(36)}`
  }
  const categoryId = moved ? category.id : r.categoryId
  let placement: Placement
  try {
    placement = decidePlacement({ ...p.placement, title: a.title }, await loadPlacementContext(categoryId, now))
  } catch (err) {
    console.error('Placement error:', err)
    placement = { featured: false, breaking: false, reason: 'placement failed' }
  }
  await db
    .update(articles)
    .set({
      title: a.title, slug, seoTitle: a.seoTitle || null, seoDescription: a.seoDescription || null, excerpt: a.excerpt || null, content: a.html, faqs: a.faqs.length ? a.faqs : null,
      categoryId, authorId, status: 'published', isFeatured: placement.featured, isBreaking: placement.breaking, publishedAt: now, updatedAt: now,
    })
    .where(and(eq(articles.id, r.id), eq(articles.status, 'draft')))
  console.log(`Placement: ${slug}: ${placement.reason}`)
  notifyIndexing(`${process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'}/article/${slug}`, 'URL_UPDATED')
  revalidatePath(`/article/${slug}`)
  revalidatePath('/')
  await shareArticle(r.id, p.share)
  return { slug, placement }
}

export interface DeskRun {
  /** 'waiting' = a desk could not answer, or another run has it: read again by the next run. */
  state: 'published' | 'held' | 'waiting' | 'none'
  slug?: string
  title?: string
  placement?: Placement
  reason: string
}

/** One waiting article, start to end. Never throws. */
export async function runDesksFor(id: number, deadline?: number): Promise<DeskRun> {
  const key = keyOf(id)
  let p: Pending | null = null
  try {
    const raw = await getSetting(key)
    p = parsePending(raw)
    if (!raw || !p) return { state: 'none', reason: 'nothing waits' }
    const state = pendingState(p, Date.now())
    if (state === 'busy') return { state: 'waiting', reason: 'another run is reading it' }
    // One run owns an article: the note is changed only if it still says what this run read.
    const claimed = { ...p, tries: p.tries + 1, claimedAt: new Date().toISOString() }
    const own = await db.update(settings).set({ value: JSON.stringify(claimed), updatedAt: new Date() }).where(and(eq(settings.key, key), eq(settings.value, raw))).returning({ key: settings.key })
    if (own.length === 0) return { state: 'waiting', reason: 'another run is reading it' }
    const clear = () => db.delete(settings).where(eq(settings.key, key))

    const [r] = await db.select().from(articles).where(eq(articles.id, id)).limit(1)
    // An editor published, changed the state of, or deleted it meanwhile: theirs stands.
    if (!r || r.status !== 'draft') {
      await clear()
      return { state: 'none', reason: 'no longer a draft' }
    }
    const at = new Date().toISOString()
    if (state === 'over') {
      const reason = p.tries >= MAX_TRIES ? `the final desks gave no answer in ${p.tries} tries` : 'waited too long for the final desks'
      await clear()
      await log({ at, slug: r.slug, title: r.title, outcome: 'held', desks: {}, reasons: [reason], changes: [] })
      await settleAudit(r.slug, { slug: r.slug, title: r.title, published: false, held: reason })
      return { state: 'held', slug: r.slug, title: r.title, reason }
    }

    const [from] = r.categoryId ? await db.select({ slug: categories.slug }).from(categories).where(eq(categories.id, r.categoryId)).limit(1) : []
    const fromSlug = from?.slug ?? null
    const sections = await deskSections(fromSlug)
    const ctx: DeskContext = { material: p.material, sections: sections.map((c) => ({ slug: c.slug, name: c.name })), today: dateInIndia() }
    const review = await reviewArticle(deskArticleOf(r, fromSlug ?? ''), ctx, { deadline })
    const desks = Object.fromEntries(review.verdicts.map((v) => [v.desk, v.score])) as DeskLogEntry['desks']
    console.log(`Final desks: ${review.outcome} "${r.title.slice(0, 80)}" ${JSON.stringify(desks)}, tokens ${JSON.stringify(review.tokens)}${review.reasons.length ? `: ${review.reasons.join(' | ').slice(0, 600)}` : ''}`)

    if (review.outcome === 'error') {
      await setSetting(key, JSON.stringify({ ...claimed, claimedAt: undefined }))
      await log({ at, slug: r.slug, title: r.title, outcome: 'error', desks, reasons: [...review.reasons, 'not published; read again by the next run'], changes: [] })
      return { state: 'waiting', slug: r.slug, title: r.title, reason: review.reasons.join('; ') }
    }
    let reasons = review.reasons
    let ok = review.outcome !== 'held'
    if (review.outcome === 'corrected') {
      // The corrections must not break a rule the article had passed before.
      const a = review.article
      const gate = publishGate({
        html: a.html, faqs: a.faqs, primaryKind: p.primaryKind, photoCover: p.photoCover, summaries: [a.title, a.seoTitle, a.excerpt, a.seoDescription],
        outletHits: outletAttributions(`${a.title}\n${htmlToText(a.html)}\n${a.faqs.map((f) => `${f.question} ${f.answer}`).join('\n')}`, p.outlets),
      })
      if (gate.length) {
        ok = false
        reasons = [...reasons, `after the corrections: ${gate.join('; ')}`]
      }
    }
    if (!ok) {
      await clear()
      await log({ at, slug: r.slug, title: r.title, outcome: 'held', desks, reasons, changes: review.changes })
      await settleAudit(r.slug, { slug: r.slug, title: r.title, published: false, held: `final desks: ${reasons.join('; ').slice(0, 500)}` })
      revalidatePath('/admin/articles')
      return { state: 'held', slug: r.slug, title: r.title, reason: reasons.join('; ') }
    }
    const live = await goLive(r, review.article, sections, fromSlug, p)
    await clear()
    await log({ at, slug: live.slug, title: review.article.title, outcome: review.outcome, desks, reasons, changes: review.changes })
    await settleAudit(r.slug, { slug: live.slug, title: review.article.title, published: true, held: null })
    revalidatePath('/admin/articles')
    return { state: 'published', slug: live.slug, title: review.article.title, placement: live.placement, reason: '' }
  } catch (err) {
    console.error(`Final desks: article ${id} not finished:`, err)
    return { state: 'waiting', reason: err instanceof Error ? err.message.slice(0, 200) : 'unknown error' }
  }
}

/** What earlier runs left waiting, oldest first. Called by the 2-minute cron; costs one small query when nothing waits. */
export async function runWaitingDesks(opts: { limit?: number; deadline?: number } = {}): Promise<string> {
  try {
    const rows = await db.select({ key: settings.key }).from(settings).where(like(settings.key, `${PENDING_PREFIX}%`)).orderBy(asc(settings.updatedAt)).limit(opts.limit ?? 2)
    const out: string[] = []
    for (const row of rows) {
      const id = Number(row.key.slice(PENDING_PREFIX.length))
      if (!Number.isInteger(id)) continue
      const r = await runDesksFor(id, opts.deadline)
      if (r.state !== 'none') out.push(`${r.title?.slice(0, 60) ?? id}: ${r.state}${r.reason ? ` (${r.reason.slice(0, 120)})` : ''}`)
    }
    return out.join(' | ')
  } catch (err) {
    console.error('Final desks: waiting list not read:', err)
    return ''
  }
}
