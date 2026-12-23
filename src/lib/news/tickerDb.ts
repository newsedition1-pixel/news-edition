import 'server-only'
import { and, desc, eq, gte, like } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles, settings } from '@/lib/db/schema'
import { ALERT_PREFIX, parseAlertRecord } from '@/lib/social/xalert'
import { buildTicker, TICKER_LINK_HOURS, type TickerAlert, type TickerItem } from './ticker'

const HOUR = 3_600_000

/** The breaking ticker's items: fresh X alerts and fresh breaking articles (see ticker.ts). Never throws: an error hides the ticker. */
export async function loadTicker(now = new Date()): Promise<TickerItem[]> {
  try {
    const since = new Date(now.getTime() - TICKER_LINK_HOURS * HOUR)
    const [alertRows, recent] = await Promise.all([
      db.select({ value: settings.value }).from(settings).where(and(like(settings.key, `${ALERT_PREFIX}%`), gte(settings.updatedAt, since))),
      db.select({
        id: articles.id, title: articles.title, slug: articles.slug, excerpt: articles.excerpt, tags: articles.tags,
        isBreaking: articles.isBreaking, publishedAt: articles.publishedAt,
      })
        .from(articles)
        .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, since)))
        .orderBy(desc(articles.publishedAt))
        .limit(60),
    ])
    const alerts: TickerAlert[] = []
    for (const r of alertRows) {
      const rec = parseAlertRecord(r.value)
      if (rec) alerts.push(rec)
    }
    return buildTicker({ alerts, articles: recent, now })
  } catch (err) {
    console.error('Ticker load failed:', err)
    return []
  }
}
