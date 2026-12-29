import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { and, desc, eq, gt } from 'drizzle-orm'
import { authoriseCron } from '@/lib/news/cronGate'
import { db } from '@/lib/db'
import { articles } from '@/lib/db/schema'
import { getSetting, setSetting } from '@/lib/settings'
import {
  addNewest,
  isNightBackup,
  isNightLogEntry,
  NIGHT_BACKUP_MAX,
  NIGHT_BACKUP_KEY as BACKUP_KEY,
  NIGHT_LOG_KEY,
  NIGHT_LOG_MAX,
  nightRepair,
  parseList,
  type NightBackup,
  type NightLogEntry,
} from '@/lib/news/nightFix'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** The automatic articles published in this many hours before the run are checked (a little over a day, so none is missed). */
const WINDOW_HOURS = 26

/**
 * The nightly quality fix (owner 25 Dec 2026, "Raat wala check tum khud fix kr diya kro automatic"): Vercel cron at 9 PM IST, or
 * GitHub `night-fix.yml` by hand. Repairs the last day's automatic articles by the publish gate's rules without a model call
 * (lib/news/nightFix.ts); an article that cannot be repaired that way goes to draft. Every change is logged in Admin > News
 * Automation and the old version is kept: GET ?restore=<slug> puts it back. ?dry=1 only reports.
 */
export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'night-fix.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const params = request.nextUrl.searchParams
  const backups = parseList<NightBackup>(await getSetting(BACKUP_KEY), isNightBackup)

  const restore = params.get('restore')
  if (restore) {
    const b = backups.find((x) => x.slug === restore)
    if (!b) return NextResponse.json({ restored: false, reason: 'no saved version' }, { status: 404 })
    await db.update(articles).set({ content: b.content, faqs: b.faqs, status: b.status }).where(eq(articles.id, b.id))
    revalidatePath(`/article/${b.slug}`)
    revalidatePath('/')
    return NextResponse.json({ restored: true, slug: b.slug, status: b.status })
  }

  const dry = params.get('dry') === '1'
  const since = new Date(Date.now() - WINDOW_HOURS * 60 * 60 * 1000)
  const rows = await db
    .select()
    .from(articles)
    .where(and(eq(articles.status, 'published'), eq(articles.isAiGenerated, true), gt(articles.publishedAt, since)))
    .orderBy(desc(articles.publishedAt))
    .limit(60)

  const at = new Date().toISOString()
  const log: NightLogEntry[] = []
  const saved: NightBackup[] = []
  for (const r of rows) {
    const res = nightRepair({ title: r.title, content: r.content, faqs: r.faqs ?? null, excerpt: r.excerpt, seoDescription: r.seoDescription })
    const drafted = res.remaining.length > 0
    if (res.changes.length === 0 && !drafted && res.flags.length === 0) continue
    log.push({ at, slug: r.slug, title: r.title, changes: res.changes, remaining: res.remaining, flags: res.flags, drafted })
    if (dry || (res.changes.length === 0 && !drafted)) continue
    saved.push({ id: r.id, slug: r.slug, at, status: r.status, content: r.content, faqs: r.faqs ?? null })
    await db
      .update(articles)
      .set({ content: res.content, faqs: res.faqs, ...(drafted ? { status: 'draft' } : {}), updatedAt: r.updatedAt })
      .where(eq(articles.id, r.id))
    revalidatePath(`/article/${r.slug}`)
  }

  if (!dry && log.length > 0) {
    // The backups are written first: a log that names a change always has its old version behind it.
    await setSetting(BACKUP_KEY, JSON.stringify(addNewest(backups.filter((b) => !saved.some((s) => s.id === b.id)), saved, NIGHT_BACKUP_MAX)))
    const old = parseList<NightLogEntry>(await getSetting(NIGHT_LOG_KEY), isNightLogEntry)
    await setSetting(NIGHT_LOG_KEY, JSON.stringify(addNewest(old, log, NIGHT_LOG_MAX)))
    revalidatePath('/')
  }
  return NextResponse.json({ dry, checked: rows.length, changed: log.filter((l) => !l.drafted && l.changes.length > 0).length, flagged: log.filter((l) => (l.flags ?? []).length > 0).length, drafted: log.filter((l) => l.drafted).length, log })
}
