import 'server-only'
import { withLinkedIn } from './linkedinAuth'
import { db } from '@/lib/db'
import { settings } from '@/lib/db/schema'
import { and, eq, like, lt, or } from 'drizzle-orm'
import { getSetting, getSocialMode, setSetting, SOCIAL_LOG_KEY } from '@/lib/settings'
import { discoverStories, fetchText } from '@/lib/news/feeds'
import { extractArticle } from '@/lib/news/articleText'
import { dropCoveredStories, recentOwnArticles } from '@/lib/news/fresh'
import { findSameStory } from '@/lib/news/dedupe'
import { breakingCandidates } from '@/lib/news/breaking'
import { deskOf, isRealBreakingStory } from '@/lib/news/realBreaking'
import { alertHashtags } from './hashtags'
import { PUBLISHERS } from '@/lib/news/publishers'
import type { Story } from '@/lib/news/cluster'
import { loadChannelConfig, secretsOf, sendFacebookText, sendLinkedIn, sendTelegram, sendX, type ChannelConfig, type SendDeps } from './channels'
import { searchPosts } from './xread'
import { confirmPost, orgOfPublisher, parsePostState, POST_STATE_KEY, postCandidates, postQueries, postSources, readTooSoon, stillPending, type FeedClaim, type PostCandidate } from './xposts'
import { parseLog, scrub } from './log'
import { askJson } from './xwriter'
import { askSecondReader } from '@/lib/ai/secondReader'
import { oldEvent, secondReaderOn, type AlertCheck } from './secondReader'
import { sendFacebookPhoto } from '@/lib/newsroom/meta'
import { FB_QUESTION, fbQuestionsOn, fbReserve, withFbQuestion } from './fbBudget'
import { postersOn, storeBreakingPoster } from './breakingPosterStore'
import { viralLaneCandidates, withViralSignals } from './xtrend'
import { bigExtra, bigNewsAllows } from './xbig'
import { picksAlertCap, picksOn, picksTrend, picksViralLane } from './xpicks'
import { AI_RATINGS_PER_RUN, parseViralRating, ratingPoints, viralAiPrompt } from './xviralAi'
import { xDailyCap, xDay, xModeOf } from './xplan'
import { earlierCoverage, flashMaxAgeMin, flashVerdict, OLD_EVENT_WINDOW_HOURS, type EarlierStory } from './xflash'
import { originalAlertCap } from './xoriginal'
import { reachCap, reachKind, reachOn, withReach, type ReachKind } from './xreach'
import { careKinds } from './xcare'
import { VIRAL_TOP_SCORE, alertHourlyCap, budgetAllows, sensitiveReason, viralMinScore, viralScore, type ViralScore } from './xviral'
import { istDay, istHours } from './policy'
import { noteStoryItem } from './storyRun'
import {
  ELECTION_ALERTS_PER_RUN, ELECTION_POINTS, GROUP_POINTS, alertLanguageOf, electionBudgetAllows, electionCandidates, electionDailyCap, electionHourlyCap,
  isStatementStory, stateGroupOf, type AlertLang, type StateGroup,
} from './xelection'
import {
  ALERT_DRY_PREFIX, ALERT_KEEP_DAYS, ALERT_MAX_AGE_HOURS, ALERT_PREFIX, ALERT_SKIPPED_RETRY_MS, ALERTS_PER_RUN, alertDailyCap, alertKeyOf, alertsToday,
  alertMinSources, alertTweetText, inLane, isAlerted, matchAlertForArticle, matchMirrorForArticle, mirrorAlertText, parseAlertRecord, wantsHindi, writeAlertLine, type AlertInput, type AlertRecord,
} from './xalert'

/**
 * Breaking-news alerts on X (see xalert.ts for the rules). Called from the breaking watch (`GET /api/cron/breaking`, meant for an
 * outside cron every 5 minutes) and from the 30-minute news call. Never throws. Each story has one settings row, created with
 * "insert, do nothing on conflict", so two runs that overlap cannot both alert the same story.
 *
 * Off unless X is configured, the social mode (Admin > News Automation) is on or preview, and X_MODE is `breaking` (the default).
 * `X_ALERTS=off` switches it off on its own. Preview mode writes the line into the runtime log and sends nothing.
 */

export interface AlertRun {
  ran: boolean
  message: string
}

interface AlertRow {
  key: string
  rec: AlertRecord
}

async function loadRows(): Promise<AlertRow[]> {
  const rows = await db
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(or(like(settings.key, `${ALERT_PREFIX}%`), like(settings.key, `${ALERT_DRY_PREFIX}%`)))
  const out: AlertRow[] = []
  for (const r of rows) {
    const rec = parseAlertRecord(r.value)
    if (rec) out.push({ key: r.key, rec })
  }
  return out
}

/** True when this run is the one that owns the story: the row did not exist. */
async function reserve(key: string, rec: AlertRecord): Promise<boolean> {
  const rows = await db
    .insert(settings)
    .values({ key, value: JSON.stringify(rec), updatedAt: new Date() })
    .onConflictDoNothing()
    .returning({ key: settings.key })
  return rows.length > 0
}

