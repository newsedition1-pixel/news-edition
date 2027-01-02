import 'server-only'
import { withLinkedIn } from '@/lib/social/linkedinAuth'
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import { getSetting, getSocialMode, setSetting } from '@/lib/settings'
import { loadChannelConfig, sendLinkedIn, sendTelegramMedia, sendX, sendXVideo } from '@/lib/social/channels'
import { askJson } from '@/lib/social/xwriter'
import { askSecondReader } from '@/lib/ai/secondReader'
import { secondReaderOn } from '@/lib/social/secondReader'
import { parseTuning, statementPlan, TUNING_KEY } from '@/lib/youtube/tuning'
import { fetchText } from '@/lib/news/feeds'
import { parseFeed } from '@/lib/news/feedParse'
import { extractArticle } from '@/lib/news/articleText'
import { finishInstagramReel, instagramPublishingUsage, sendFacebookPhoto, sendFacebookReel, sendFacebookVideo, sendInstagramImage, sendInstagramReel, type VideoSendResult } from '@/lib/newsroom/meta'
import { igCaption, igPostersOn, igQuoteCap, igQuoteGapMin, igQuoteSkip } from '@/lib/social/igPlan'
import {
  QUOTE_FEEDS, addQuoteEntry, alreadyCarded, budgetReason, buildCaption, buildExtractPrompt, cardId, cardQuote, checkQuote, hindiDate,
  nextFormat, parseExtracted, parseQuoteLog, parseRejected, pickCandidates, quoteDailyCap, quoteIgMax, quoteMinGapMs, quietReason, quoteQuiet, roleIssue, orgSpeakerIssue, xCaption, type CardFormat, type FeedEntry, type QuoteLogEntry,
} from './quotes'
import { QUOTE_X_DAILY_CAP_DEFAULT, growthCap, growthOn, quoteXGate } from '@/lib/social/xgrowth'
import { originalPlanSkip } from '@/lib/social/xoriginal'
import { FB_QUESTION, fbQuestionsOn, fbReserve, withFbQuestion } from '@/lib/social/fbBudget'
import { IANS_LOG_KEY, iansHadSpeaker, parseIansLog, quoteCapWithIans } from '@/lib/reel/iansLog'

/**
 * Statement cards for the social handles (see quotes.ts for the rules). Called by the `quote-cards.yml` workflow, which renders the
 * poster and the Reel, puts them in the site's Blob store and asks this side to post them, only while the site's social posting is on.
 */
export const QUOTE_LOG_KEY = 'quoteCardLog'
export const QUOTE_REJECTED_KEY = 'quoteCardRejected'

async function loadLog(): Promise<QuoteLogEntry[]> {
  return parseQuoteLog(await getSetting(QUOTE_LOG_KEY))
}
async function saveEntry(entry: QuoteLogEntry): Promise<void> {
  await setSetting(QUOTE_LOG_KEY, JSON.stringify(addQuoteEntry(await loadLog(), entry)))
}

/** Report pages are opened only on the feed's own site. */
function sameSite(link: string, site: string): boolean {
  try {
    const a = new URL(link)
    return a.protocol === 'https:' && (a.hostname === site || a.hostname.endsWith(`.${site}`))
  } catch {
    return false
  }
}

async function loadEntries(): Promise<FeedEntry[]> {
  const lists = await Promise.all(QUOTE_FEEDS.map(async (f) => {
    const page = await fetchText(f.url, 10000)
    if (!page) {
      console.warn(`Quote feed not loaded: ${f.key}`)
      return []
    }
    return parseFeed(page.text).filter((i) => sameSite(i.link, f.site)).map((i) => ({ ...i, feed: f.key }))
  }))
  return lists.flat()
}

