import 'server-only'
import { withLinkedIn } from '@/lib/social/linkedinAuth'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { getSetting, getSocialMode, setSetting, SOCIAL_LOG_KEY, type SocialMode } from '@/lib/settings'
import { composeAll, plain, webhookPayload, type ArticleForSocial } from './compose'
import { commentFacebook, commentLinkedIn, configuredChannels, loadChannelConfig, secretsOf, sendFacebook, sendInstagram, sendLinkedIn, sendTelegram, sendWebhook, sendX, type ChannelName, type SendResult, type XLinkMode } from './channels'
import { postReply } from './xread'
import { alertLinkText } from './xalert'
import { findAlertFor, findMirrorFor, markAlertLinked, markMirrorsLinked } from './xalertRun'
import { alertLanguageOf, type AlertLang } from './xelection'
import { FEED_DAILY_CAP, feedDecision } from './policy'
import { fbBudgetOn, fbReserve } from './fbBudget'
import { igArticleCap, igArticleGapH, igArticleSkip, igCaption } from './igPlan'
import { addEntry, alreadyShared, chosenToday, lastChosenAt, parseLog, scrub, type ChannelResult, type ShareEntry, type XNote } from './log'
import { X_LINK_DAILY_CAP, X_POLL_DAILY_CAP, planBreaking, planEveryArticle, xArticlesOn, planX, xBreakingMinPublishers, xBreakingVerdict, xDailyCap, xDay, xLinkCap, xModeOf, type XMode } from './xplan'
import { isRealBreaking } from '@/lib/news/realBreaking'
import { composeXPost, isPollSafe } from './xcopy'
import { writeXDraft } from './xwriter'
import { ARTICLE_X_DAILY_CAP_DEFAULT, articleXGate, growthCap, growthOn } from './xgrowth'
import { originalPlanSkip } from './xoriginal'
import { withUtm } from './utm'

export const ALL_CHANNELS: ChannelName[] = ['telegram', 'x', 'facebook', 'instagram', 'linkedin', 'webhook']

export async function loadShareLog(): Promise<ShareEntry[]> {
  return parseLog(await getSetting(SOCIAL_LOG_KEY))
}

