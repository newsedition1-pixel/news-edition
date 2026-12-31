import 'server-only'
import { db } from '@/lib/db'
import { settings } from '@/lib/db/schema'
import { like } from 'drizzle-orm'
import { getSetting, getSocialMode, setSetting } from '@/lib/settings'
import { loadChannelConfig, secretsOf, sendX } from './channels'
import { scrub } from './log'
import { postReply } from './xread'
import { ALERT_PREFIX, parseAlertRecord, type AlertRecord } from './xalert'
import { xModeOf } from './xplan'
import { originalPlanSkip } from './xoriginal'
import { DIGEST_MIN_ITEMS, digestDue, digestKey, digestOn, digestPick, digestThread, growthOn } from './xgrowth'

/**
 * The evening thread of the X growth plan (owner 25 Dec 2026, see xgrowth.ts): once a day between 9 and 11 PM IST, the day's best
 * English breaking alerts as one thread, no link. Called by the breaking watch every few minutes; the settings row
 * `xDigest:<IST day>` makes it once a day (it is written before anything is sent, so two runs never both post). X_DIGEST=off or
 * X_GROWTH_PLAN=off stops it. Six posts a day, about $0.09 on the X API.
 */
export async function runXDigest(now = new Date()): Promise<string> {
  try {
    if (!growthOn(process.env.X_GROWTH_PLAN) || !digestOn(process.env.X_DIGEST)) return 'off'
    if (originalPlanSkip('digest', process.env)) return 'off (original-posts plan)'
    if (!digestDue(now)) return 'not the hour'
    if ((await getSocialMode()) !== 'on') return 'social posting is not on'
    if (xModeOf(process.env.X_MODE) !== 'breaking') return 'X is not in breaking mode'
    const cfg = loadChannelConfig(process.env)
    if (!cfg.x) return 'X is not set up'
    const key = digestKey(now)
    if (await getSetting(key)) return 'already done today'
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(like(settings.key, `${ALERT_PREFIX}%`))
    const records = rows.map((r) => parseAlertRecord(r.value)).filter((r): r is AlertRecord => !!r)
    const items = digestPick(records, now)
    if (items.length < DIGEST_MIN_ITEMS) return `only ${items.length} good alerts so far today`
    await setSetting(key, JSON.stringify({ at: now.toISOString(), status: 'writing' }))
    const posts = digestThread(items, now)
    const deps = { fetch: (url: string, init?: RequestInit) => fetch(url, init) }
    const head = await sendX(cfg.x, { text: posts[0], hashtags: [], link: null, imageUrl: null, poll: null }, deps)
    if (!head.ok || !head.ref) {
      const error = scrub(head.error ?? 'unknown error', secretsOf(cfg)).slice(0, 240)
      await setSetting(key, JSON.stringify({ at: now.toISOString(), status: 'failed', error }))
      return `thread failed: ${error}`
    }
    const ids = [head.ref]
    for (const text of posts.slice(1)) {
      const r = await postReply(cfg.x, deps, text, ids[ids.length - 1])
      if (!r.ok || !r.ref) break
      ids.push(r.ref)
    }
    await setSetting(key, JSON.stringify({ at: now.toISOString(), status: 'sent', ids, stories: items.map((i) => i.tweetId) }))
    return `thread sent: ${ids.length} of ${posts.length} posts`
  } catch (e) {
    return `thread error: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`
  }
}