export interface QuoteCard {
  id: string
  /** The one format this card goes out in: a Reel (about 70%) or a poster (about 30%). */
  format: CardFormat
  lang: 'hi'
  quote: string
  name: string
  nameEn: string
  role: string
  date: string
  context: string
  /** The report the words were read from (kept in the log, never shown on the card). */
  link: string
  /** The caption without the photo credit; the workflow adds the credit of the photo it found. */
  caption: string
  /** YouTube pacing from the daily tuner (owner 25 Dec 2026, "bus growth do"): statement Shorts a day and minutes between them. */
  youtube: { perDay: number; gapMin: number }
}

/**
 * The next statement card, or why there is none. A real run reserves the card in the log, so the next run picks another one even if a
 * post fails; a test run reserves nothing and ignores the daily cap.
 */
export async function quotesNext(opts: { test?: boolean; now?: number } = {}): Promise<{ skip: string; tried?: string[] } | { card: QuoteCard }> {
  const now = opts.now ?? Date.now()
  if (!process.env.OPENAI_API_KEY) return { skip: 'OPENAI_API_KEY is not set' }
  const log = await loadLog()
  // While IANS statement Reels go out (the speaker's own face and voice), the still cards step down to 8 a day and skip a leader
  // who just had one (30 Dec 2026 growth plan, iansLog.ts); with no IANS Reel in 24 hours the full cap is back.
  const iansLog = parseIansLog(await getSetting(IANS_LOG_KEY).catch(() => null))
  const cap = quoteCapWithIans(iansLog, now, quoteDailyCap(process.env.QUOTE_CARDS_DAILY_CAP), process.env.QUOTE_CARDS_CAP_WITH_IANS)
  const budget = opts.test ? null : quietReason(now, quoteQuiet(process.env.QUOTE_CARDS_QUIET)) ?? budgetReason(log, now, cap, quoteMinGapMs(process.env.QUOTE_CARDS_MIN_GAP_MIN))
  if (budget) return { skip: budget }
  const rejected = parseRejected(await getSetting(QUOTE_REJECTED_KEY), now)
  // yt-tuner (owner 24 Dec 2026): leaders whose statement Shorts do well on YouTube come first among equally fresh reports.
  const tuning = parseTuning(await getSetting(TUNING_KEY))
  const picks = pickCandidates(await loadEntries(), log, now, 6, rejected.map((r) => r.link), tuning)
  if (!picks.length) return { skip: 'no new statement in the Hindi feeds' }
  const tried: string[] = []
  const reject = async (link: string) => {
    if (opts.test) return
    rejected.unshift({ link, at: new Date(now).toISOString() })
    await setSetting(QUOTE_REJECTED_KEY, JSON.stringify(rejected.slice(0, 600)))
  }
  for (const e of picks) {
    const page = await fetchText(e.link, 12000)
    if (!page) {
      tried.push(`${e.feed}: page not loaded`)
      continue
    }
    const report = extractArticle(page.text, page.finalUrl)
    const text = report.text
    if (text.length < 300) {
      tried.push(`${e.feed}: too little text`)
      await reject(e.link)
      continue
    }
    const prompt = buildExtractPrompt({ title: e.title, text })
    const raw = await askJson([{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }], 600)
    let parsed: unknown = null
    try {
      parsed = raw ? JSON.parse(raw) : null
    } catch {
      parsed = null
    }
    const x = parseExtracted(parsed)
    if (!x) {
      tried.push(`${e.feed}: no statement`)
      if (raw) await reject(e.link)
      continue
    }
    const issues = checkQuote({ quote: x.quote, speaker: x.speakerHi, role: x.roleHi, text })
    const role = roleIssue(x.roleHi, text)
    if (role) issues.push(role)
    const org = orgSpeakerIssue(x.speakerHi, x.speakerEn)
    if (org) issues.push(org)
    if (issues.length) {
      tried.push(`${e.feed}: ${issues.join('; ')}`)
      await reject(e.link)
      continue
    }
    const quote = cardQuote(x.quote)
    if (iansHadSpeaker(iansLog, now, x.speakerHi)) {
      tried.push(`${e.feed}: ${x.speakerHi} had an IANS Reel in the last 6 hours`)
      continue
    }
    if (alreadyCarded(log, x.speakerHi, quote, now)) {
      tried.push(`${e.feed}: carded recently`)
      await reject(e.link)
      continue
    }
    // The social desk (owner 1 Jan 2027, lib/social/secondReader.ts): do these words, alone on a card, mean what the report means?
    if (secondReaderOn(process.env.SOCIAL_SECOND_READER)) {
      const verdict = await askSecondReader({ kind: 'quote', quote, name: x.speakerHi, role: x.roleHi, report: `${e.title}\n${text}` })
      if (!verdict?.pass) {
        tried.push(`${e.feed}: second reader: ${verdict ? verdict.why || 'no' : 'no answer'}`)
        if (verdict) await reject(e.link)
        continue
      }
    }
    const at = e.publishedAt ? Date.parse(e.publishedAt) : now
    const card: QuoteCard = {
      id: cardId(quote, now),
      format: nextFormat(log, now),
      lang: 'hi',
      quote,
      name: x.speakerHi,
      nameEn: x.speakerEn,
      role: x.roleHi,
      date: hindiDate(at),
      context: x.context,
      link: e.link,
      caption: buildCaption({ quote, name: x.speakerHi, nameEn: x.speakerEn, role: x.roleHi, context: `${e.title} ${x.context}` }),
      youtube: statementPlan(tuning, process.env.YT_STATEMENT_GAP_MAX),
    }
    if (!opts.test) await saveEntry({ id: card.id, link: e.link, speaker: card.name, quote, at: new Date(now).toISOString(), format: card.format })
    return { card }
  }
  return { skip: 'no statement passed the checks', tried }
}

