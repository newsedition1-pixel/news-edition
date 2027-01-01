/**
 * Instagram growth plan (owner 25 Dec 2026: "bus growth do", every change allowed). What 30 days of Instagram data showed
 * (Metricool, 25 Nov - 24 Dec 2026, account newseditionofficial):
 *  - 280 article photo posts reached 0 to 2 people each and brought no follower; account reach comes almost only from Reels.
 *  - Hindi Reels with a voice and a question as the hook got 100 to 440 views; English newsroom Reels 2 to 27.
 *  - Statement cards: posters reached 0 to 1; the 6-second Reels mostly 0 to 5 (big names up to 64).
 * So Instagram goes Reels first: few article photos, statement cards as Reels only and fewer of them, no English newsroom Reel,
 * and every Instagram caption ends with a question and a follow line, because comments, shares and follows are what Instagram
 * shows to new people. Each knob has an environment variable to go back. Pure and unit-tested.
 */
import { istDay } from './policy'

const IST_OFFSET_MS = 330 * 60 * 1000
const istHour = (ms: number) => new Date(ms + IST_OFFSET_MS).getUTCHours()

function intIn(raw: string | undefined, def: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return def
  const n = Number(raw)
  return Number.isInteger(n) && n >= min && n <= max ? n : def
}

// ── Article photo posts ──────────────────────────────────────────────────────

/** Article photo posts on Instagram a day (INSTAGRAM_ARTICLE_DAILY_CAP, 0-20; 20 = the old behaviour). */
export const igArticleCap = (raw: string | undefined) => intIn(raw, 3, 0, 20)
/** Hours between two article photo posts on Instagram (INSTAGRAM_ARTICLE_GAP_H, 0-12). */
export const igArticleGapH = (raw: string | undefined) => intIn(raw, 3, 0, 12)

interface LoggedShare { at: string; results: Record<string, { ok: boolean } | undefined> }

/** Why an article photo should not go to Instagram now, or null when it may. `log` is the share log (lib/social/log.ts). */
export function igArticleSkip(log: LoggedShare[], now: Date, cap: number, gapH: number): string | null {
  if (cap <= 0) return 'article photos are off on Instagram (Reels first)'
  const today = istDay(now)
  const posted = log.filter((e) => e.results?.instagram?.ok).map((e) => Date.parse(e.at)).filter((t) => Number.isFinite(t))
  const todayCount = posted.filter((t) => istDay(new Date(t)) === today).length
  if (todayCount >= cap) return `Instagram article photo limit of ${cap} a day reached (Reels first)`
  const last = posted.length ? Math.max(...posted) : null
  if (last !== null && now.getTime() - last < gapH * 3_600_000) return `less than ${gapH} hours after the last Instagram article photo`
  return null
}

// ── Statement cards ──────────────────────────────────────────────────────────

/** Statement-card Reels on Instagram a day (QUOTE_CARDS_IG_PER_DAY, 0-20). */
export const igQuoteCap = (raw: string | undefined) => intIn(raw, 6, 0, 20)
/** Minutes between two statement cards on Instagram (QUOTE_CARDS_IG_GAP_MIN, 0-360). */
export const igQuoteGapMin = (raw: string | undefined) => intIn(raw, 90, 0, 360)
/** Statement posters on Instagram: off unless QUOTE_CARDS_IG_POSTERS=on (they reached 0 to 1 people). */
export const igPostersOn = (raw: string | undefined) => raw?.trim().toLowerCase() === 'on'

interface LoggedCard { id: string; at: string; results?: Record<string, { ok: boolean } | undefined> }

/** Why this statement card should not go to Instagram now, or null when it may. `log` is the quote log (lib/quotes). */
export function igQuoteSkip(
  log: LoggedCard[],
  current: string,
  target: 'instagram-image' | 'instagram-reel',
  now: number,
  opts: { cap: number; gapMin: number; posters: boolean },
): string | null {
  if (target === 'instagram-image' && !opts.posters) return 'statement posters are off on Instagram (Reels first)'
  if (opts.cap <= 0) return 'statement cards are off on Instagram'
  const posted = log
    .filter((e) => e.id !== current && (e.results?.['instagram-reel']?.ok || e.results?.['instagram-image']?.ok))
    .map((e) => Date.parse(e.at))
    .filter((t) => Number.isFinite(t))
  const today = istDay(new Date(now))
  if (posted.filter((t) => istDay(new Date(t)) === today).length >= opts.cap) return `Instagram statement card limit of ${opts.cap} a day reached`
  const last = posted.length ? Math.max(...posted) : null
  if (last !== null && now - last < opts.gapMin * 60_000) return `less than ${opts.gapMin} minutes after the last statement card on Instagram`
  const h = istHour(now)
  if (h < 8 || h >= 22) return 'statement cards go to Instagram between 8 AM and 10 PM IST'
  return null
}

// ── Newsroom videos ──────────────────────────────────────────────────────────

/** Newsroom languages that go to Instagram (NEWSROOM_IG_LANGS, comma list; default Hindi only). */
export function igNewsroomLangs(raw: string | undefined): string[] {
  const langs = (raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => s === 'hi' || s === 'en')
  return langs.length ? langs : ['hi']
}

// ── Captions ─────────────────────────────────────────────────────────────────

export const IG_HANDLE = '@newseditionofficial'
const DEVANAGARI = /[\u0900-\u097f]/g

const CTA = {
  hi: { ask: 'आपकी क्या राय है? कमेंट में बताइए।', follow: `ऐसी ही ताज़ा ख़बरों के लिए ${IG_HANDLE} को फ़ॉलो करें।` },
  en: { ask: 'What do you think? Tell us in the comments.', follow: `Follow ${IG_HANDLE} for more news like this.` },
}

/** Hindi when the first lines are mostly Devanagari. */
export function captionLang(caption: string): 'hi' | 'en' {
  const head = caption.split('\n').slice(0, 3).join(' ')
  const letters = head.replace(/[^\p{L}]/gu, '')
  const hindi = (head.match(DEVANAGARI) ?? []).length
  return letters.length && hindi / letters.length >= 0.4 ? 'hi' : 'en'
}

/**
 * An Instagram caption with a question to comment on and a follow line, put just above the hashtags (or at the end).
 * A caption that already asks for a comment (the agency-clip Reels write their own question) only gets the follow line: until
 * 1 Jan 2027 those Reels asked the same question twice.
 * Instagram's caption limit is 2,200 characters; a caption that would pass it is left as it was. INSTAGRAM_CTA=off turns it off.
 */
export function igCaption(caption: string, raw?: string): string {
  if (raw?.trim().toLowerCase() === 'off' || !caption.trim() || caption.includes(IG_HANDLE)) return caption
  const cta = CTA[captionLang(caption)]
  const asks = /कमेंट में|(?:in|to) the comments|comment below/i.test(caption)
  const block = asks ? cta.follow : `${cta.ask}\n${cta.follow}`
  const lines = caption.split('\n')
  const tagLine = lines.findIndex((l) => /^\s*#\S/.test(l))
  const out = tagLine >= 0
    ? [...lines.slice(0, tagLine), ...(tagLine > 0 && lines[tagLine - 1].trim() ? [''] : []), block, '', ...lines.slice(tagLine)].join('\n')
    : `${caption.trimEnd()}\n\n${block}`
  return out.length <= 2200 ? out : caption
}
