/**
 * The daily Reels posted by the site itself, without Metricool (owner 26 Dec 2026: "Metri cool ka another option dekho jo free
 * me ho jaye", then "Haan, bana do"). The Reel task hands the rendered MP4 (a Google Drive file), the caption and the slot to
 * GET /api/reel-youtube with social=1; reel-post.yml uploads the YouTube Short scheduled for the slot, waits for the slot, puts
 * the MP4 in the site's Blob store and asks /api/reel-post/publish to post it as an Instagram Reel and a Facebook Reel.
 * Pure and unit-tested.
 */

export const REEL_POST_PREFIX = 'reelPost:'
export const REEL_POST_TARGETS = ['instagram-reel', 'facebook-reel', 'x-reel', 'finish', 'story'] as const
export type ReelPostTarget = (typeof REEL_POST_TARGETS)[number]

/** Instagram allows 50 API posts in 24 hours, shared with every other post of the site; a Reel leaves two for the rest. */
export const IG_REEL_HEADROOM = 48

const SLUG_RX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** The Blob path of a Reel: reels/YYYY-MM-DD/<slug>.mp4 (the slug cut to 80 characters). */
export function reelBlobPath(slug: string, day: string): string | null {
  if (!SLUG_RX.test(slug) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  return `reels/${day}/${slug.slice(0, 80).replace(/-+$/, '')}.mp4`
}

/** A Reel's MP4 (reels/YYYY-MM-DD/<slug>.mp4) or its cover picture (reels/YYYY-MM-DD/<slug>-cover.jpg, since 26 Dec 2026). */
export const isReelBlobPath = (p: string) => /^reels\/\d{4}-\d{2}-\d{2}\/[a-z0-9]+(?:-[a-z0-9]+)*(\.mp4|-cover\.jpg)$/.test(p) && p.length <= 120

/** A Reel's cover picture in the site's own Blob store. */
export const isOwnReelCover = (url: string) => isOwnReelBlob(url) && /-cover\.jpg$/.test(new URL(url).pathname)

/** A Reel file in the site's own Blob store (Meta fetches the video from this address). */
export function isOwnReelBlob(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname.endsWith('.public.blob.vercel-storage.com') && u.pathname.startsWith('/reels/')
  } catch {
    return false
  }
}

/** The caption as the Reel task wrote it: control characters out (line breaks kept), at most 2,000 characters. */
export function cleanCaption(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 2000)
}

/** How long the workflow waits for the slot: 0 when the slot is empty or past, never more than 3 hours. */
export function waitForSlotMs(publishAt: string, now = Date.now()): number {
  if (!publishAt) return 0
  const at = Date.parse(publishAt)
  if (!Number.isFinite(at)) return 0
  return Math.max(0, Math.min(at - now, 3 * 3_600_000))
}

export type ReelPostState = Record<string, { ok: boolean; ref?: string; error?: string; skipped?: string; pending?: string; at: string }>

export function parsePostState(value: string | null | undefined): ReelPostState {
  if (!value) return {}
  try {
    const v = JSON.parse(value)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as ReelPostState) : {}
  } catch {
    return {}
  }
}

/** A network that already has this Reel (posted, or an Instagram container still processing) is not posted again. */
export function alreadyPosted(state: ReelPostState, target: 'instagram-reel' | 'facebook-reel' | 'x-reel'): boolean {
  const r = state[target]
  return !!r && (r.ok || !!r.pending)
}

/** Instagram's 24-hour count leaves room for this Reel (unknown count: try, Instagram itself refuses past its limit). */
export function igHasRoom(usage: number | null): boolean {
  return usage === null || usage < IG_REEL_HEADROOM
}

/**
 * The words of an X video post made from a Reel's caption (IANS clips, 30 Dec 2026): the caption's first lines up to 270
 * characters, with no web address (the owner's rule: no site link in these X posts) and no hashtag pile.
 */
export function xReelText(caption: string): string {
  const lines = cleanCaption(caption)
    .split('\n')
    .map((l) => l.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^(#\S+\s*)+$/.test(l))
  let out = ''
  for (const l of lines) {
    const next = out ? `${out}\n${l}` : l
    if (next.length > 270) break
    out = next
  }
  return out || (lines[0] ?? '').slice(0, 269).trimEnd() + (lines[0] && lines[0].length > 269 ? '…' : '')
}