async function save(key: string, rec: AlertRecord): Promise<void> {
  await setSetting(key, JSON.stringify(rec))
}

async function prune(now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - ALERT_KEEP_DAYS * 86_400_000)
  await db.delete(settings).where(and(or(like(settings.key, `${ALERT_PREFIX}%`), like(settings.key, `${ALERT_DRY_PREFIX}%`)), lt(settings.updatedAt, cutoff)))
}

/** Cached AI viral ratings (xviralAi.ts), one settings row per story, kept a day. */
const AI_PREFIX = 'xViralAi:'
const aiKeyOf = (title: string) => `${AI_PREFIX}${alertKeyOf(title, false).slice(ALERT_PREFIX.length)}`

async function loadAiRatings(): Promise<Map<string, number | null>> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(like(settings.key, `${AI_PREFIX}%`))
  const out = new Map<string, number | null>()
  for (const r of rows) {
    const n = Number(r.value)
    out.set(r.key, r.value === 'null' || !Number.isFinite(n) ? null : n)
  }
  return out
}

async function pruneAiRatings(now: Date): Promise<void> {
  await db.delete(settings).where(and(like(settings.key, `${AI_PREFIX}%`), lt(settings.updatedAt, new Date(now.getTime() - 86_400_000))))
}

/** The start of a report's page, or null: a page that does not open in 6 seconds never holds an alert back. */
async function pageStart(link: string | undefined): Promise<string | null> {
  if (!link) return null
  try {
    const page = await fetchText(link, 6000)
    return page ? extractArticle(page.text, page.finalUrl).text.slice(0, 2000) || null : null
  } catch {
    return null
  }
}

const alertsOff = () => (process.env.X_ALERTS ?? '').trim().toLowerCase() === 'off'

/** `election`: the five-state election lane (Hindi alerts, own budget, xelection.ts); `general`: every other alert. */
type AlertLane = 'election' | 'general'

/**
 * An election-lane story's score with `ELECTION_POINTS` added (an election update rarely scores on deaths or disasters), and its state
 * group's points, so Uttar Pradesh goes first (owner 22 Dec 2026: 80% UP).
 */
function withElectionPoints(score: ViralScore, group: StateGroup): ViralScore {
  const extra = ELECTION_POINTS + GROUP_POINTS[group]
  return { score: Math.min(100, score.score + extra), reasons: [...score.reasons, `state election, ${group} (Hindi lane) +${extra}`] }
}

