/**
 * The X growth plan (owner 25 Dec 2026: "jo krna hai kro mujhe to result chahiye ... bus growth do"). X analytics for the 28 days
 * to 25 Dec 2026: 524 posts, 25.3K impressions. On 9-15 Dec the account posted 18-20 times a day and each post was seen 62-104
 * times; on 21-25 Dec it posted 31-55 times a day and each post was seen 18-45 times, while the day's total stayed near 1.3-1.7K.
 * More posts split the same reach. Breaking alerts were seen 51 times on average, ordinary article posts 28, quote cards 20-22,
 * Hindi alerts 21. So the plan keeps the fast breaking alerts and thins what readers on X pass over:
 *
 * - quote cards on X: at most `QUOTE_X_DAILY_CAP_DEFAULT` a day, `QUOTE_X_GAP_MS` apart (every card still goes to the other handles);
 * - ordinary (not breaking) article posts on X: at most `ARTICLE_X_DAILY_CAP_DEFAULT` a day, `ARTICLE_X_GAP_MS` apart (Telegram,
 *   Facebook and the others still get every article; links under breaking alerts are replies and are not counted);
 * - one evening thread, "today's top stories", made from the day's best breaking alerts, no link (a post with a link reaches fewer
 *   people and costs about 13 times more on the X API).
 *
 * X_GROWTH_PLAN=off brings back the earlier behaviour. X_QUOTE_X_DAILY_CAP, X_ARTICLE_X_DAILY_CAP and X_DIGEST=off tune the parts.
 * Pure and unit-tested; the digest is sent by xdigestRun.ts.
 */
import { istDay, istHours } from './policy'
import type { ShareEntry } from './log'
import type { AlertRecord } from './xalert'
import type { QuoteLogEntry } from '../quotes/quotes'

export const QUOTE_X_DAILY_CAP_DEFAULT = 4
export const QUOTE_X_GAP_MS = 3 * 60 * 60 * 1000
export const ARTICLE_X_DAILY_CAP_DEFAULT = 5
export const ARTICLE_X_GAP_MS = 90 * 60 * 1000
export const X_GROWTH_CAP_MAX = 40

/** The evening thread goes out between these IST hours (most active readers on X: 9 PM to midnight). */
export const DIGEST_FROM_HOUR = 21
export const DIGEST_TO_HOUR = 23
export const DIGEST_ITEMS = 5
/** Fewer good alerts than this in a day: no thread that evening. */
export const DIGEST_MIN_ITEMS = 3
export const DIGEST_KEY_PREFIX = 'xDigest:'

export function growthOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

export function digestOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

/** A whole number from the environment in [0, X_GROWTH_CAP_MAX], or the default. */
export function growthCap(raw: string | undefined, def: number): number {
  const t = (raw ?? '').trim()
  if (!/^\d+$/.test(t)) return def
  return Math.min(Number.parseInt(t, 10), X_GROWTH_CAP_MAX)
}

/** Times (ms) of today's quote cards that reached X. */
function quoteXTimes(log: QuoteLogEntry[], now: Date): number[] {
  const day = istDay(now)
  return log
    .filter((e) => Object.entries(e.results ?? {}).some(([k, v]) => k.startsWith('x') && v.ok))
    .map((e) => new Date(e.at).getTime())
    .filter((t) => Number.isFinite(t) && istDay(new Date(t)) === day)
}

/** Null when this card may go to X now, else the reason it does not (the card still goes to every other handle). */
export function quoteXGate(log: QuoteLogEntry[], now: Date, cap: number, cardId?: string): string | null {
  // A card already on X (its video and its image are the same card) is never refused half way.
  if (cardId && log.some((e) => e.id === cardId && Object.entries(e.results ?? {}).some(([k, v]) => k.startsWith('x') && v.ok))) return null
  const times = quoteXTimes(log, now)
  if (times.length >= cap) return `growth plan: ${cap} quote cards a day on X, the rest go to the other handles only`
  const last = Math.max(0, ...times)
  if (last && now.getTime() - last < QUOTE_X_GAP_MS) return 'growth plan: quote cards on X stay 3 hours apart'
  return null
}

/** Today's ordinary (not breaking) article posts that reached X. */
export function articleXTimes(log: ShareEntry[], now: Date, dry: boolean): number[] {
  const day = istDay(now)
  return log
    .filter((e) => e.dry === dry && (dry ? e.x?.format === 'post' : e.results.x?.ok === true) && (e.x?.reason ?? '').startsWith('every article'))
    .map((e) => new Date(e.at).getTime())
    .filter((t) => Number.isFinite(t) && istDay(new Date(t)) === day)
}

/** Null when an ordinary article post may go to X now, else the reason it does not. */
export function articleXGate(log: ShareEntry[], now: Date, dry: boolean, cap: number): string | null {
  const times = articleXTimes(log, now, dry)
  if (times.length >= cap) return `growth plan: ${cap} ordinary article posts a day on X (breaking news is not limited by this)`
  const last = Math.max(0, ...times)
  if (last && now.getTime() - last < ARTICLE_X_GAP_MS) return 'growth plan: ordinary article posts on X stay 90 minutes apart'
  return null
}

// ── the evening thread ──────────────────────────────────────────────────────

export function digestDue(now: Date): boolean {
  const h = istHours(now)
  return h >= DIGEST_FROM_HOUR && h < DIGEST_TO_HOUR
}

export const digestKey = (now: Date) => `${DIGEST_KEY_PREFIX}${istDay(now)}`

/** The alert's own line: no BREAKING prefix, no hashtags, no helpline (a suicide story never goes in the thread). */
export function digestLine(text: string): string {
  const first = text.split(/\n\s*\n/)[0] ?? ''
  return first.replace(/^BREAKING:\s*/i, '').replace(/\s*#\S+/g, '').replace(/\s+/g, ' ').trim()
}

/**
 * Today's best English breaking alerts (sent, highest viral score first, then newest), one per story, none from the election lane
 * (those are Hindi), none that carried the helpline.
 */
export function digestPick(records: AlertRecord[], now: Date, n = DIGEST_ITEMS): AlertRecord[] {
  const day = istDay(now)
  const seen = new Set<string>()
  return records
    .filter((r) => !r.dry && r.status === 'sent' && !!r.text && !!r.tweetId && r.lane !== 'election' && (r.lang ?? 'en') === 'en' && istDay(new Date(r.at)) === day)
    .filter((r) => !/Tele-MANAS|14416|helpline/i.test(r.text ?? ''))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || new Date(b.at).getTime() - new Date(a.at).getTime())
    .filter((r) => {
      const line = digestLine(r.text ?? '')
      const k = line.toLowerCase().slice(0, 60)
      if (line.length < 30 || seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, n)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The thread: a head post, one reply per story, and a closing reply. Every post stays under X's 280 characters. */
export function digestThread(items: AlertRecord[], now: Date): string[] {
  const d = istDay(now)
  const date = `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`
  const head = `Today's ${items.length} biggest stories, ${date} 🧵\n\nThe day's top breaking news in one thread 👇\n\n#NewsEdition`
  const body = items.map((r, i) => {
    const line = digestLine(r.text ?? '')
    const prefix = `${i + 1}/ `
    return prefix + (line.length > 270 - prefix.length ? `${line.slice(0, 266 - prefix.length).trimEnd()}…` : line)
  })
  const tail = 'Follow @NewsEdition_1 to get breaking news the moment it happens. 🔔'
  return [head, ...body, tail]
}
