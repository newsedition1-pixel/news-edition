/**
 * Room on X for very big news after the day's ordinary English alerts are used up (owner 2 Jan 2027, after "limit lga kr ... views kam hue").
 *
 * On 2 Jan 2027 the US and Israel struck Iran. The 8 ordinary alerts (xpicks.ts) were gone by 8 AM IST, so "Dubai, Abu Dhabi blasts
 * reported as Iran hits back" (score 68) and an Indian killed by missile debris (66) were held, as was a strike on 1 Jan in Pakistan (68).
 *
 * A story with `BIG_MIN_SCORE` (65; the normal bar is 35) or more may still go, at most `BIG_EXTRA_DEFAULT` (4) a day, the last of them
 * kept for 5 PM to midnight IST. Everything else holds as before: fresh flash, same event once, sensitive rules, the second reader,
 * 3 alerts an hour, and the hard ceiling of the day (X_ALERT_DAILY_CAP and X_DAILY_CAP), which this never raises.
 *
 * X_BIG_EXTRA=0 (or off) closes it. Pure and unit-tested.
 */
import { EVENING_FROM_HOUR } from './xviral'

export const BIG_MIN_SCORE = 65
export const BIG_EXTRA_DEFAULT = 4
export const BIG_EXTRA_MAX = 8

/** X_BIG_EXTRA: big stories a day past the ordinary limit, 0 to 8. */
export function bigExtra(raw: string | undefined): number {
  const t = (raw ?? '').trim().toLowerCase()
  if (t === '') return BIG_EXTRA_DEFAULT
  if (t === 'off') return 0
  return /^\d+$/.test(t) ? Math.min(Number(t), BIG_EXTRA_MAX) : BIG_EXTRA_DEFAULT
}

export interface BigInput {
  score: number
  /** English alerts sent today, all kinds. */
  sentToday: number
  /** Of these, the ones that went out through this door. */
  bigToday: number
  sentLastHour: number
  /** The ordinary limit: the door opens only once it is used up. */
  ordinaryCap: number
  /** The day's hard ceiling for all English alerts. */
  hardCap: number
  hourlyCap: number
  extra: number
  istHour: number
}

/** May this story go out although the day's ordinary alerts are used up? */
export function bigNewsAllows(b: BigInput): boolean {
  if (b.score < BIG_MIN_SCORE || b.sentToday < b.ordinaryCap) return false
  if (b.sentToday >= b.hardCap || b.sentLastHour >= b.hourlyCap) return false
  const open = b.istHour < EVENING_FROM_HOUR ? b.extra - 1 : b.extra
  return b.bigToday < open
}