export async function runXAlerts(opts: { stories?: Story[]; now?: Date } = {}): Promise<AlertRun> {
  try {
    if (alertsOff()) return { ran: false, message: 'X alerts are off (X_ALERTS=off).' }
    const mode = await getSocialMode()
    if (mode === 'off') return { ran: false, message: 'Social sharing is off.' }
    const cfg = await withLinkedIn(loadChannelConfig(process.env))
    if (!cfg.x) return { ran: false, message: 'X is not set up.' }
    if (xModeOf(process.env.X_MODE) !== 'breaking') return { ran: false, message: 'X alerts only run in X_MODE=breaking.' }
    const dry = mode === 'dry'
    const now = opts.now ?? new Date()
    const xKeys = cfg.x

    const [allRows, shareLog] = await Promise.all([loadRows(), getSetting(SOCIAL_LOG_KEY).then(parseLog)])
    // A story that had no safe line a while ago may have one now (more reports, agreeing numbers): let it be tried again.
    const stale = allRows.filter((r) => r.rec.status === 'skipped' && now.getTime() - new Date(r.rec.at).getTime() > ALERT_SKIPPED_RETRY_MS)
    await Promise.all(stale.map((r) => db.delete(settings).where(eq(settings.key, r.key))))
    const records = allRows.filter((r) => !stale.includes(r)).map((r) => r.rec)
    // The day's budget: the alert cap, and X_DAILY_CAP over article tweets and alerts together. The five-state election lane (Hindi
    // alerts, xelection.ts) has its own budget on top, so it never waits for, or uses up, the ordinary one (owner 22 Dec 2026).
    // The original-posts plan (xoriginal.ts, 31 Dec 2026) lowers the English limit so hand-written posts get more of the reach.
    // Stories of a kind that did well on X (xreach.ts, 31 Dec 2026) may use the places between that limit and X_ALERT_DAILY_CAP.
    // Fewer and better alerts (xpicks.ts, 31 Dec 2026): 8 ordinary ones a day, no trend points, one alert per event inside a run too.
    const picks = picksOn(process.env)
    const alertCap = picksAlertCap(originalAlertCap(alertDailyCap(process.env.X_ALERT_DAILY_CAP), process.env), process.env)
    const reachMix = reachOn(process.env.X_REACH_MIX)
    const fullCap = reachMix ? Math.max(alertCap, alertDailyCap(process.env.X_ALERT_DAILY_CAP)) : alertCap
    const kindOfStory = (titles: string[], lang: AlertLang): ReachKind | null => (reachMix && lang !== 'hi' ? reachKind(titles) : null)
    const sentToday = alertsToday(records, now, dry, 'general')
    const room = Math.min(fullCap - sentToday, xDailyCap(process.env.X_DAILY_CAP) - xDay(shareLog, now, dry).posts - sentToday, ALERTS_PER_RUN)
    const electionToday = alertsToday(records, now, dry, 'election')
    const electionCap = electionDailyCap(process.env.X_ELECTION_DAILY_CAP)
    const electionRoom = Math.min(electionCap - electionToday, ELECTION_ALERTS_PER_RUN)
    if (room <= 0 && electionRoom <= 0) return { ran: true, message: `Alert budget used up today (${sentToday} sent, ${electionToday} election).` }
    let sent = 0
    let sentElection = 0
    // Very big news may still go once the ordinary limit is used up (xbig.ts, 2 Jan 2027), inside the same hard ceiling.
    const bigPlaces = bigExtra(process.env.X_BIG_EXTRA)
    const bigBefore = records.filter((r) => r.big && r.dry === dry && r.status === 'sent' && istDay(new Date(r.at)) === istDay(now)).length
    let sentBig = 0
    const sentByGroup: Record<StateGroup, number> = { up: 0, 'uk-pb': 0, 'mn-goa': 0 }
    const groupToday = (g: StateGroup) => records.filter((r) => r.dry === dry && r.status === 'sent' && r.lane === 'election' && (r.group ?? 'up') === g && istDay(new Date(r.at)) === istDay(now)).length + sentByGroup[g]
    /** Is there room in this run for one more alert of this lane? */
    const laneHasRoom = (lane: AlertLane) => (lane === 'election' ? sentElection < electionRoom : sent < room)
    // Only fresh flashes that can spread (owner 18 Dec 2026, xflash.ts and xviral.ts): the score decides the order and the bar, the
    // hourly cap and the evening reserve decide whether one more alert may go out now.
    const dailyCap = (kind: ReachKind | null) => Math.min(reachCap(alertCap, fullCap, kind), xDailyCap(process.env.X_DAILY_CAP) - xDay(shareLog, now, dry).posts)
    const hourlyCap = alertHourlyCap(process.env.X_ALERT_HOURLY_CAP)
    const minScore = viralMinScore(process.env.X_VIRAL_MIN_SCORE)
    const maxAgeMin = flashMaxAgeMin(process.env.X_FLASH_MAX_AGE_MIN)
    const minSources = alertMinSources(process.env.X_ALERT_MIN_SOURCES)
    const recentIn = (lane: AlertLane) => records.filter((r) => r.dry === dry && r.status === 'sent' && inLane(r, lane) && now.getTime() - new Date(r.at).getTime() < 3_600_000).length
    const sentRecently = recentIn('general')
    const electionRecently = recentIn('election')
    const electionHourly = electionHourlyCap(process.env.X_ELECTION_HOURLY_CAP)
    const earlier: EarlierStory[] = records
      .filter((r) => r.dry === dry && (r.status === 'sent' || r.status === 'writing') && now.getTime() - new Date(r.at).getTime() <= OLD_EVENT_WINDOW_HOURS * 3_600_000)
      .map((r) => ({ titles: [...r.titles, ...(r.text ? [r.text] : [])], at: r.at }))
    let ownLoaded = false
    const withOwn = async (): Promise<EarlierStory[]> => {
      if (!ownLoaded) {
        ownLoaded = true
        const own = await recentOwnArticles().catch(() => [])
        earlier.push(...own.map((a) => ({ titles: [a.title], at: now.toISOString() })))
      }
      return earlier
    }
    const sentThisRun: EarlierStory[] = []
    const held: string[] = []
    const notFlash: string[] = []
    /** May this story go out now? Writes why not into the notes. */
    const mayAlert = (label: string, score: ViralScore, lane: AlertLane = 'general', group: StateGroup = 'up', kind: ReachKind | null = null): false | 'ordinary' | 'big' => {
      if (score.score < minScore) {
        held.push(`${label.slice(0, 50)} (score ${score.score} < ${minScore})`)
        return false
      }
      const budget =
        lane === 'election'
          ? electionBudgetAllows({
              sentToday: electionToday + sentElection,
              sentLastHour: electionRecently + sentElection,
              dailyCap: electionCap,
              hourlyCap: electionHourly,
              group,
              groupSentToday: groupToday(group),
              score: score.score,
              topScore: VIRAL_TOP_SCORE,
            })
          : budgetAllows({ sentToday: sentToday + sent, sentLastHour: sentRecently + sent, dailyCap: dailyCap(kind), hourlyCap, istHour: istHours(now), score: score.score })
      if (!budget.ok) {
        if (
          lane === 'general' &&
          bigNewsAllows({
            score: score.score,
            sentToday: sentToday + sent,
            bigToday: bigBefore + sentBig,
            sentLastHour: sentRecently + sent,
            ordinaryCap: dailyCap(null),
            hardCap: Math.min(fullCap, xDailyCap(process.env.X_DAILY_CAP) - xDay(shareLog, now, dry).posts),
            hourlyCap,
            extra: bigPlaces,
            istHour: istHours(now),
          })
        )
          return 'big'
        held.push(`${label.slice(0, 50)} (score ${score.score}; ${budget.reason})`)
        return false
      }
      return 'ordinary'
    }

    prune(now).catch(() => undefined)
    const names = PUBLISHERS.map((p) => p.name)
    const secrets = secretsOf(cfg)
    const deps = { fetch: (url: string, init?: RequestInit) => fetch(url, init) }
    const notes: string[] = []

    /** Writes the line for a story this run has reserved, and tweets it (preview: logs it). True when an alert went out. */
    const announce = async (key: string, base: AlertRecord, input: AlertInput, label: string, score: ViralScore): Promise<boolean> => {
      // Facebook gets the flash in Hindi (owner 24 Dec 2026), so an English alert asks the writer for its checked Hindi line too.
      const fbHindi = !!cfg.facebook && alertMirrorsOn(process.env.ALERT_MIRRORS) && input.lang !== 'hi'
      const writerInput: AlertInput = fbHindi ? { ...input, withHindi: true } : input
      const why = `score ${score.score}: ${score.reasons.join(', ')}${input.care?.length ? `; care: ${input.care.join(', ')}` : ''}${input.lang === 'hi' ? '; Hindi only' : ''}`
      // The first report's page is read while the line is written, so the reader can see on which day the event happened.
      const reading = secondReaderOn(process.env.SOCIAL_SECOND_READER) ? pageStart(input.reports[0]?.link) : Promise.resolve(null)
      // A Hindi alert carries the English line and its Hindi translation in one answer: more room for the Devanagari, still one call.
      const { line, hindi: written, tags, issues } = await writeAlertLine((messages) => askJson(messages, wantsHindi(writerInput) ? 700 : 300), writerInput, names)
      if (!line) {
        const reason = issues.join(' ').slice(0, 300)
        await save(key, { ...base, status: 'skipped', reason })
        notes.push(`${label.slice(0, 60)}: no alert (${reason})`)
        return false
      }
      // The social desk (owner 1 Jan 2027, secondReader.ts): somebody who did not write the line says whether it means what the reports
      // mean. No clear yes, no alert; the story is looked at again after 15 minutes like any story without a safe line.
      let hindi = written
      if (secondReaderOn(process.env.SOCIAL_SECOND_READER)) {
        const check: AlertCheck = { kind: 'alert', line, hindi, reports: input.reports.map((r) => ({ title: r.title, summary: r.summary })), now, page: await reading }
        const verdict = await askSecondReader(check)
        const old = oldEvent(verdict?.event ?? null, check)
        const stop = !verdict ? 'the second reader gave no answer' : !verdict.pass ? verdict.why || 'the second reader said no' : old ? old : input.lang === 'hi' && !verdict.hindiOk ? `Hindi: ${verdict.why}` : null
        if (stop) {
          await save(key, { ...base, status: 'skipped', reason: `second reader: ${stop}`.slice(0, 300) })
          notes.push(`${label.slice(0, 60)}: stopped by the second reader (${stop}): ${line}`)
          return false
        }
        // Only the Hindi copy for Facebook is off: the English line goes out alone, as when the Hindi fails its code checks.
        if (hindi && !verdict!.hindiOk) {
          notes.push(`second reader refused the Hindi copy (${verdict!.why}): ${hindi}`)
          hindi = null
        }
      }
      // Keywords as hashtags (owner 28 Nov 2026): the writer's checked keywords, the desk tag when there are fewer than two, #NewsEdition.
      const desk = deskOf({ titles: input.reports.map((r) => r.title), summary: input.reports[0]?.summary })
      const hashtags = alertHashtags(tags, desk)
      const xLine = input.lang === 'hi' && hindi ? hindi : line
      const text = input.lang === 'hi' && hindi ? alertTweetText(hindi, hashtags, input.care, 'hi') : alertTweetText(line, hashtags, input.care)
      // The Facebook copy: Hindi when the writer's Hindi line passed its checks, else the X line (never left out).
      const fbLine = input.lang === 'hi' ? xLine : hindi ?? line
      const fbLang: AlertLang = input.lang === 'hi' || hindi ? 'hi' : 'en'
      const fbText = input.lang === 'hi' ? text : hindi ? alertTweetText(hindi, hashtags, input.care, 'hi') : text
      if (!hindi && fbHindi) notes.push(`Hindi Facebook line failed its checks, English used (${issues.join(' ').slice(0, 120)})`)
      if (dry) {
        await save(key, { ...base, status: 'sent', text, reason: 'preview only' })
        sentThisRun.push({ titles: [...base.titles, text], at: base.at })
        notes.push(`(preview, ${why}) ${text}${fbText !== text ? ` || Facebook: ${fbText}` : ''}`)
        return true
      }
      // Posters (owner 24 Dec 2026): the X poster in the alert's language, the Facebook poster in Hindi. No poster: text, as before.
      const posterDesk = base.lane === 'election' ? 'election' : desk
      const helpline = !!input.care?.includes('suicide')
      const at = new Date(base.at)
      let xPoster: string | null = null
      let fbPoster: string | null = null
      if (postersOn()) {
        const [xp, fp] = await Promise.all([
          storeBreakingPoster(`${key}-x`, { line: xLine, lang: input.lang ?? 'en', desk: posterDesk, at, helpline }),
          cfg.facebook && fbLang !== (input.lang ?? 'en') ? storeBreakingPoster(`${key}-fb`, { line: fbLine, lang: fbLang, desk: posterDesk, at, helpline }) : Promise.resolve(null),
        ])
        if ('url' in xp) xPoster = xp.url
        else notes.push(`X poster failed: ${xp.error}`)
        if (fp && 'url' in fp) fbPoster = fp.url
        else if (fp) notes.push(`Facebook poster failed: ${fp.error}`)
        else fbPoster = xPoster
      }
      // Every breaking flash goes to every handle (owner 23 Dec 2026): Telegram, the Facebook Page and LinkedIn get the same line,
      // whatever X answers. ALERT_MIRRORS=off keeps them on X only. Instagram takes no text-only post, so it gets the article instead.
      const [result, mirrors] = await Promise.all([
        sendX(xKeys, { text, hashtags: [], link: null, imageUrl: xPoster, poll: null }, deps),
        mirrorAlert(cfg, mirrorAlertText(text, input.lang), deps, secrets, { text: fbText, imageUrl: fbPoster }),
      ])
      if (result.note) notes.push(`X: ${scrub(result.note, secrets)}`)
      if (mirrors.notes.length) notes.push(`mirrors: ${mirrors.notes.join('; ')}`)
      const mirrorRefs = Object.keys(mirrors.refs).length ? { mirrors: mirrors.refs } : {}
      const posterRefs = xPoster || fbPoster ? { posters: { ...(xPoster ? { x: xPoster } : {}), ...(fbPoster ? { facebook: fbPoster } : {}) } } : {}
      // A Hindi flash that is on the Page may become one of its stories (lib/social/stories.ts); never one that carries a helpline.
      if (mirrors.refs.facebook && fbLang === 'hi' && !helpline) {
        await noteStoryItem({ id: key, kind: 'breaking', title: fbLine, at: base.at, desk: posterDesk, reach: score.score, posts: { facebook: mirrors.refs.facebook } })
      }
      const extra = { ...mirrorRefs, ...posterRefs, ...(fbLang === 'hi' && input.lang !== 'hi' ? { facebookText: fbText } : {}) }
      if (result.ok && result.ref) {
        await save(key, { ...base, status: 'sent', text, tweetId: result.ref, ...extra })
        sentThisRun.push({ titles: [...base.titles, text], at: base.at })
        if (picks) earlier.push({ titles: [text], at: base.at })
        notes.push(`sent (${why})${xPoster ? ' [poster]' : ''}: ${text}${fbText !== text ? ` || Facebook (Hindi${fbPoster ? ', poster' : ''}): ${fbText}` : ''}`)
        return true
      }
      const error = scrub(result.error ?? 'unknown error', secrets).slice(0, 240)
      await save(key, { ...base, status: 'failed', text, error, ...extra })
      notes.push(`FAILED: ${error}`)
      return false
    }

    // AI viral rating (xviralAi.ts), cached a day per story; at most AI_RATINGS_PER_RUN new ratings per run.
    const aiRatings = await loadAiRatings().catch(() => new Map<string, number | null>())
    let aiAsked = 0
    pruneAiRatings(now).catch(() => undefined)
    const aiRating = async (titles: string[], summary?: string): Promise<number | null> => {
      if ((process.env.X_VIRAL_AI ?? '').trim().toLowerCase() === 'off') return null
      const k = aiKeyOf(titles[0] ?? '')
      if (aiRatings.has(k)) return aiRatings.get(k) ?? null
      if (aiAsked >= AI_RATINGS_PER_RUN) return null
      aiAsked++
      const rating = parseViralRating(await askJson(viralAiPrompt({ titles, summary }), 40, 15_000))
      aiRatings.set(k, rating)
      await setSetting(k, String(rating)).catch(() => undefined)
      return rating
    }

    // 1. A story 2+ trusted publishers carry (their feeds).
    const stories = opts.stories ?? (await discoverStories('')).stories
    // Owner 18 Dec 2026 ("Dusre sources se wait mat kiya kro post kr diya kro"): the first trusted source is enough (X_ALERT_MIN_SOURCES).
    const minPublishers = minSources
    // Only real breaking news: the strict urgent words, and no entertainment or sports story without something grave (lib/news/realBreaking.ts).
    const strict = breakingCandidates(stories, now.getTime(), minPublishers, ALERT_MAX_AGE_HOURS).filter(isRealBreakingStory)
    // The five-state election lane (xelection.ts): a fresh election update counts as breaking too, and goes out in Hindi only.
    const strictIds = new Set(strict.map((s) => s.id))
    const election = electionCandidates(stories, now.getTime(), minPublishers, ALERT_MAX_AGE_HOURS).filter((s) => !strictIds.has(s.id))
    // The viral lane (xtrend.ts, owner 24 Dec 2026: any desk): trending in India, or 3+ publishers within 30 minutes.
    const taken = new Set([...strictIds, ...election.map((s) => s.id)])
    const viralLane = (process.env.X_VIRAL_LANE ?? '').trim().toLowerCase() === 'off' ? [] : picksViralLane(viralLaneCandidates(stories, now.getTime(), minPublishers, ALERT_MAX_AGE_HOURS, taken), picks)
    const candidates = [...strict, ...election, ...viralLane]
    // A story we already wrote about is covered by its own article tweet.
    const open = candidates.length ? (await dropCoveredStories(candidates)).filter((s) => !isAlerted(records, s.items.map((i) => i.title), dry)) : []
    const ready: { story: Story; score: ViralScore; lang: AlertLang; group: StateGroup; statement: boolean; kind: ReachKind | null }[] = []
    for (const story of open) {
      const titles = [story.lead.title, ...story.items.map((i) => i.title).filter((t) => t !== story.lead.title)]
      const verdict = flashVerdict({ titles, times: story.items.map((i) => i.publishedAt), sources: story.items.map((i) => orgOfPublisher(i.publisherKey)) }, await withOwn(), now.getTime(), maxAgeMin)
      if (!verdict.flash) {
        notFlash.push(`${story.lead.title.slice(0, 50)} (${verdict.reason})`)
        continue
      }
      const sensitive = sensitiveReason([...titles, story.lead.summary].join(' . '))
      if (sensitive) {
        held.push(`${story.lead.title.slice(0, 50)} (${sensitive}: not alerted automatically)`)
        continue
      }
      const text = [...titles, story.lead.summary].join(' . ')
      const lang = alertLanguageOf(text)
      const group = stateGroupOf(text)
      const base = viralScore({ titles, summary: story.lead.summary, publisherCount: story.publisherCount, times: story.items.map((i) => i.publishedAt), now: now.getTime(), electionLane: lang === 'hi' })
      const rating = await aiRating(titles, story.lead.summary)
      const kind = kindOfStory(titles, lang)
      const raw = withReach(withViralSignals(base, picksTrend(story, picks), { points: ratingPoints(rating), rating }), kind)
      ready.push({ story, score: lang === 'hi' ? withElectionPoints(raw, group) : raw, lang, group, statement: lang === 'hi' && isStatementStory(titles), kind })
    }
    ready.sort((a, b) => b.score.score - a.score.score)
    for (const { story, score, lang, group, statement, kind } of ready) {
      const lane: AlertLane = lang === 'hi' ? 'election' : 'general'
      if (!laneHasRoom(lane)) continue
      // An alert sent a moment ago in this run may be about the same event under another headline.
      const twin = picks ? earlierCoverage(story.items.map((i) => i.title), sentThisRun, now.getTime()) : null
      if (twin) {
        notFlash.push(`${story.lead.title.slice(0, 50)} (just posted in this run: ${twin.titles[0]?.slice(0, 60) ?? ''})`)
        continue
      }
      const pass = mayAlert(story.lead.title, score, lane, group, kind)
      if (!pass) continue
      const key = alertKeyOf(story.lead.title, dry)
      const base: AlertRecord = { at: now.toISOString(), dry, status: 'writing', titles: story.items.map((i) => i.title), source: 'feeds', score: score.score, lang, ...(pass === 'big' ? { big: true } : {}), ...(lane === 'election' ? { lane, group } : {}) }
      if (!(await reserve(key, base))) continue
      records.push(base)
      earlier.push({ titles: base.titles, at: base.at })
      const reports = story.items.map((i) => ({ title: i.title, summary: i.summary, link: i.link }))
      const care = careKinds(reports.map((r) => `${r.title} . ${r.summary}`).join(' . '))
      if (await announce(key, base, { reports, care, lang, ...(statement ? { statement } : {}) }, story.lead.title, score)) {
        if (lane === 'election') {
          sentElection++
          sentByGroup[group]++
        } else {
          sent++
          if (pass === 'big') sentBig++
        }
      }
    }

    // 2. A breaking post of an official news organisation on X (xposts.ts). It is a claim until a SECOND organisation says the same:
    // another account's post or a trusted publisher's story. Unconfirmed posts wait up to POST_MAX_AGE_MIN minutes.
    if ((process.env.X_ALERT_POSTS ?? '').trim().toLowerCase() !== 'off') {
      const handles = postSources(process.env.X_BREAKING_SOURCES)
      const state = parsePostState(await getSetting(POST_STATE_KEY))
      let sinceId = state.sinceId
      let readAt = state.readAt
      let fresh: PostCandidate[] = []
      if (!readTooSoon(state, now)) {
        const read = await searchPosts(xKeys, deps, postQueries(handles), state.sinceId)
        readAt = now.toISOString()
        if (typeof read === 'string') notes.push(`X post read failed: ${scrub(read, secrets)}`)
        else {
          if (read.errors.length) notes.push(`X post read partly failed: ${scrub(read.errors[0], secrets)}`)
          sinceId = read.newestId ?? sinceId
          fresh = postCandidates(read.tweets, now, handles)
        }
      }
      const known = new Set(fresh.map((p) => p.id))
      const waiting = [...fresh, ...stillPending(state.pending, now).filter((p) => !known.has(p.id))]
      const stillWaiting: PostCandidate[] = []
      if (waiting.length) {
        const feed: FeedClaim[] = stories
          .flatMap((s) => s.items)
          .filter((i) => i.publishedAt && now.getTime() - new Date(i.publishedAt).getTime() <= ALERT_MAX_AGE_HOURS * 3_600_000)
          .map((i) => ({ publisherKey: i.publisherKey, title: i.title, summary: i.summary, ...(i.publishedAt ? { at: i.publishedAt } : {}) }))
        let own: Awaited<ReturnType<typeof recentOwnArticles>> | null = null
        for (const post of waiting) {
          if (!laneHasRoom('general') && !laneHasRoom('election')) {
            stillWaiting.push(post)
            continue
          }
          if (isAlerted(records, [post.text], dry)) continue
          own ??= await recentOwnArticles()
          if (findSameStory({ titles: [post.text] }, own)) continue
          const evidence = confirmPost(post, waiting, feed, minSources)
          if (!evidence) {
            stillWaiting.push(post)
            continue
          }
          const titles = evidence.map((e) => e.title)
          const times = evidence.map((e) => e.at)
          const verdict = flashVerdict({ titles, times, sources: evidence.map((e) => e.org) }, await withOwn(), now.getTime(), maxAgeMin)
          if (!verdict.flash) {
            notFlash.push(`${post.text.slice(0, 50)} (${verdict.reason})`)
            continue
          }
          const sensitive = sensitiveReason([...titles, ...evidence.map((e) => e.summary)].join(' . '))
          if (sensitive) {
            held.push(`${post.text.slice(0, 50)} (${sensitive}: not alerted automatically)`)
            continue
          }
          const postText = [post.text, ...titles, ...evidence.map((e) => e.summary)].join(' . ')
          const lang = alertLanguageOf(postText)
          const group = stateGroupOf(postText)
          const statement = lang === 'hi' && isStatementStory([post.text, ...titles])
          const lane: AlertLane = lang === 'hi' ? 'election' : 'general'
          if (!laneHasRoom(lane)) {
            stillWaiting.push(post)
            continue
          }
          const postRating = await aiRating([post.text, ...titles], evidence[0]?.summary)
          const kind = kindOfStory([post.text, ...titles], lang)
          const rawScore = withReach(withViralSignals(
            viralScore({ titles, publisherCount: evidence.length, times, now: now.getTime(), officialMark: !!post.marked, electionLane: lang === 'hi' }),
            { points: 0, reason: null },
            { points: ratingPoints(postRating), rating: postRating },
          ), kind)
          const score = lang === 'hi' ? withElectionPoints(rawScore, group) : rawScore
          const pass = mayAlert(post.text, score, lane, group, kind)
          if (!pass) {
            // A weak story may get stronger as more organisations confirm it: it keeps waiting while it is fresh.
            if (score.score < minScore) stillWaiting.push(post)
            continue
          }
          const key = alertKeyOf(post.text, dry)
          const base: AlertRecord = { at: now.toISOString(), dry, status: 'writing', titles, source: 'post', postId: `${post.username}/${post.id}`, score: score.score, lang, ...(pass === 'big' ? { big: true } : {}), ...(lane === 'election' ? { lane, group } : {}) }
          if (!(await reserve(key, base))) continue
          records.push(base)
          earlier.push({ titles: base.titles, at: base.at })
          const reports = evidence.map((e) => ({ title: e.title, summary: e.summary }))
          const care = careKinds(reports.map((r) => `${r.title} . ${r.summary}`).join(' . '))
          if (await announce(key, base, { reports, care, lang, ...(statement ? { statement } : {}) }, post.text, score)) {
            if (lane === 'election') {
              sentElection++
              sentByGroup[group]++
            } else {
              sent++
              if (pass === 'big') sentBig++
            }
          }
        }
      }
      await setSetting(POST_STATE_KEY, JSON.stringify({ ...(sinceId ? { sinceId } : {}), ...(readAt ? { readAt } : {}), pending: stillPending(stillWaiting, now) }))
      if (stillWaiting.length) notes.push(`${stillWaiting.length} post(s) wait for a second source or a stronger story`)
    }
    if (notFlash.length) notes.push(`not a fresh flash, skipped: ${notFlash.slice(0, 3).join('; ')}${notFlash.length > 3 ? ` and ${notFlash.length - 3} more` : ''}`)
    if (held.length) notes.push(`held: ${held.slice(0, 3).join('; ')}${held.length > 3 ? ` and ${held.length - 3} more` : ''}`)
    return { ran: true, message: notes.length ? notes.join(' | ') : 'Nothing to announce.' }
  } catch (err) {
    console.error('X alerts error:', err instanceof Error ? err.message : err)
    return { ran: true, message: 'X alerts failed (see the error log).' }
  }
}

