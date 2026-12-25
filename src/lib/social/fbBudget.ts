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
 * FB_DAILY_CAPS="article=4,quote=5,breaking=5" changes the caps, FB_MIN_GAP_MIN the gap, FB_QUIET="0-7" the quiet hours.
 * The decision itself is pure and unit-tested; fbReserve keeps the day's count in the settings table.
 */
import { istDay, istHours } from './policy'

export type FbKind = 'article' | 'quote' | 'breaking'

export const FB_BUDGET_KEY = 'fbBudget'
export const FB_DEFAULT_CAPS: Record<FbKind, number> = { article: 4, quote: 5, breaking: 5 }
export const FB_DEFAULT_GAP_MIN = 40
export const FB_DEFAULT_QUIET: [number, number] = [0, 7]

export interface FbBudgetState {
  day: string
  counts: Partial<Record<FbKind, number>>
  lastAt: string | null
}

export function fbBudgetOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

/** "article=4,quote=5" over the defaults; bad parts are ignored; each cap 0-50. */
export function fbCaps(raw: string | undefined): Record<FbKind, number> {
  const caps = { ...FB_DEFAULT_CAPS }
  for (const part of (raw ?? '').split(',')) {
    const m = part.trim().match(/^(article|quote|breaking)\s*=\s*(\d{1,2})$/)
    if (m) caps[m[1] as FbKind] = Math.min(50, Number(m[2]))
  }
  return caps
}

export function fbGapMs(raw: string | undefined): number {
  const n = Number(raw)
  return (Number.isFinite(n) && raw !== undefined && raw.trim() !== '' ? Math.min(Math.max(Math.round(n), 0), 240) : FB_DEFAULT_GAP_MIN) * 60_000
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
  opts: { caps?: Record<FbKind, number>; gapMs?: number; quiet?: [number, number] | null } = {},
): FbDecision {
  const caps = opts.caps ?? FB_DEFAULT_CAPS
  const gapMs = opts.gapMs ?? FB_DEFAULT_GAP_MIN * 60_000
  const quiet = opts.quiet === undefined ? FB_DEFAULT_QUIET : opts.quiet
  const day = istDay(now)
  const cur: FbBudgetState = state && state.day === day ? state : { day, counts: {}, lastAt: state?.lastAt ?? null }
  const used = cur.counts[kind] ?? 0
  if (quiet && inQuiet(istHours(now), quiet)) return { ok: false, reason: `Facebook: quiet hours ${quiet[0]}:00-${quiet[1]}:00 IST`, next: cur }
  if (used >= caps[kind]) return { ok: false, reason: `Facebook: ${caps[kind]} ${kind} posts today already`, next: cur }
  const last = cur.lastAt ? Date.parse(cur.lastAt) : NaN
  if (kind !== 'breaking' && Number.isFinite(last) && now.getTime() - last < gapMs) {
    return { ok: false, reason: `Facebook: last post ${Math.round((now.getTime() - last) / 60000)} min ago (gap ${Math.round(gapMs / 60000)})`, next: cur }
  }
  return { ok: true, reason: 'within the Facebook budget', next: { day, counts: { ...cur.counts, [kind]: used + 1 }, lastAt: now.toISOString() } }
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
export async function fbReserve(kind: FbKind, now = new Date()): Promise<{ ok: boolean; reason: string }> {
  if (!fbBudgetOn(process.env.FB_BUDGET)) return { ok: true, reason: 'Facebook budget is off' }
  try {
    const { getSetting, setSetting } = await import('@/lib/settings')
    const d = fbDecide(parseFbBudget(await getSetting(FB_BUDGET_KEY)), kind, now, {
      caps: fbCaps(process.env.FB_DAILY_CAPS),
      gapMs: fbGapMs(process.env.FB_MIN_GAP_MIN),
      quiet: fbQuiet(process.env.FB_QUIET),
    })
    if (d.ok) await setSetting(FB_BUDGET_KEY, JSON.stringify(d.next))
    return { ok: d.ok, reason: d.reason }
  } catch (e) {
    return { ok: true, reason: `budget not checked (${e instanceof Error ? e.message.slice(0, 80) : 'error'})` }
  }
}
