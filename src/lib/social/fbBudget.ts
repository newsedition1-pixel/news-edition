/**
 * Facebook Page posting budget (25 Dec 2026, Page growth task).
 *
 * Why: the Page's 30-day data (Metricool, 25 Nov-24 Dec 2026) showed that feed posts (article photos, breaking posters) reached
 * 0-2 people each and 6-second statement-card Reels got 0-5 views, while the Page sent 42 and 63 items on 23 and 24 Dec and its
 * daily views fell. Facebook spreads a Page's content by how people react to it; a flood of posts nobody reacts to pulls every post
 * down. So Facebook now gets fewer, better items: a daily cap for each kind, nothing at night (0:00-7:00 IST, when the Page's
 * audience is asleep), and a gap between two posts. Breaking news ignores the gap but not the cap.
 *
 * Telegram, X, Instagram and LinkedIn are not touched. FB_BUDGET=off brings back the old behaviour (every item to Facebook).
 * FB_DAILY_CAPS="article=1,quote=1,breaking=2,reel=2,video=1,ians=3,package=5" changes the caps, FB_IANS_GAP_MIN the IANS Reels' spacing, FB_DAILY_TOTAL the total (default 10), FB_MIN_GAP_MIN the gap, FB_QUIET="0-7" the quiet hours.
 * The decision itself is pure and unit-tested; fbReserve keeps the day's count in the settings table.
 */
import { istDay, istHours } from './policy'

export type FbKind = 'article' | 'quote' | 'breaking' | 'reel' | 'video' | 'ians' | 'package'

export const FB_BUDGET_KEY = 'fbBudget'
/**
 * 29 Dec 2026: 8-10 of the best items a day in all (the Page still sent 19-28 a day: the daily text-card Reels, newsroom and package
 * videos had no cap). Text-card Reels get the most room, since they had the most views of any kind on the Page.
 */
/**
 * 30 Dec 2026 (growth plan, owner "haan krdo"): IANS statement Reels, the speaker's own face and voice, take 3 of the 10 places, ahead
 * of the text-card Reels (their views on the Page fell to 0-6 after 26 Dec) and the still statement cards, so reel 4→2 and quote 2→1.
 * Three IANS Reels a day at most, at least FB_IANS_GAP_MIN minutes apart (default 150), so they spread over the day.
 */
/**
 * 1 Jan 2027: the IANS news packages (slug ians-pkg-…, 11:30 AM, 5:30 PM, 9:30 PM IST) have their own 3 places, outside the day's
 * total of 10, so they no longer share the IANS Reels' 3 (on 31 Dec the 9:30 PM package found them used and skipped Facebook).
 * Five with the two Haryana packages (7:30 AM and 2:15 PM IST; owner 31 Dec 2026).
 */
export const FB_DEFAULT_CAPS: Record<FbKind, number> = { article: 1, quote: 1, breaking: 2, reel: 2, video: 1, ians: 3, package: 5 }
/** Kinds outside the day's total (they still have their own cap, the quiet hours and nothing else). */
const OUTSIDE_TOTAL: FbKind[] = ['package']
export const FB_DEFAULT_IANS_GAP_MIN = 150
/** All kinds together, a day (FB_DAILY_TOTAL, 0-50). */
export const FB_DEFAULT_TOTAL = 10
/** Kinds that keep their own timing (breaking news, Reels on their slots) and skip the gap, never the caps. */
const NO_GAP: FbKind[] = ['breaking', 'reel', 'ians', 'package']
export const FB_DEFAULT_GAP_MIN = 40
export const FB_DEFAULT_QUIET: [number, number] = [0, 7]

export interface FbBudgetState {
  day: string
  counts: Partial<Record<FbKind, number>>
  lastAt: string | null
  /** When the last IANS Reel went to the Page (its own spacing, since IANS Reels skip the shared gap). */
  lastIansAt?: string | null
}

export function fbBudgetOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

/** "article=4,quote=5" over the defaults; bad parts are ignored; each cap 0-50. */
export function fbCaps(raw: string | undefined): Record<FbKind, number> {
  const caps = { ...FB_DEFAULT_CAPS }
  for (const part of (raw ?? '').split(',')) {
    const m = part.trim().match(/^(article|quote|breaking|reel|video|ians|package)\s*=\s*(\d{1,2})$/)
    if (m) caps[m[1] as FbKind] = Math.min(50, Number(m[2]))
  }
  return caps
}

export function fbTotal(raw: string | undefined): number {
  const n = Number(raw)
  return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 0), 50) : FB_DEFAULT_TOTAL
}

export function fbGapMs(raw: string | undefined): number {
  const n = Number(raw)
  return (Number.isFinite(n) && raw !== undefined && raw.trim() !== '' ? Math.min(Math.max(Math.round(n), 0), 240) : FB_DEFAULT_GAP_MIN) * 60_000
}

export function fbIansGapMs(raw: string | undefined): number {
  const n = Number(raw)
  return (Number.isFinite(n) && raw !== undefined && raw.trim() !== '' ? Math.min(Math.max(Math.round(n), 0), 600) : FB_DEFAULT_IANS_GAP_MIN) * 60_000
}

/** "0-7" = no Facebook posts from midnight to 7 AM IST; "off" = none. */
export function fbQuiet(raw: string | undefined): [number, number] | null {
  const v = (raw ?? '').trim().toLowerCase()
  if (v === 'off') return null
  const m = v.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    if (a <= 23 && b <= 24 && a !== b) return [a, b]
  }
  return FB_DEFAULT_QUIET
}

function inQuiet(h: number, q: [number, number]): boolean {
  return q[0] < q[1] ? h >= q[0] && h < q[1] : h >= q[0] || h < q[1]
}

