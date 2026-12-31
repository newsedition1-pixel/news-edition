import 'server-only'
import { getSetting, getSocialMode, setSetting } from '@/lib/settings'
import { loadChannelConfig, secretsOf } from './channels'
import { scrub } from './log'
import { getOwnAccount, getOwnPosts } from './xread'
import { addDay, addWeek, parseAccount, parsePosts, parseStats, statsDue, statsLine, statsOn, STATS_MAX_POSTS, STATS_WEEK_MS, weekOf, X_STATS_KEY, type StatsPost, type XStats } from './xstats'

/**
 * Reads the X account's progress (xstats.ts) when it is due; called by the breaking watch, a no-op the rest of the day. Only reads:
 * nothing is posted. Never throws. The try is saved before the first call, so two runs that overlap do not both pay for the reads.
 */
export async function runXStats(now = new Date()): Promise<string> {
  try {
    if (!statsOn(process.env.X_STATS)) return 'off'
    let s = parseStats(await getSetting(X_STATS_KEY))
    const due = statsDue(s, now)
    if (!due.account && !due.posts) return 'not due'
    if ((await getSocialMode()) !== 'on') return 'social posting is not on'
    const cfg = loadChannelConfig(process.env)
    if (!cfg.x) return 'X is not set up'
    const deps = { fetch: (url: string, init?: RequestInit) => fetch(url, init) }
    await setSetting(X_STATS_KEY, JSON.stringify({ ...s, triedAt: now.toISOString(), error: 'reading' } satisfies XStats))

    const fail = async (reason: string) => {
      const error = scrub(reason, secretsOf(cfg)).slice(0, 240)
      await setSetting(X_STATS_KEY, JSON.stringify({ ...s, triedAt: now.toISOString(), error } satisfies XStats))
      return `stats failed: ${error}`
    }
    const me = await getOwnAccount(cfg.x, deps)
    if (typeof me === 'string') return await fail(me)
    const day = parseAccount(me, now)
    const id = (me.data as { id?: string } | undefined)?.id
    if (!day || !id) return await fail('X gave no account numbers')
    s = addDay(s, day)
    if (due.posts) {
      const posts: StatsPost[] = []
      let token: string | undefined
      do {
        const page = await getOwnPosts(cfg.x, deps, id, new Date(now.getTime() - STATS_WEEK_MS), token)
        if (typeof page === 'string') return await fail(page)
        const parsed = parsePosts(page)
        posts.push(...parsed.posts)
        token = parsed.next
      } while (token && posts.length < STATS_MAX_POSTS)
      s = addWeek(s, weekOf(posts, now))
    }
    await setSetting(X_STATS_KEY, JSON.stringify({ days: s.days, weeks: s.weeks, triedAt: now.toISOString() } satisfies XStats))
    return `stats: ${statsLine(s)}`
  } catch (e) {
    return `stats error: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`
  }
}

export async function getXStats(): Promise<XStats> {
  return parseStats(await getSetting(X_STATS_KEY).catch(() => null))
}
