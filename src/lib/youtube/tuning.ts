/**
 * YouTube self-tuning (owner 24 Dec 2026: "YouTube par konsi video/shorts home par aani chahiye ye tum khud automatic adjust
 * krte rha krna ... followers / views highest growth k liye"). YouTube decides its own Home feed; what we can steer is which
 * statements, stories and formats we upload, how long the Shorts are and how titles read. Once a day yt-tuner.yml sends the
 * channel's uploads of the last 14 days (public counts only) and this file turns them into a few bounded weights:
 *  - speakers: leaders whose statement Shorts beat the channel's typical statement Short get a boost in the card picker;
 *  - newsroomShortMaxS: when the long newsroom Shorts lag far behind the 7-second statement Shorts, the newsroom cuts
 *    shorter Shorts (25 s) and goes back to up to 58 s once they catch up;
 *  - best hours and the week's best video, for the weekly report and the channel trailer.
 * Pure and unit-tested; nothing here can widen the limits (Hindi only, licensed photos, 20 cards a day) set elsewhere.
 */
export const TUNING_KEY = 'ytTuning'
export const TUNING_WINDOW_DAYS = 14
export const SHORT_MAX_LONG_S = 58
export const SHORT_MAX_TIGHT_S = 25
export const SPEAKER_BOOST_MAX = 20

export interface TunerVideo {
  id: string
  title: string
  publishedAt: string
  views: number
  likes?: number
  durationS: number
}

export type VideoKind = 'statement' | 'newsroom-short' | 'reel-short' | 'long'

export interface Tuning {
  at: string
  videos: number
  medians: Record<VideoKind, number | null>
  speakers: { name: string; shorts: number; median: number; boost: number }[]
  newsroomShortMaxS: number
  bestHoursIst: number[]
  best: { id: string; title: string; views: number } | null
  report: string[]
}

/** Statement-card Shorts carry the leader's words in curly quotes: `Name: “words” #Shorts`. */
const STATEMENT_RE = /^(.{2,60}?):\s*“/
const DEVANAGARI = /[\u0900-\u097f]/

/**
 * Statement cards: `Name: “words” #Shorts`. Newsroom Shorts: a Hindi headline ending in `#Shorts`. Daily Reel Shorts: the
 * Reel task's `Headline | NewsEdition` titles. Anything over 70 seconds is a long video.
 */
export function videoKind(v: Pick<TunerVideo, 'title' | 'durationS'>): VideoKind {
  if (STATEMENT_RE.test(v.title)) return 'statement'
  if (v.durationS > 70) return 'long'
  return /#shorts\s*$/i.test(v.title) ? 'newsroom-short' : 'reel-short'
}

export function speakerOf(title: string): string | null {
  const m = STATEMENT_RE.exec(title)
  return m ? m[1].trim() : null
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
}

/** Views are compared only once a video is at least 12 hours old, so a fresh upload does not drag a median down. */
const MATURE_MS = 12 * 3_600_000

