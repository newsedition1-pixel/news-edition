/**
 * Admin > IANS Video (owner 30 Dec 2026: "Ok jab Tak apne hand se kro", until IANS says in writing whether clips may be
 * fetched automatically). A clip downloaded by hand from the IANS video wire and put in Google Drive becomes a NewsEdition
 * Reel through reel-post.yml with "ians" ticked. Pure and unit-tested.
 */

/** The Drive file id from a Drive link (…/file/d/<id>/…, ?id=<id>) or from a bare id; null when there is none. */
export function driveFileId(input: string): string | null {
  const s = String(input ?? '').trim()
  if (/^[A-Za-z0-9_-]{20,100}$/.test(s)) return s
  let url: URL
  try {
    url = new URL(s)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !/(^|\.)(drive|docs)\.google\.com$|^drive\.usercontent\.google\.com$/.test(url.hostname)) return null
  const fromPath = url.pathname.match(/\/d\/([A-Za-z0-9_-]{20,100})(?:\/|$)/)?.[1]
  const id = fromPath ?? url.searchParams.get('id') ?? ''
  return /^[A-Za-z0-9_-]{20,100}$/.test(id) ? id : null
}

/**
 * A clip's own address on the IANS video wire's file store, as the portal's RAW or Edited download uses it
 * (https://d2lnbwhcsmj8tp.cloudfront.net/videos/<name>.mp4, 30 Dec 2026): one clip picked by hand, fetched by the Reel run.
 */
export const IANS_CLIP_RX = /^https:\/\/d2lnbwhcsmj8tp\.cloudfront\.net\/videos(?:_watermark)?\/[A-Za-z0-9_.-]{5,150}\.mp4$/

export function iansClipUrl(input: string): string | null {
  const s = String(input ?? '').trim()
  return IANS_CLIP_RX.test(s) && !s.includes('..') ? s : null
}

/** A slug of its own for every IANS Reel: ians-YYYYMMDD-HHMMSS in IST. */
export function iansSlug(now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000).toISOString()
  return `ians-${ist.slice(0, 10).replace(/-/g, '')}-${ist.slice(11, 19).replace(/:/g, '')}`
}

const clean = (s: string, max: number) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max)

export type IansForm = { file: string; title: string; caption: string }

/** The form as reel-post.yml inputs, or the reason it cannot go. The headline must be in Hindi (the channel is Hindi only). */
export function readIansForm(input: { drive: string; headline: string; caption?: string }): { ok: true; form: IansForm } | { ok: false; error: string } {
  const file = iansClipUrl(input.drive) ?? driveFileId(input.drive)
  if (!file) return { ok: false, error: 'Paste the IANS clip link or the Google Drive link of the MP4 (shared "Anyone with the link").' }
  const title = clean(input.headline, 100).replace(/\s+/g, ' ')
  if (title.length < 10) return { ok: false, error: 'Write the Hindi headline (at least 10 characters).' }
  if (!/[\u0900-\u097F]/.test(title)) return { ok: false, error: 'The headline has to be in Hindi.' }
  const own = clean(input.caption ?? '', 2000)
  const caption = own.length >= 20 ? own : `${title}\n\n#NewsEdition #HindiNews`
  return { ok: true, form: { file, title, caption } }
}