/**
 * A card the workflow gives back before rendering it (owner 24 Dec 2026: "Poster me photo nhi aa rhi hai .. fix kro": no card
 * without the leader's real, licensed photo): it leaves the log, so it uses none of the day's 20, and its report is not tried again.
 */
export async function quotesRelease(id: string, reason: string): Promise<{ released: boolean }> {
  const log = await loadLog()
  const entry = log.find((e) => e.id === id)
  if (!entry || entry.results) return { released: false }
  await setSetting(QUOTE_LOG_KEY, JSON.stringify(log.filter((e) => e.id !== id)))
  const now = Date.now()
  const rejected = parseRejected(await getSetting(QUOTE_REJECTED_KEY), now)
  rejected.unshift({ link: entry.link, at: new Date(now).toISOString() })
  await setSetting(QUOTE_REJECTED_KEY, JSON.stringify(rejected.slice(0, 600)))
  console.log(`quote card ${id} given back: ${reason.slice(0, 120)}`)
  return { released: true }
}

/** quotes/YYYY-MM-DD/<id>-poster.jpg or -reel.mp4 */
export const isQuotePath = (p: string) => /^quotes\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}-[a-z0-9]{1,12}(-test)?-(poster\.jpg|reel\.mp4)$/.test(p)

/** A one-hour token that lets the workflow put one card file in the site's Blob store. */
export async function quoteUploadToken(pathname: string): Promise<string | null> {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token) return null
  return generateClientTokenFromReadWriteToken({
    token,
    pathname,
    allowedContentTypes: pathname.endsWith('.mp4') ? ['video/mp4'] : ['image/jpeg'],
    maximumSizeInBytes: 60 * 1024 * 1024,
    validUntil: Date.now() + 60 * 60 * 1000,
    addRandomSuffix: false,
    allowOverwrite: true,
  })
}

function isOwnBlob(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname.endsWith('.public.blob.vercel-storage.com') && u.pathname.startsWith('/quotes/')
  } catch {
    return false
  }
}

export type QuoteTarget =
  | 'instagram-image' | 'instagram-reel' | 'facebook-photo' | 'facebook-video' | 'x-image' | 'x-video'
  | 'telegram-photo' | 'telegram-video' | 'linkedin-image' | 'linkedin-video' | 'finish' | 'record'
/**
 * The Instagram cover of a statement Reel (owner 26 Dec 2026): the frame at 4.5 s, when the photo, the quote and the name are all in
 * place (the Reel's first frames are still animating in, so the profile grid showed half-drawn cards).
 */
