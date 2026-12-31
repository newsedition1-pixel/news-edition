/**
 * Progress of the X account towards Original Content Rewards (see xoriginal.ts), read from the X API: followers, verified followers
 * and the subscription once a day, and once a week how often each kind of post was seen. X does not give the number that decides
 * (Home Timeline impressions from verified users in 90 days) to any app: only Creator Studio shows it, so the views here are all views.
 *
 * Cost on the X API (pricing page, read 31 Dec 2026): a user read is $0.010, an own post $0.001. One user read a day and at most
 * `STATS_MAX_POSTS` posts a week come to about $1.20 a month. X_STATS=off stops it. Pure and unit-tested; xstatsRun.ts does the calls.
 */
import { istDay } from './policy'

export const X_STATS_KEY = 'xStats'
export const STATS_DAYS_KEPT = 120
export const STATS_MAX_POSTS = 200
export const STATS_WEEK_MS = 7 * 24 * 60 * 60 * 1000
/** A failed read is tried again after this long, not on every 2-minute run. */
export const STATS_RETRY_MS = 6 * 60 * 60 * 1000
export const GOAL_VERIFIED_FOLLOWERS = 500
export const GOAL_VERIFIED_IMPRESSIONS_90D = 500_000

export interface StatsDay {
  day: string
  followers: number
  /** Null when X did not give the number. */
  verifiedFollowers: number | null
  subscription: string | null
}

export type PostKind = 'breaking' | 'video' | 'article' | 'other'

export interface StatsPost {
  id: string
  text: string
  createdAt: string
  views: number
  kind: PostKind
}

export interface KindRow {
  kind: PostKind
  posts: number
  views: number
}

export interface StatsWeek {
  at: string
  posts: number
  views: number
  kinds: KindRow[]
  top: StatsPost[]
}

export interface XStats {
  days: StatsDay[]
  weeks: StatsWeek[]
  /** The last try, whether or not it worked. */
  triedAt?: string
  error?: string
}

export function statsOn(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() !== 'off'
}

export function parseStats(raw: string | null): XStats {
  if (!raw) return { days: [], weeks: [] }
  try {
    const v = JSON.parse(raw) as Partial<XStats> | null
    return {
      days: Array.isArray(v?.days) ? v.days : [],
      weeks: Array.isArray(v?.weeks) ? v.weeks : [],
      ...(typeof v?.triedAt === 'string' ? { triedAt: v.triedAt } : {}),
      ...(typeof v?.error === 'string' ? { error: v.error } : {}),
    }
  } catch {
    return { days: [], weeks: [] }
  }
}

/** What to read now: the account once per IST day, the posts when the last weekly read is a week old. */
export function statsDue(s: XStats, now: Date): { account: boolean; posts: boolean } {
  const waiting = !!s.error && !!s.triedAt && now.getTime() - new Date(s.triedAt).getTime() < STATS_RETRY_MS
  if (waiting) return { account: false, posts: false }
  const lastWeek = s.weeks[0]
  return {
    account: s.days[0]?.day !== istDay(now),
    posts: !lastWeek || now.getTime() - new Date(lastWeek.at).getTime() >= STATS_WEEK_MS,
  }
}

export function parseAccount(body: Record<string, unknown>, now: Date): StatsDay | null {
  const d = body.data as { public_metrics?: { followers_count?: unknown }; verified_followers_count?: unknown; subscription_type?: unknown } | undefined
  const followers = d?.public_metrics?.followers_count
  if (typeof followers !== 'number') return null
  return {
    day: istDay(now),
    followers,
    verifiedFollowers: typeof d?.verified_followers_count === 'number' ? d.verified_followers_count : null,
    subscription: typeof d?.subscription_type === 'string' && d.subscription_type ? d.subscription_type : null,
  }
}

interface ApiPost {
  id?: unknown
  text?: unknown
  created_at?: unknown
  public_metrics?: { impression_count?: unknown }
  entities?: { urls?: { expanded_url?: unknown }[] }
}

/** The kind of a post, from its words and links. `other` is where a post written by hand lands. */
export function kindOf(text: string, links: string[]): PostKind {
  if (/^(?:BREAKING:|ब्रेकिंग:)/i.test(text.trim())) return 'breaking'
  if (links.some((u) => /\/video\/\d+$/.test(u))) return 'video'
  if (links.some((u) => /^https?:\/\/(?:www\.)?newsedition\.in\//i.test(u))) return 'article'
  return 'other'
}

export function parsePosts(body: Record<string, unknown>): { posts: StatsPost[]; next?: string } {
  const data = Array.isArray(body.data) ? (body.data as ApiPost[]) : []
  const posts: StatsPost[] = []
  for (const p of data) {
    if (typeof p.id !== 'string' || typeof p.text !== 'string' || typeof p.created_at !== 'string') continue
    const links = (p.entities?.urls ?? []).map((u) => u.expanded_url).filter((u): u is string => typeof u === 'string')
    const views = p.public_metrics?.impression_count
    posts.push({ id: p.id, text: p.text.replace(/\s+/g, ' ').trim().slice(0, 140), createdAt: p.created_at, views: typeof views === 'number' ? views : 0, kind: kindOf(p.text, links) })
  }
  const next = (body.meta as { next_token?: unknown } | undefined)?.next_token
  return { posts, ...(typeof next === 'string' ? { next } : {}) }
}

export function weekOf(posts: StatsPost[], now: Date): StatsWeek {
  const kinds: KindRow[] = []
  for (const p of posts) {
    const row = kinds.find((k) => k.kind === p.kind)
    if (row) {
      row.posts++
      row.views += p.views
    } else kinds.push({ kind: p.kind, posts: 1, views: p.views })
  }
  kinds.sort((a, b) => b.views / b.posts - a.views / a.posts)
  return {
    at: now.toISOString(),
    posts: posts.length,
    views: posts.reduce((n, p) => n + p.views, 0),
    kinds,
    top: [...posts].sort((a, b) => b.views - a.views).slice(0, 5),
  }
}

export function addDay(s: XStats, day: StatsDay): XStats {
  return { ...s, days: [day, ...s.days.filter((d) => d.day !== day.day)].slice(0, STATS_DAYS_KEPT) }
}

export function addWeek(s: XStats, week: StatsWeek): XStats {
  return { ...s, weeks: [week, ...s.weeks].slice(0, 20) }
}

/** One line for the runtime log, so the numbers can be read without the admin screen. */
export function statsLine(s: XStats): string {
  const d = s.days[0]
  const w = s.weeks[0]
  const account = d ? `followers=${d.followers} verified=${d.verifiedFollowers ?? 'not given'}/${GOAL_VERIFIED_FOLLOWERS} plan=${d.subscription ?? 'not given'}` : 'account not read'
  const posts = w ? `; week to ${w.at.slice(0, 10)}: ${w.posts} posts, ${w.views} views (${w.kinds.map((k) => `${k.kind} ${k.posts}x${Math.round(k.views / k.posts)}`).join(', ')})` : ''
  return account + posts
}
