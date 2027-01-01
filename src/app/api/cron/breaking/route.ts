import { after, NextRequest, NextResponse } from 'next/server'
import { discoverStories } from '@/lib/news/feeds'
import { runScheduledArticle } from '@/lib/news/scheduler'
import { authoriseCron } from '@/lib/news/cronGate'
import { getNewsScheduleEnabled } from '@/lib/settings'
import { runXAlerts } from '@/lib/social/xalertRun'
import { runXDigest } from '@/lib/social/xdigestRun'
import { runXStats } from '@/lib/social/xstatsRun'
import { runWaitingDesks } from '@/lib/news/finalDeskRun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * The breaking watch (owner decision 28 Nov 2026). Since 18 Dec 2026 Vercel cron calls it (vercel.json): every 2 minutes for the X alert
 * alone, every 10 minutes for the alert and the fast lane, with `Authorization: Bearer <CRON_SECRET>` (Vercel sends it by itself).
 * It was meant for an outside cron service every 5 minutes, which was never set up (GitHub's own timer
 * fires only a few times a day, and Vercel Hobby cron is daily): `GET /api/cron/breaking?async=1` with
 * `Authorization: Bearer <CRON_SECRET>`, the same secret the 30-minute news call uses.
 *
 * One read of the trusted feeds, then two things, both only for BREAKING stories (2+ trusted publishers, an urgent headline, fresh):
 *   1. the X alert: one checked line, tweeted at once (lib/social/xalertRun.ts);
 *   2. the fast lane of the news schedule: the article is written, fact-checked and audited, published, and its link goes under
 *      the alert as a reply (lib/news/breaking.ts, lib/social/share.ts).
 * The normal 30-minute flow (`/api/cron/news`) is untouched and keeps publishing the day's ordinary articles. Nothing here
 * runs when the schedule is paused in Admin > News Automation. `?async=1` answers 202 at once and does the work after the
 * response, because outside cron services hang up after 30 seconds and an article takes two minutes.
 */
/** The Vercel cron schedule that runs the alert check alone (vercel.json). Every other caller runs the alert and the fast lane. */
const ALERTS_ONLY_SCHEDULE = '*/2 * * * *'

/**
 * Alerts only: the 2-minute Vercel cron (owner 18 Dec 2026, "jaise hi flash ho news vo post ho jaaye"; the 30-minute news call left a
 * flash waiting up to half an hour), or `?only=alerts` from any other caller. The fast lane writes a full article and needs minutes,
 * so it stays on the 10-minute cron and the 30-minute news call.
 */
function alertsOnly(request: NextRequest): boolean {
  return request.headers.get('x-vercel-cron-schedule') === ALERTS_ONLY_SCHEDULE || request.nextUrl.searchParams.get('only') === 'alerts'
}

async function watch(onlyAlerts = false) {
  const startedAt = Date.now()
  /** Articles that wait for the final desks (lib/news/finalDeskRun.ts): one or two in each 2-minute run, after the alert. */
  const waiting = async () => {
    const line = await runWaitingDesks({ deadline: startedAt + 280_000 })
    if (line) console.log('Final desks, waiting list:', line)
  }
  if (!(await getNewsScheduleEnabled())) {
    if (onlyAlerts) await waiting()
    return { status: 'disabled' as const, message: 'The schedule is paused in Admin → News Automation.', alerts: 'not run' }
  }
  const { stories } = await discoverStories('')
  const alerts = await runXAlerts({ stories })
  if (alerts.ran) console.log('X alerts:', alerts.message)
  // The evening thread of the X growth plan (lib/social/xdigestRun.ts): once a day, 9-11 PM IST; a no-op at any other time.
  const digest = await runXDigest()
  if (digest.startsWith('thread')) console.log('X digest:', digest)
  // The account's progress towards X's Original Content Rewards (lib/social/xstatsRun.ts): one small read a day.
  const stats = await runXStats()
  if (stats.startsWith('stats')) console.log('X', stats)
  if (onlyAlerts) {
    await waiting()
    return { status: 'alerts-only' as const, message: 'Alert check only.', alerts: alerts.message }
  }
  const outcome = await runScheduledArticle({ breakingOnly: true, stories })
  console.log('Breaking watch:', outcome.status, outcome.message)
  for (const a of outcome.attempts) console.log(`Breaking attempt [${a.category}] ${a.title.slice(0, 90)} -> ${a.result.slice(0, 300)}`)
  return { ...outcome, alerts: alerts.message }
}

export async function GET(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'news-schedule.yml')
  if (!auth.ok) {
    console.warn('Breaking watch: request refused —', auth.reason)
    return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  }
  const onlyAlerts = alertsOnly(request)
  if (request.nextUrl.searchParams.get('async') === '1') {
    after(async () => {
      try {
        await watch(onlyAlerts)
      } catch (error) {
        console.error('Breaking watch error (async):', error)
      }
    })
    return NextResponse.json({ accepted: true, async: true }, { status: 202 })
  }
  try {
    const result = await watch(onlyAlerts)
    return NextResponse.json(result, { status: 'status' in result && result.status === 'failed' ? 500 : 200 })
  } catch (error) {
    console.error('Breaking watch error:', error)
    return NextResponse.json({ error: 'The breaking watch failed' }, { status: 500 })
  }
}

/** Some outside cron services send POST, or are set to it by mistake (same reason as /api/cron/news). */
export const POST = GET