export function computeTuning(all: TunerVideo[], now: Date = new Date()): Tuning {
  const since = now.getTime() - TUNING_WINDOW_DAYS * 86_400_000
  const vids = all.filter((v) => {
    const at = Date.parse(v.publishedAt)
    return Number.isFinite(at) && at >= since && at <= now.getTime() - MATURE_MS && Number.isFinite(v.views)
  })
  const byKind = (k: VideoKind) => vids.filter((v) => videoKind(v) === k).map((v) => v.views)
  const medians: Record<VideoKind, number | null> = {
    statement: median(byKind('statement')),
    'newsroom-short': median(byKind('newsroom-short')),
    'reel-short': median(byKind('reel-short')),
    long: median(byKind('long')),
  }

  // Speakers: a leader needs at least 2 statement Shorts; the boost grows with how far their median beats the typical one.
  const groups = new Map<string, number[]>()
  for (const v of vids) {
    const name = videoKind(v) === 'statement' ? speakerOf(v.title) : null
    if (name) groups.set(name, [...(groups.get(name) ?? []), v.views])
  }
  const base = Math.max(1, medians.statement ?? 1)
  const speakers = [...groups.entries()]
    .filter(([, xs]) => xs.length >= 2)
    .map(([name, xs]) => {
      const m = median(xs) ?? 0
      const ratio = m / base
      const boost = ratio >= 1.2 ? Math.min(SPEAKER_BOOST_MAX, Math.round((ratio - 1) * 10)) : ratio <= 0.3 ? -5 : 0
      return { name, shorts: xs.length, median: m, boost }
    })
    .sort((a, b) => b.median - a.median)
    .slice(0, 30)

  // Newsroom Shorts: tight (25 s) while they get under a fifth of a statement Short, long again once they reach half.
  const nr = medians['newsroom-short']
  const st = medians.statement
  const newsroomShortMaxS = nr !== null && st !== null && st >= 20 ? (nr < st / 5 ? SHORT_MAX_TIGHT_S : nr >= st / 2 ? SHORT_MAX_LONG_S : SHORT_MAX_TIGHT_S) : SHORT_MAX_LONG_S

  // Best IST hours for uploads, by median views of the videos published in that hour (at least 3 videos).
  const hours = new Map<number, number[]>()
  for (const v of vids) {
    const h = new Date(Date.parse(v.publishedAt) + 330 * 60_000).getUTCHours()
    hours.set(h, [...(hours.get(h) ?? []), v.views])
  }
  const bestHoursIst = [...hours.entries()]
    .filter(([, xs]) => xs.length >= 3)
    .map(([h, xs]) => ({ h, m: median(xs) ?? 0 }))
    .sort((a, b) => b.m - a.m)
    .slice(0, 3)
    .map((x) => x.h)

  const week = vids.filter((v) => Date.parse(v.publishedAt) >= now.getTime() - 7 * 86_400_000 && DEVANAGARI.test(v.title))
  const top = week.sort((a, b) => b.views - a.views)[0]
  const best = top ? { id: top.id, title: top.title, views: top.views } : null

  const fmt = (n: number | null) => (n === null ? '-' : String(n))
  const report = [
    `${vids.length} uploads of the last ${TUNING_WINDOW_DAYS} days (12 h or older)`,
    `median views: statement Shorts ${fmt(medians.statement)}, newsroom Shorts ${fmt(medians['newsroom-short'])}, Reel Shorts ${fmt(medians['reel-short'])}, long videos ${fmt(medians.long)}`,
    `newsroom Shorts up to ${newsroomShortMaxS} s`,
    `boosted leaders: ${speakers.filter((s) => s.boost > 0).map((s) => `${s.name} (+${s.boost})`).join(', ') || 'none yet'}`,
    `best upload hours (IST): ${bestHoursIst.map((h) => `${h}:00`).join(', ') || 'not enough data'}`,
    best ? `best of the week: ${best.title} (${best.views} views)` : 'best of the week: none',
  ]
  return { at: now.toISOString(), videos: vids.length, medians, speakers, newsroomShortMaxS, bestHoursIst, best, report }
}

export function parseTuning(raw: string | null | undefined): Tuning | null {
  if (!raw) return null
  try {
    const t = JSON.parse(raw) as Tuning
    return t && Array.isArray(t.speakers) && typeof t.newsroomShortMaxS === 'number' ? t : null
  } catch {
    return null
  }
}

/** The card picker's extra score for a feed title that names a leader whose Shorts do well (or badly) on YouTube. */
export function speakerBoost(text: string, tuning: Pick<Tuning, 'speakers'> | null): number {
  if (!tuning) return 0
  let best = 0
  for (const s of tuning.speakers) {
    if (s.boost !== 0 && s.name.length >= 3 && text.includes(s.name) && Math.abs(s.boost) > Math.abs(best)) best = s.boost
  }
  return Math.max(-SPEAKER_BOOST_MAX, Math.min(SPEAKER_BOOST_MAX, best))
}

/** The newsroom's Short length limit from the latest tuning, never outside 25 to 58 seconds. */
export function newsroomShortMax(tuning: Pick<Tuning, 'newsroomShortMaxS'> | null): number {
  const v = tuning?.newsroomShortMaxS ?? SHORT_MAX_LONG_S
  return Math.max(SHORT_MAX_TIGHT_S, Math.min(SHORT_MAX_LONG_S, v))
}
