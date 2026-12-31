/**
 * The X original-posts plan (owner 31 Dec 2026: the X account should be monetized within 3 months). X's Original Content Rewards
 * (help.x.com, read 31 Dec 2026) needs 500 verified followers and 500,000 Home Timeline impressions from verified users in 90 days,
 * and does not count content "created or posted using automated means", copied or reuploaded clips, or aggregated posts; asking
 * readers again and again to comment, like or follow is not allowed either. Creator Studio on 31 Dec 2026: 711 verified followers and the
 * subscription are in place; the impressions stood at 2.3K of 500K while all views of those 90 days were 141.9K. So the posts that count are the ones the owner writes and
 * posts by hand, and the automatic ones only share the same reach with them (see xgrowth.ts for the numbers).
 *
 * While the plan is on, X gets only the fast breaking alerts (at most `ORIGINAL_ALERT_CAP_DEFAULT` English ones a day; the Hindi
 * election lane keeps its own limit) with the article link under them, and since the evening of 31 Dec 2026 two kinds again (owner:
 * "Poora automatic and wapis krdo IANS clips , cards", after hearing that automatic posts earn nothing from X, so the aim is reach):
 *
 * - `ians`: Reels made from IANS clips; `quote`: statement cards, with the limits they had before (xgrowth.ts).
 *
 * These stay off X and keep going to every other handle:
 *
 * - `article`: ordinary, not breaking, article posts;
 * - `newsroom`: AI newsroom and package videos; `digest`: the automatic evening thread;
 * - `answers`: the automatic answers to people who wrote to the account (the program bans comments made by automated tools; the reply
 *   desk, where a person posts, stays).
 *
 * X_ORIGINAL_PLAN=off brings back everything as it was. X_ORIGINAL_KEEP names the kinds that go to X (default `ians,quote`; `none` = no
 * automatic kind but the breaking alerts).
 * X_ORIGINAL_ALERT_CAP sets the English alerts a day. Nothing here posts, or helps to post, as if a person had written it.
 * Pure and unit-tested.
 */
export const AUTO_LANES = ['ians', 'quote', 'article', 'newsroom', 'digest', 'answers'] as const
export type AutoLane = (typeof AUTO_LANES)[number]

/** The kinds that go to X while the plan is on and X_ORIGINAL_KEEP is not set (owner 31 Dec 2026). */
export const ORIGINAL_KEEP_DEFAULT = 'ians,quote'

export const ORIGINAL_ALERT_CAP_DEFAULT = 12
export const ORIGINAL_ALERT_CAP_MAX = 30

type Env = Record<string, string | undefined>

export function originalPlanOn(env: Env): boolean {
  return (env.X_ORIGINAL_PLAN ?? '').trim().toLowerCase() !== 'off'
}

function kept(env: Env): Set<string> {
  return new Set(((env.X_ORIGINAL_KEEP ?? '').trim() || ORIGINAL_KEEP_DEFAULT).toLowerCase().split(/[,\s]+/).filter(Boolean))
}

/** Why this kind of automatic post stays off X, or null when it may go. */
export function originalPlanSkip(lane: AutoLane, env: Env): string | null {
  if (!originalPlanOn(env) || kept(env).has(lane)) return null
  return `original-posts plan: ${lane} posts stay off X (X_ORIGINAL_PLAN)`
}

/** English alerts a day: the usual limit, and never more than the plan's own while the plan is on. */
export function originalAlertCap(cap: number, env: Env): number {
  if (!originalPlanOn(env)) return cap
  const t = (env.X_ORIGINAL_ALERT_CAP ?? '').trim()
  const own = /^\d+$/.test(t) ? Math.min(Number.parseInt(t, 10), ORIGINAL_ALERT_CAP_MAX) : ORIGINAL_ALERT_CAP_DEFAULT
  return Math.min(cap, own)
}