export function parseFbBudget(raw: string | null): FbBudgetState | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as FbBudgetState
    return v && typeof v.day === 'string' && v.counts && typeof v.counts === 'object' ? v : null
  } catch {
    return null
  }
}

export interface FbDecision {
  ok: boolean
  reason: string
  next: FbBudgetState
}

export function fbDecide(
  state: FbBudgetState | null,
  kind: FbKind,
  now: Date,
  opts: { caps?: Record<FbKind, number>; total?: number; gapMs?: number; quiet?: [number, number] | null; iansGapMs?: number; skipIansGap?: boolean } = {},
): FbDecision {
  const caps = opts.caps ?? FB_DEFAULT_CAPS
  const total = opts.total ?? FB_DEFAULT_TOTAL
  const gapMs = opts.gapMs ?? FB_DEFAULT_GAP_MIN * 60_000
  const quiet = opts.quiet === undefined ? FB_DEFAULT_QUIET : opts.quiet
  const day = istDay(now)
  const cur: FbBudgetState = state && state.day === day ? state : { day, counts: {}, lastAt: state?.lastAt ?? null, lastIansAt: state?.lastIansAt ?? null }
  const used = cur.counts[kind] ?? 0
  if (quiet && inQuiet(istHours(now), quiet)) return { ok: false, reason: `Facebook: quiet hours ${quiet[0]}:00-${quiet[1]}:00 IST`, next: cur }
  if (used >= caps[kind]) return { ok: false, reason: `Facebook: ${caps[kind]} ${kind} posts today already`, next: cur }
  const all = Object.entries(cur.counts).filter(([k]) => !OUTSIDE_TOTAL.includes(k as FbKind)).reduce((a, [, b]) => a + (b ?? 0), 0)
  if (!OUTSIDE_TOTAL.includes(kind) && all >= total) return { ok: false, reason: `Facebook: ${total} posts today already (all kinds)`, next: cur }
  const last = cur.lastAt ? Date.parse(cur.lastAt) : NaN
  if (!NO_GAP.includes(kind) && Number.isFinite(last) && now.getTime() - last < gapMs) {
    return { ok: false, reason: `Facebook: last post ${Math.round((now.getTime() - last) / 60000)} min ago (gap ${Math.round(gapMs / 60000)})`, next: cur }
  }
  const iansGapMs = opts.iansGapMs ?? FB_DEFAULT_IANS_GAP_MIN * 60_000
  const lastIans = cur.lastIansAt ? Date.parse(cur.lastIansAt) : NaN
  // A breaking IANS Reel (slug ians-brk-…, ians/auto.mjs fast lane, owner 30 Dec 2026 "Haan, plan banao") goes at once: it skips this gap
  // only; the IANS cap, the day's total and the quiet hours still hold.
  if (kind === 'ians' && !opts.skipIansGap && Number.isFinite(lastIans) && now.getTime() - lastIans < iansGapMs) {
    return { ok: false, reason: `Facebook: last IANS Reel ${Math.round((now.getTime() - lastIans) / 60000)} min ago (gap ${Math.round(iansGapMs / 60000)})`, next: cur }
  }
  const lastIansAt = kind === 'ians' ? now.toISOString() : cur.lastIansAt ?? null
  return { ok: true, reason: 'within the Facebook budget', next: { day, counts: { ...cur.counts, [kind]: used + 1 }, lastAt: now.toISOString(), lastIansAt } }
}

/** A Facebook-only question under the post, so people answer in the comments (an open question, never "like/comment if"). */
export const FB_QUESTION: Record<'quote' | 'breaking', string> = {
  quote: 'इस बयान पर आपकी क्या राय है? कमेंट में बताइए।',
  breaking: 'आप इस ख़बर के बारे में क्या सोचते हैं? कमेंट में लिखिए।',
}

/** Puts the question before the hashtag line (or at the end when there is none). Never adds it twice. */
export function withFbQuestion(text: string, question: string): string {
  if (!text || text.includes(question)) return text
  const lines = text.split('\n')
  const tagAt = lines.findIndex((l) => l.trim().startsWith('#'))
  if (tagAt < 0) return `${text.trimEnd()}\n\n${question}`
  const before = lines.slice(0, tagAt).join('\n').trimEnd()
  return `${before}\n\n${question}\n\n${lines.slice(tagAt).join('\n')}`
}

export function fbQuestionsOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

/**
 * Reserves one Facebook post of this kind if the budget allows. Never throws: if the count cannot be read or saved, the post goes
 * (the old behaviour), so a database hiccup never silences the Page.
 */
export async function fbReserve(kind: FbKind, now = new Date(), extra: { skipIansGap?: boolean } = {}): Promise<{ ok: boolean; reason: string }> {
  if (!fbBudgetOn(process.env.FB_BUDGET)) return { ok: true, reason: 'Facebook budget is off' }
  try {
    const { getSetting, setSetting } = await import('@/lib/settings')
    const d = fbDecide(parseFbBudget(await getSetting(FB_BUDGET_KEY)), kind, now, {
      caps: fbCaps(process.env.FB_DAILY_CAPS),
      total: fbTotal(process.env.FB_DAILY_TOTAL),
      gapMs: fbGapMs(process.env.FB_MIN_GAP_MIN),
      quiet: fbQuiet(process.env.FB_QUIET),
      iansGapMs: fbIansGapMs(process.env.FB_IANS_GAP_MIN),
      skipIansGap: extra.skipIansGap,
    })
    if (d.ok) await setSetting(FB_BUDGET_KEY, JSON.stringify(d.next))
    return { ok: d.ok, reason: d.reason }
  } catch (e) {
    return { ok: true, reason: `budget not checked (${e instanceof Error ? e.message.slice(0, 80) : 'error'})` }
  }
}