export async function loadArticle(id: number): Promise<{ article: ArticleForSocial; published: boolean; breaking: boolean } | null> {
  const [row] = await db
    .select({
      title: articles.title,
      isBreaking: articles.isBreaking,
      slug: articles.slug,
      excerpt: articles.excerpt,
      tags: articles.tags,
      content: articles.content,
      coverImage: articles.coverImage,
      status: articles.status,
      categorySlug: categories.slug,
      categoryName: categories.name,
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(eq(articles.id, id))
    .limit(1)
  if (!row) return null
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in').replace(/\/$/, '')
  return {
    published: row.status === 'published',
    breaking: row.isBreaking,
    article: {
      title: row.title,
      excerpt: row.excerpt,
      url: `${siteUrl}/article/${row.slug}`,
      tags: row.tags ?? [],
      categorySlug: row.categorySlug,
      categoryName: row.categoryName,
      imageUrl: row.coverImage,
      content: row.content,
    },
  }
}

const skipped = (why: string): ChannelResult => ({ ok: false, skipped: why })

/** The tweet as the admin reads it in a preview: its text, plus the poll options or the picture. */
function describeX(post: { text: string; poll?: { options: string[] } | null; imageUrl: string | null }): string {
  if (post.poll) return `${post.text}\n[poll: ${post.poll.options.join(' / ')}]`
  return post.imageUrl ? `${post.text}\n[with picture]` : post.text
}

/**
 * Shares one published article on every configured platform, according to the mode set in Admin >
 * News Automation (off by default). Telegram gets every article; X gets only breaking news (X_MODE, see
 * lib/social/xplan.ts); Instagram and Facebook get up to FEED_DAILY_CAP posts a day (lib/social/policy.ts). `strength` is how many trusted
 * publishers carried the story (+1 if trending); `publishers` is the plain publisher count (X's breaking rule
 * reads it). Leave both out for an article an editor published by hand. `breaking` is true for a story the scheduler
 * took through the breaking fast lane (lib/news/breaking.ts): X counts it as breaking news whatever the article's
 * own flag and headline say, because the lane already checked that 2+ trusted publishers carried it with an urgent headline.
 * Never throws: a failure here must not undo a published article.
 */
export async function shareArticle(id: number, opts: { strength?: number; publishers?: number; breaking?: boolean; flash?: boolean } = {}): Promise<ShareEntry | null> {
  try {
    const mode = await getSocialMode()
    if (mode === 'off') return null
    const dry = mode === 'dry'

    const log = await loadShareLog()
    if (!dry && alreadyShared(log, id)) return null

    const loaded = await loadArticle(id)
    if (!loaded || !loaded.published) return null
    const { article } = loaded

    const cfg = await withLinkedIn(loadChannelConfig(process.env))
    const now = new Date()
    const decision = feedDecision({ now, chosenToday: chosenToday(log, now), lastChosenAt: lastChosenAt(log), strength: opts.strength })
    const xLink = cfg.xLinkMode === 'always' || (cfg.xLinkMode === 'top' && decision.top)
    const set = composeAll(article, { xLink })

    // X (lib/social/xplan.ts). Default, since 27 Nov 2026: breaking news only, i.e. an article that carries the
    // breaking flag (its row says so by now: the scheduler writes it before it calls us, an editor ticks it) or,
    // for a scheduled story, one carried by 2+ trusted publishers with an urgent headline (X_BREAKING_MIN_PUBLISHERS).
    // X_MODE=growth: a few confirmed stories a day, each with its picture, one poll, the link only on the best.
    // X_MODE=legacy: every article, plain text.
    let xPost = set.x
    let xNote: XNote | undefined
    let xSkip: string | null = null
    // Alert first, link after (owner decision 28 Nov 2026): when the breaking alert (lib/social/xalert.ts) already told this story on X,
    // the article's link goes under it as a reply instead of a second tweet about the same event.
    let alertUnder: { key: string; tweetId: string; lang: AlertLang } | null = null
    let linkReply: string | null = null
    const xMode = xModeOf(process.env.X_MODE)
    if (cfg.x && xMode !== 'legacy') {
      // Real breaking news only (owner 28 Nov 2026, lib/news/realBreaking.ts): the strict urgent words, and no entertainment or sports
      // story without something grave in it. The site's own flag counts for X only when the article is an editor's (no publisher count)
      // or passes the same test; an editor's tick always counts.
      const real = isRealBreaking({ titles: [article.title], summary: article.excerpt ?? undefined, categorySlug: article.categorySlug })
      // A scheduled story that did not just break (the schedule says so with flash: false) is never breaking news on X (owner
      // 18 Dec 2026, lib/social/xflash.ts). An editor's article carries no flash and keeps its own rules.
      const verdict =
        opts.flash === false
          ? { breaking: false, reason: 'not a fresh flash: the story broke too long ago or is a follow-up of an older event' }
          : opts.breaking && !loaded.breaking && real
          ? { breaking: true, reason: `breaking news: picked up at once, carried by ${opts.publishers ?? 'several'} publishers` }
          : xBreakingVerdict({
              flagged: loaded.breaking && (opts.publishers === undefined || real),
              publishers: opts.publishers,
              urgent: real,
              minPublishers: xBreakingMinPublishers(process.env.X_BREAKING_MIN_PUBLISHERS),
            })
      const breakingPlan =
        xMode === 'breaking'
          ? planBreaking({
              breaking: verdict.breaking,
              breakingReason: verdict.reason,
              today: xDay(log, now, dry),
              linkMode: cfg.xLinkMode,
              dailyCap: xDailyCap(process.env.X_DAILY_CAP),
              linkCap: xLinkCap(process.env.X_LINK_DAILY_CAP),
              hasImage: !!article.imageUrl,
              aiCover: set.aiCover,
            })
          : planX({
              now,
              today: xDay(log, now, dry),
              top: decision.top,
              strength: opts.strength,
              linkMode: cfg.xLinkMode,
              dailyCap: xDailyCap(process.env.X_DAILY_CAP),
              hasImage: !!article.imageUrl,
              aiCover: set.aiCover,
              pollSafe: isPollSafe(article),
            })
      // Every article goes to X (owner 23 Dec 2026): one that is not breaking news goes as an ordinary picture post, never marked
      // breaking. Since 24 Dec 2026 it carries the article link like breaking news does (a post with a link costs about 13 times more:
      // X_LINK_MODE=never or X_LINK_DAILY_CAP lowers that). X_ARTICLES=off brings back breaking news only.
      const everyPlan =
        xMode === 'breaking'
          ? planEveryArticle(breakingPlan, { on: xArticlesOn(process.env.X_ARTICLES), today: xDay(log, now, dry), dailyCap: xDailyCap(process.env.X_DAILY_CAP), hasImage: !!article.imageUrl, linkMode: cfg.xLinkMode, linkCap: xLinkCap(process.env.X_LINK_DAILY_CAP) })
          : breakingPlan
      // Growth plan (owner 25 Dec 2026, lib/social/xgrowth.ts): a few ordinary article posts a day on X, spaced out; breaking news and
      // the link under a breaking alert are not limited by it. The article still goes to every other handle. X_GROWTH_PLAN=off lifts it.
      // Original-posts plan (owner 31 Dec 2026, lib/social/xoriginal.ts): no ordinary article posts on X at all while it is on.
      const ordinary = everyPlan.format !== 'skip' && everyPlan.reason.startsWith('every article')
      const growthSkip = !ordinary
        ? null
        : (originalPlanSkip('article', process.env) ??
          (growthOn(process.env.X_GROWTH_PLAN) ? articleXGate(log, now, dry, growthCap(process.env.X_ARTICLE_X_DAILY_CAP, ARTICLE_X_DAILY_CAP_DEFAULT)) : null))
      const plan = everyPlan
      if (plan.format === 'skip') {
        xSkip = plan.reason
        xNote = { format: 'skip', link: false, image: false, reason: plan.reason }
      } else {
        const { draft } = await writeXDraft(article, plan.format === 'poll')
        // `plan.format` is narrowed to post | poll here, but the object itself is not, so hand over the three fields.
        const composed = composeXPost({ article: { ...article, url: withUtm(article.url, 'x') }, draft, plan: { format: plan.format, link: plan.link, image: plan.image } })
        xPost = composed
        xNote = { format: plan.format, link: plan.link, image: !!composed.imageUrl, reason: plan.reason, copy: composed.copy }
        if (xMode === 'breaking' && !dry && plan.format === 'post') {
          alertUnder = await findAlertFor({ title: article.title, excerpt: article.excerpt, tags: article.tags }, now)
          if (alertUnder && plan.link) {
            linkReply = alertLinkText(draft?.fact, article.title, withUtm(article.url, 'x'), composed.hashtags, alertUnder.lang)
            xNote = { format: 'post', link: true, image: false, reason: `link under the breaking alert (${plan.reason})`, copy: composed.copy }
          } else if (alertUnder) {
            xSkip = 'the breaking alert already told this story and no link is allowed now'
            xNote = { format: 'skip', link: false, image: false, reason: xSkip }
          }
        }
        // The five-state elections go to X in Hindi only (owner 22 Dec 2026, xelection.ts): the Hindi alert tells the story and the
        // article's link goes under it. With no Hindi alert to reply to, no English article tweet goes out about it either.
        if (xMode === 'breaking' && !alertUnder && alertLanguageOf(`${article.title} . ${article.excerpt ?? ''}`) === 'hi') {
          xSkip = 'state election story: X gets it in Hindi only, through the breaking alert'
          xNote = { format: 'skip', link: false, image: false, reason: xSkip }
        }
        // The growth plan's limit on ordinary article posts (computed above); a link under a breaking alert is a reply and always goes.
        if (!xSkip && !alertUnder && growthSkip) {
          xSkip = growthSkip
          xNote = { format: 'skip', link: false, image: false, reason: xSkip }
        }
      }
    }

    const results: Record<string, ChannelResult> = {}
    const deps = { fetch: (url: string, init?: RequestInit) => fetch(url, init) }
    const notTop = `not a top story (${decision.reason})`
    // What each configured platform would do. `skip` is a reason to send nothing there.
    const plans: { name: ChannelName; skip: string | null; send: () => Promise<SendResult> }[] = []
    // The breaking alert of the same story already went to Telegram, Facebook and LinkedIn (xalertRun.ts): the article goes under
    // it there (a reply on Telegram, a comment with the link on Facebook and LinkedIn) instead of a second post about the same event.
    const mirror = dry ? null : await findMirrorFor({ title: article.title, excerpt: article.excerpt, tags: article.tags }, now)
    const sendLinkedInArticle = () => sendLinkedIn(cfg, { text: set.facebook.text, link: withUtm(article.url, 'linkedin'), title: plain(article.title), imageUrl: set.facebook.imageUrl }, deps)
    const underMirror = async (name: 'facebook' | 'linkedin', ref: string): Promise<SendResult> => {
      const text = `Full story: ${withUtm(article.url, name)}`
      const r = name === 'facebook' ? await commentFacebook(cfg, ref, text, deps) : await commentLinkedIn(cfg, ref, text, deps)
      if (r.ok) return { ...r, note: 'link posted under the breaking alert' }
      // The comment was refused (the alert was deleted, say): the article gets its own post.
      const own = name === 'facebook' ? await sendFacebook(cfg, set.facebook, deps) : await sendLinkedInArticle()
      return own.ok ? { ...own, note: `comment under the alert failed (${r.error ?? 'unknown'}); posted on its own` } : own
    }
    if (cfg.telegram) plans.push({ name: 'telegram', skip: null, send: () => sendTelegram(cfg.telegram!, set.telegram, deps, mirror?.mirrors.telegram ? { replyTo: mirror.mirrors.telegram } : {}) })
    const sendXPost = async (): Promise<SendResult> => {
      const under = alertUnder
      const text = linkReply
      if (under && text) {
        const reply = await postReply(cfg.x!, deps, text, under.tweetId)
        if (reply.ok) {
          await markAlertLinked(under.key, reply.ref ?? 'reply').catch(() => undefined)
          return { ...reply, note: 'link posted under the breaking alert' }
        }
        // Under a Hindi alert (state elections) no English tweet takes its place: one story, one language.
        if (under.lang === 'hi') return { ok: false, error: `reply under the Hindi alert failed (${reply.error ?? 'unknown'}); no English tweet instead` }
        // The reply was refused (the alert was deleted, say): the article gets its own tweet, as it would without an alert.
        const own = await sendX(cfg.x!, xPost, deps)
        return own.ok ? { ...own, note: `reply under the alert failed (${reply.error ?? 'unknown'}); posted on its own` } : own
      }
      return sendX(cfg.x!, xPost, deps)
    }
    if (cfg.x) plans.push({ name: 'x', skip: xSkip ? `X: ${xSkip}` : null, send: sendXPost })
    // Facebook (25 Dec 2026, Page growth task, fbBudget.ts): only top stories, within the Facebook budget (4 article posts a day by
    // default, none at night, a gap between posts), because the Page's many posts each reached 0-2 people. The link still goes under
    // a breaking alert that already told the story. FB_BUDGET=off brings back every article (owner 23 Dec 2026: "jitna jayega utna").
    if (cfg.facebook) {
      const underAlert = mirror?.mirrors.facebook
      const budgetOn = fbBudgetOn(process.env.FB_BUDGET)
      const fbSlot = !dry && !underAlert && (decision.top || !budgetOn) ? await fbReserve('article', now) : null
      const skip = underAlert ? null : budgetOn && !decision.top ? notTop : fbSlot && !fbSlot.ok ? fbSlot.reason : null
      plans.push({ name: 'facebook', skip, send: () => (underAlert ? underMirror('facebook', underAlert) : sendFacebook(cfg, set.facebook, deps)) })
    }
    if (cfg.instagram) {
      // Reels first on Instagram (owner 25 Dec 2026, lib/social/igPlan.ts): article photos reached 0 to 2 people, so only a few a day.
      const igSkip = igArticleSkip(log, now, igArticleCap(process.env.INSTAGRAM_ARTICLE_DAILY_CAP), igArticleGapH(process.env.INSTAGRAM_ARTICLE_GAP_H))
      const skip = !decision.top ? notTop : !set.instagram.imageUrl ? 'no cover image' : igSkip
      const igPost = { ...set.instagram, text: igCaption(set.instagram.text, process.env.INSTAGRAM_CTA) }
      plans.push({ name: 'instagram', skip, send: () => sendInstagram(cfg, igPost, deps) })
    }
    // LinkedIn (the company Page) gets every article too, with no daily limit (owner 23 Dec 2026).
    if (cfg.linkedin) plans.push({ name: 'linkedin', skip: null, send: () => (mirror?.mirrors.linkedin ? underMirror('linkedin', mirror.mirrors.linkedin) : sendLinkedInArticle()) })
    if (cfg.webhook) plans.push({ name: 'webhook', skip: null, send: () => sendWebhook(cfg.webhook!, webhookPayload(article, set, { feed: decision.top }), deps) })

    const planned = new Set(plans.map((p) => p.name))
    for (const name of ALL_CHANNELS) if (!planned.has(name)) results[name] = skipped('not set up')
    const jobs: Promise<void>[] = []
    for (const p of plans) {
      if (p.skip) results[p.name] = skipped(p.skip)
      else if (dry) results[p.name] = skipped('preview only')
      else jobs.push(p.send().then((r) => { results[p.name] = r.ok ? { ok: true, ref: r.ref, ...(r.note ? { note: r.note } : {}) } : { ok: false, error: r.error } }))
    }

    await Promise.all(jobs)
    if (mirror) await markMirrorsLinked(mirror.key).catch(() => undefined)

    const secrets = secretsOf(cfg)
    for (const r of Object.values(results)) {
      if (r.error) r.error = scrub(r.error, secrets)
      if (r.note) r.note = scrub(r.note, secrets)
    }

    const entry: ShareEntry = {
      id,
      title: article.title,
      at: now.toISOString(),
      dry,
      top: decision.top,
      reason: decision.reason,
      results,
      ...(xNote ? { x: xNote } : {}),
      ...(dry
        ? { captions: { telegram: set.telegram.text, x: xSkip ? `(not posted: ${xSkip})` : describeX(xPost), facebook: set.facebook.text, instagram: set.instagram.text } }
        : {}),
    }
    // One line per share in the runtime log, so "why did nothing go to X" can be answered without the admin screen.
    console.log(
      `Social share #${id}${dry ? ' (preview)' : ''}: ` +
        Object.entries(results).map(([k, r]) => `${k}=${r.ok ? 'sent' : r.skipped ? `skipped (${r.skipped})` : `FAILED (${r.error ?? 'unknown'})`}`).join('; '),
    )
    // Read the log again so a share that finished while this one was running is not lost.
    const latest = await loadShareLog()
    await setSetting(SOCIAL_LOG_KEY, JSON.stringify(addEntry(latest, entry)))
    return entry
  } catch (err) {
    console.error('Social share error:', id, err instanceof Error ? err.message : err)
    return null
  }
}

// ── admin status ────────────────────────────────────────────────────────────

/** The environment variables each platform needs (names only; values are never shown). */
const NEEDS: Record<ChannelName, { who: string; vars: string[] }> = {
  telegram: { who: 'every article', vars: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'] },
  x: { who: 'every article: breaking news with its link, the rest as a picture post without it (X_ARTICLES=off: breaking only)', vars: ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_TOKEN_SECRET'] },
  facebook: { who: 'every article', vars: ['META_PAGE_ACCESS_TOKEN', 'FACEBOOK_PAGE_ID'] },
  instagram: { who: 'top stories', vars: ['META_PAGE_ACCESS_TOKEN', 'INSTAGRAM_ACCOUNT_ID'] },
  linkedin: { who: 'every article', vars: ['LINKEDIN_ACCESS_TOKEN', 'LINKEDIN_ORG_ID'] },
  webhook: { who: 'every article, marked top or not', vars: ['SOCIAL_WEBHOOK_URL'] },
}

export interface SocialStatus {
  mode: SocialMode
  channels: { name: ChannelName; configured: boolean; who: string; needs: string[] }[]
  xLinkMode: XLinkMode
  today: { top: number; cap: number }
  x: { mode: XMode; posts: number; cap: number; links: number; linkCap: number; polls: number; pollCap: number }
  recent: ShareEntry[]
}

export async function getSocialStatus(): Promise<SocialStatus> {
  const [mode, log] = await Promise.all([getSocialMode(), loadShareLog()])
  const cfg = await withLinkedIn(loadChannelConfig(process.env))
  const on = new Set(configuredChannels(cfg))
  const xToday = xDay(log, new Date(), mode === 'dry')
  return {
    mode,
    channels: ALL_CHANNELS.map((name) => ({ name, configured: on.has(name), who: NEEDS[name].who, needs: NEEDS[name].vars })),
    xLinkMode: cfg.xLinkMode,
    today: { top: chosenToday(log, new Date()), cap: FEED_DAILY_CAP },
    x: { mode: xModeOf(process.env.X_MODE), posts: xToday.posts, cap: xDailyCap(process.env.X_DAILY_CAP), links: xToday.links, linkCap: xModeOf(process.env.X_MODE) === 'growth' ? X_LINK_DAILY_CAP : xLinkCap(process.env.X_LINK_DAILY_CAP), polls: xToday.polls, pollCap: X_POLL_DAILY_CAP },
    recent: log.slice(0, 8),
  }
}
