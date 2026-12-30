/**
 * The IANS statement Reels the site posted lately (30 Dec 2026 growth plan, owner "haan krdo"), kept so the still statement cards
 * step aside: while IANS Reels go out, the cards drop to QUOTE_CARDS_CAP_WITH_IANS a day (default 8, from 20), and a leader who
 * just had an IANS Reel gets no card for 6 hours (one statement, one format: owner 23 Dec 2026). When IANS stops (no IANS Reel in
 * 24 hours, e.g. after the trial), the cards go back to their full cap by themselves. Pure and unit-tested.
 */
export const IANS_LOG_KEY = 'iansReelLog'

export interface IansLogEntry {
  slug: string
  /** The Reel's headline (the caption's first line). */
  title: string
  at: string
}

export function parseIansLog(raw: string | null): IansLogEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.filter((e): e is IansLogEntry => !!e && typeof e.slug === 'string' && typeof e.title === 'string' && typeof e.at === 'string') : []
  } catch {
    return []
  }
}

/** The log with this Reel added once (newest first, at most 60 entries). */
export function addIansEntry(log: IansLogEntry[], entry: IansLogEntry): IansLogEntry[] {
  if (log.some((e) => e.slug === entry.slug)) return log
  return [entry, ...log].slice(0, 60)
}

const within = (e: IansLogEntry, now: number, ms: number) => now - Date.parse(e.at) <= ms

/** The statement cards' daily cap while IANS Reels are going out (any in the last 24 hours), else the usual cap. */
export function quoteCapWithIans(log: IansLogEntry[], now: number, cap: number, raw: string | undefined): number {
  if (!log.some((e) => within(e, now, 24 * 3_600_000))) return cap
  const n = Number(raw)
  const withIans = raw !== undefined && raw.trim() !== '' && Number.isFinite(n) ? Math.max(0, Math.min(20, Math.round(n))) : 8
  return Math.min(cap, withIans)
}

/** True when an IANS Reel of the last 6 hours names this leader (Hindi name, or its last word for names of two words or more). */
export function iansHadSpeaker(log: IansLogEntry[], now: number, speakerHi: string): boolean {
  const name = speakerHi.replace(/\s+/g, ' ').trim()
  if (name.length < 3) return false
  return log.some((e) => within(e, now, 6 * 3_600_000) && e.title.includes(name))
}