/** The sent, not yet linked alert about the same story as this article, or null. Never throws. */
export async function findAlertFor(article: { title: string; excerpt: string | null; tags: string[] }, now = new Date()): Promise<{ key: string; tweetId: string; lang: AlertLang } | null> {
  try {
    const hit = matchAlertForArticle(await loadRows(), article, now)
    return hit?.rec.tweetId ? { key: hit.key, tweetId: hit.rec.tweetId, lang: hit.rec.lang ?? 'en' } : null
  } catch {
    return null
  }
}

/** Whether breaking alerts also go to Telegram, Facebook and LinkedIn (default on; ALERT_MIRRORS=off stops it). */
export function alertMirrorsOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

/** Sends one breaking alert to Telegram, the Facebook Page and LinkedIn (those set up). Never throws. */
async function mirrorAlert(cfg: ChannelConfig, text: string, deps: SendDeps, secrets: string[], fb?: { text: string; imageUrl: string | null }): Promise<{ refs: NonNullable<AlertRecord['mirrors']>; notes: string[] }> {
  const refs: NonNullable<AlertRecord['mirrors']> = {}
  const notes: string[] = []
  if (!alertMirrorsOn(process.env.ALERT_MIRRORS)) return { refs, notes }
  const jobs: Promise<void>[] = []
  const run = (name: keyof NonNullable<AlertRecord['mirrors']>, p: Promise<{ ok: boolean; ref?: string; error?: string }>) =>
    jobs.push(
      p.then((r) => {
        if (r.ok && r.ref) refs[name] = r.ref
        else notes.push(`${name} FAILED (${scrub(r.error ?? 'unknown', secrets).slice(0, 120)})`)
      }).catch((e) => void notes.push(`${name} FAILED (${scrub(e instanceof Error ? e.message : String(e), secrets).slice(0, 120)})`)),
    )
  if (cfg.telegram) run('telegram', sendTelegram(cfg.telegram, { text, hashtags: [], link: null, imageUrl: null }, deps, { html: false }))
  // Facebook within its budget (fbBudget.ts, 25 Dec 2026): at most 5 breaking posts a day by default and none at night.
  const fbSlot = cfg.facebook ? await fbReserve('breaking') : null
  if (fbSlot && !fbSlot.ok) notes.push(`facebook skipped (${fbSlot.reason})`)
  if (cfg.facebook && fbSlot?.ok) {
    // Facebook: the Hindi copy (owner 24 Dec 2026) on its poster as a photo post; the text post when there is no poster or it fails.
    // An open question under it asks readers for their view (FB_QUESTIONS=off removes it).
    const fbBase = fb?.text ?? text
    const fbText = fbQuestionsOn(process.env.FB_QUESTIONS) ? withFbQuestion(fbBase, FB_QUESTION.breaking) : fbBase
    const fbSend = fb?.imageUrl
      ? sendFacebookPhoto(cfg, { url: fb.imageUrl, message: fbText }, deps).then((r) => (r.ok ? r : sendFacebookText(cfg, fbText, deps)))
      : sendFacebookText(cfg, fbText, deps)
    run('facebook', fbSend)
  }
  if (cfg.linkedin) run('linkedin', sendLinkedIn(cfg, { text }, deps))
  await Promise.all(jobs)
  return { refs, notes }
}

/** The mirrored alert (Telegram / Facebook / LinkedIn copy) of the article's story, if one went out and has no link under it yet. */
export async function findMirrorFor(article: { title: string; excerpt: string | null; tags: string[] }, now = new Date()): Promise<{ key: string; mirrors: NonNullable<AlertRecord['mirrors']> } | null> {
  try {
    const hit = matchMirrorForArticle(await loadRows(), article, now)
    return hit?.rec.mirrors ? { key: hit.key, mirrors: hit.rec.mirrors } : null
  } catch {
    return null
  }
}

/** Remembers that the article's link went under the mirrored alerts. */
export async function markMirrorsLinked(key: string): Promise<void> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1)
  const rec = parseAlertRecord(row?.value ?? null)
  if (!rec) return
  await save(key, { ...rec, mirrorsLinkedAt: new Date().toISOString() })
}

/** Remembers that the article's link went under the alert, so a second article of the same story does not reply again. */
export async function markAlertLinked(key: string, linkTweetId: string): Promise<void> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1)
  const rec = parseAlertRecord(row?.value ?? null)
  if (!rec) return
  await save(key, { ...rec, linkedAt: new Date().toISOString(), linkTweetId })
}
