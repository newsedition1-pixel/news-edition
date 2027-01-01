/**
 * One daily YouTube limit for every kind of Short together (weekly improvement round, 1 Jan 2027).
 *
 * What the channel's own numbers show (public counts of the 46 Shorts uploaded 29-31 Dec 2026, IST days): the first ten uploads
 * of a day can still reach YouTube's test batch (eight of them got 546-1,100 views, two of these as the 10th upload of their
 * day); from the 11th on, none passed 42 and most got 0-4. Each maker kept to its own limit, but nobody counted the sum: 12 IANS clips, up to
 * 20 statement cards, 4-5 text-card Reels and the packages came to about 17-23 a day. The text-card Reels (a headline on a
 * moving background, no footage and no voice; titles "… | NewsEdition") took 4 of the good places a day and their median was
 * about 7 views.
 *
 * So: at most YT_SHORTS_PER_DAY Shorts (default 10) per IST day, RESERVE of them kept for after 5 PM, and no text-card Reels on
 * YouTube. Breaking clips and news packages always go. Instagram, Facebook, X and Telegram are never touched: only the YouTube
 * copy is left out. Repository variables: YT_SHORTS_PER_DAY=off (no common limit) or 4-40; YT_TEXT_REELS=on (text-card Reels
 * again). Pure; unit-tested in shortsbudget.test.mjs.
 */
export const SHORTS_PER_DAY_DEFAULT = 10
/** Places kept for after EVENING_H (IST), so an evening story finds one and we learn whether evening uploads work. */
export const RESERVE = 2
export const EVENING_H = 17

/** The day's limit, or null when the common limit is off. */
export function shortsPerDay(raw) {
  const t = String(raw ?? '').trim().toLowerCase()
  if (t === 'off') return null
  const n = Number(t)
  return t !== '' && Number.isInteger(n) && n >= 4 && n <= 40 ? n : SHORTS_PER_DAY_DEFAULT
}

const ist = (ms) => new Date(ms + 330 * 60_000)
const istDayOf = (ms) => ist(ms).toISOString().slice(0, 10)

/** Shorts among these uploads (playlistItems of the channel's uploads list) that went up on today's IST day. */
export function shortsToday(items, now = Date.now()) {
  const day = istDayOf(now)
  return (items ?? []).filter((it) => {
    const s = it?.snippet ?? {}
    const at = Date.parse(it?.contentDetails?.videoPublishedAt ?? s.publishedAt ?? '')
    return Number.isFinite(at) && istDayOf(at) === day && /#shorts\b/i.test(`${s.title ?? ''} ${s.description ?? ''}`)
  }).length
}

/** What kind of Short a Reel slug is, for the limit: 'breaking' | 'package' | 'clip' | 'text'. */
export function shortKind(slug) {
  const s = String(slug ?? '')
  if (/^ians-pkg-/.test(s)) return 'package'
  if (/^ians-brk-/.test(s)) return 'breaking'
  if (/^ians-/.test(s)) return 'clip'
  return 'text'
}

/**
 * Why this Short does not go to YouTube now, or null when it may. kind: 'breaking' | 'package' | 'clip' | 'statement' | 'text'.
 */
export function shortsWait({ kind, items, now = Date.now(), env = process.env }) {
  if (kind === 'text' && String(env.YT_TEXT_REELS ?? '').trim().toLowerCase() !== 'on') return 'text-card Reels do not go to YouTube (about 7 views each; YT_TEXT_REELS=on brings them back)'
  if (kind === 'breaking' || kind === 'package') return null
  const limit = shortsPerDay(env.YT_SHORTS_PER_DAY)
  if (limit === null) return null
  const done = shortsToday(items, now)
  const open = ist(now).getUTCHours() >= EVENING_H ? limit : limit - RESERVE
  return done >= open ? `${done} Shorts already on YouTube today (limit ${limit}${open < limit ? `, ${RESERVE} kept for the evening` : ''}); the other handles still get it` : null
}