export const QUOTE_REEL_COVER_MS = 4500

export interface QuotePublishInput {
  id: string
  target: QuoteTarget
  key: string
  url?: string
  container?: string
  caption?: string
  youtube?: Record<string, { id: string; privacy: string }>
}

type Results = NonNullable<QuoteLogEntry['results']>

/** One post of a card (only when the site's social posting is on), or a note of YouTube uploads; every result goes in the log. */
export async function quotesPublish(input: QuotePublishInput): Promise<{ result?: Results[string]; results: Results }> {
  const log = await loadLog()
  const entry = log.find((e) => e.id === input.id)
  const results: Results = { ...(entry?.results ?? {}) }
  for (const [k, v] of Object.entries(input.youtube ?? {})) results[k] = { ok: true, ref: v.id, skipped: v.privacy === 'public' ? undefined : `uploaded as ${v.privacy}` }
  let result: Results[string] | undefined
  if (input.target !== 'record') {
    const cfg = await withLinkedIn(loadChannelConfig(process.env))
    const mode = await getSocialMode()
    const deps = { fetch: (u: string, i?: RequestInit) => fetch(u, i) }
    const toResult = (r: VideoSendResult): Results[string] => (r.pending ? { ok: false, pending: r.pending, skipped: 'still processing' } : { ok: r.ok, ref: r.ref, error: r.error })
    const caption = (input.caption ?? '').slice(0, 2000)
    // Facebook only: an open question for readers' views (FB_QUESTIONS=off removes it).
    const fbCaption = (c: string) => (fbQuestionsOn(process.env.FB_QUESTIONS) ? withFbQuestion(c, FB_QUESTION.quote) : c)
    let fbSlot: { ok: boolean; reason: string } = { ok: true, reason: '' }
    let igSkip: string | null = null
    if (!entry) result = { ok: false, skipped: 'no such card (a test card is never posted)' }
    else if (mode !== 'on') result = { ok: false, skipped: mode === 'dry' ? 'preview mode: nothing sent' : 'social posting is off' }
    else if (input.target === 'finish') result = input.container ? toResult(await finishInstagramReel(cfg, input.container, { ...deps, waitMs: 200_000 })) : { ok: false, error: 'no container' }
    else if (!input.url || !isOwnBlob(input.url)) result = { ok: false, skipped: 'no file' }
    else if ((input.target === 'instagram-image' || input.target === 'instagram-reel') && (igSkip = igQuoteSkip(log, input.id, input.target, Date.now(), {
      cap: igQuoteCap(process.env.QUOTE_CARDS_IG_PER_DAY), gapMin: igQuoteGapMin(process.env.QUOTE_CARDS_IG_GAP_MIN), posters: igPostersOn(process.env.QUOTE_CARDS_IG_POSTERS),
    }))) {
      // Reels first on Instagram (owner 25 Dec 2026, lib/social/igPlan.ts): no posters, at most a few statement Reels a day, spaced out.
      result = { ok: false, skipped: igSkip }
    }
    else if (input.target.startsWith('instagram') && cfg.instagram && ((await instagramPublishingUsage(cfg, deps)) ?? 0) >= quoteIgMax(process.env.QUOTE_CARDS_IG_MAX)) {
      result = { ok: false, skipped: "Instagram's 24-hour API post limit is nearly used up; kept free for breaking stories" }
    }
    else if (input.target === 'x-image' || input.target === 'x-video') {
      // X (owner's ask, 23 Dec 2026): the same card, its caption without the site address so it costs $0.015, not $0.20 for a link.
      // QUOTE_CARDS_X=off stops it. Outside X_DAILY_CAP: the cards keep their own limit of 20 a day.
      // Growth plan (owner 25 Dec 2026, lib/social/xgrowth.ts): a few cards a day on X, 3 hours apart; X_GROWTH_PLAN=off lifts it.
      const originalSkip = originalPlanSkip('quote', process.env)
      const growthSkip = originalSkip ?? (growthOn(process.env.X_GROWTH_PLAN) ? quoteXGate(log, new Date(), growthCap(process.env.X_QUOTE_X_DAILY_CAP, QUOTE_X_DAILY_CAP_DEFAULT), input.id) : null)
      if (process.env.QUOTE_CARDS_X === 'off') result = { ok: false, skipped: 'X posting of cards is off (QUOTE_CARDS_X)' }
      else if (growthSkip) result = { ok: false, skipped: growthSkip }
      else if (!cfg.x) result = { ok: false, skipped: 'X is not set up' }
      else {
        const text = xCaption(caption)
        const r = input.target === 'x-image'
          ? await sendX(cfg.x, { text, hashtags: [], link: null, imageUrl: input.url, poll: null }, deps)
          : await sendXVideo(cfg.x, { text, videoUrl: input.url }, deps)
        result = { ok: r.ok, ref: r.ref, error: r.error, ...(r.ok && r.note ? { skipped: r.note } : {}) }
      }
    }
    // Telegram and LinkedIn (owner 23 Dec 2026: every card on every handle), the same file and caption as Facebook.
    else if (input.target === 'telegram-photo' || input.target === 'telegram-video') {
      result = cfg.telegram ? toResult(await sendTelegramMedia(cfg.telegram, { kind: input.target === 'telegram-photo' ? 'photo' : 'video', url: input.url, caption }, deps)) : { ok: false, skipped: 'Telegram is not set up' }
    }
    else if (input.target === 'linkedin-image' || input.target === 'linkedin-video') {
      const title = caption.split('\n')[0]?.slice(0, 200) || 'NewsEdition'
      result = cfg.linkedin
        ? toResult(await sendLinkedIn(cfg, { text: caption, title, ...(input.target === 'linkedin-image' ? { imageUrl: input.url } : { videoUrl: input.url }) }, deps))
        : { ok: false, skipped: 'LinkedIn is not set up' }
    }
    else if (input.target === 'instagram-image') result = cfg.instagram ? toResult(await sendInstagramImage(cfg, { url: input.url, caption: igCaption(caption, process.env.INSTAGRAM_CTA) }, deps)) : { ok: false, skipped: 'Instagram is not set up' }
    else if (input.target === 'instagram-reel') result = cfg.instagram ? toResult(await sendInstagramReel(cfg, { url: input.url, caption: igCaption(caption, process.env.INSTAGRAM_CTA), cover: { thumbOffsetMs: QUOTE_REEL_COVER_MS } }, { ...deps, waitMs: 200_000 })) : { ok: false, skipped: 'Instagram is not set up' }
    else if (!cfg.facebook) result = { ok: false, skipped: 'Facebook is not set up' }
    // Facebook budget (fbBudget.ts, 25 Dec 2026): 5 statement cards a day by default; the rest go to the other handles only.
    else if (!(fbSlot = await fbReserve('quote')).ok) result = { ok: false, skipped: fbSlot.reason }
    else if (input.target === 'facebook-photo') result = toResult(await sendFacebookPhoto(cfg, { url: input.url, message: fbCaption(caption) }, deps))
    else {
      // A Page Reel first (the 6-second card was refused as an ordinary Page video on 22 Dec 2026), then a plain Page video.
      const reel = await sendFacebookReel(cfg, { url: input.url, description: fbCaption(caption) }, deps)
      if (reel.ok) result = toResult(reel)
      else {
        const plain = await sendFacebookVideo(cfg, { url: input.url, title: 'NewsEdition', description: fbCaption(caption) }, deps)
        result = plain.ok ? toResult(plain) : { ok: false, error: `Reel: ${reel.error ?? '?'} | video: ${plain.error ?? '?'}`.slice(0, 400) }
      }
    }
    results[input.key] = result
  }
  if (entry) await saveEntry({ ...entry, results })
  return { result, results }
}

export async function quoteLog(): Promise<QuoteLogEntry[]> {
  return loadLog()
}
