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

export const NO_PASS = 'not published: this video has no pass from the quality check'
