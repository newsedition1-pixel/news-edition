import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * The pass a video gets when it is through the quality gate (/api/video-check): the publish routes refuse a public video without
 * one, so no route can post a video that was not checked. Bound to the id the post is made with; good for 8 hours (a daily Reel
 * waits up to 3 hours for its slot). Signed with the site's own secret.
 */
const HOURS = 8

const sign = (id: string, until: number) => createHmac('sha256', process.env.BETTER_AUTH_SECRET ?? '').update(`video-pass:${id}:${until}`).digest('base64url')

export function givePass(id: string, now = Date.now()): string | null {
  if (!process.env.BETTER_AUTH_SECRET) return null
  const until = now + HOURS * 3_600_000
  return `${until}.${sign(id, until)}`
}

export function hasPass(id: string, token: unknown, now = Date.now()): boolean {
  if (typeof token !== 'string' || !process.env.BETTER_AUTH_SECRET) return false
  const [until, mac] = token.split('.')
  if (!/^\d{13}$/.test(until ?? '') || Number(until) < now || !mac) return false
  const want = Buffer.from(sign(id, Number(until)))
  const got = Buffer.from(mac)
  return want.length === got.length && timingSafeEqual(want, got)
}

/**
 * The desks that passed a video before a repair, for the look after it (desks.ts keptDesks): signed, so a workflow cannot claim a
 * desk's yes that was never given. Bound to the video's id, good for one hour.
 */
export function giveCarry(id: string, kept: unknown[], now = Date.now()): string | undefined {
  if (!process.env.BETTER_AUTH_SECRET || !kept.length) return undefined
  const body = Buffer.from(JSON.stringify({ until: now + 3_600_000, kept })).toString('base64url')
  return `${body}.${createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(`video-carry:${id}:${body}`).digest('base64url')}`
}

export function readCarry(id: string, token: string, now = Date.now()): unknown[] {
  if (!token || !process.env.BETTER_AUTH_SECRET) return []
  const [body, mac] = token.split('.')
  const want = Buffer.from(createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(`video-carry:${id}:${body}`).digest('base64url'))
  const got = Buffer.from(mac ?? '')
  if (want.length !== got.length || !timingSafeEqual(want, got)) return []
  try {
    const v = JSON.parse(Buffer.from(body, 'base64url').toString()) as { until: number; kept: unknown[] }
    return v.until >= now && Array.isArray(v.kept) ? v.kept : []
  } catch {
    return []
  }
}

export const NO_PASS = 'not published: this video has no pass from the quality check'
