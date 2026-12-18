/**
 * Where the site's pictures live, and how one picture's URL maps to its stored versions.
 *
 * Until December 2026 every cover and upload was stored on Cloudinary, which also made the
 * resized/format variants on the fly from the URL. The pictures now live in Vercel Blob, where
 * each picture is stored once per variant under `covers/<publicId>/<variant>`. The publicId is the
 * same one Cloudinary used, so an old Cloudinary URL in the database maps to its Blob copy with no
 * database change (see mediaKey()). Pure, no imports, unit-tested in keys.test.ts.
 *
 * The switch is the `NEXT_PUBLIC_MEDIA_BASE_URL` variable (the Blob store's public base URL). While
 * it is empty, every function here leaves URLs exactly as they were. The server-only
 * `MEDIA_BLOB_BASE_URL` holds the same base so the old pictures can be copied before the switch.
 */

export type MediaVariant = 'full.webp' | '640.webp' | 'full.jpg' | 'ig.jpg' | 'reel.jpg'

export const MEDIA_VARIANTS: readonly MediaVariant[] = ['full.webp', '640.webp', 'full.jpg', 'ig.jpg', 'reel.jpg']

/** The Cloudinary transformation that produced each variant (used once, to copy the old pictures). */
export const CLOUDINARY_RENDITIONS: Record<MediaVariant, string> = {
  'full.webp': 'c_limit,w_1600,f_webp,q_auto',
  '640.webp': 'c_limit,w_640,f_webp,q_auto',
  'full.jpg': 'c_limit,w_1600,f_jpg,q_auto:good',
  'ig.jpg': 'c_pad,w_1080,h_1350,b_auto:predominant,f_jpg,q_auto',
  'reel.jpg': 'c_fill,g_auto,w_1080,h_640,f_jpg,q_70',
}

/**
 * The Cloudinary transformations the code asks for (social posts, reels) and the stored variant
 * that stands in for each. Must list every transformation passed to cloudinaryVariant().
 */
export const VARIANT_FOR_TRANSFORMATION: Record<string, MediaVariant> = {
  'c_limit,w_1600,f_jpg,q_auto:good': 'full.jpg', // X_IMAGE
  'c_limit,w_1280,f_jpg,q_auto': 'full.jpg', // TELEGRAM_IMAGE
  'c_pad,w_1080,h_1350,b_auto:predominant,f_jpg,q_auto': 'ig.jpg', // INSTAGRAM_IMAGE
  'c_fill,g_auto,w_1080,h_640,f_jpg,q_70': 'reel.jpg', // REEL_PHOTO
}

export const CONTENT_TYPES: Record<MediaVariant, string> = {
  'full.webp': 'image/webp',
  '640.webp': 'image/webp',
  'full.jpg': 'image/jpeg',
  'ig.jpg': 'image/jpeg',
  'reel.jpg': 'image/jpeg',
}

const CLOUDINARY_IMAGE_RE = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/upload\/(.+)$/
/** One Cloudinary transformation segment, e.g. `c_limit,w_640,f_auto`. */
const TRANSFORMATION_SEGMENT_RE = /^[a-z]{1,3}_[^/]*$/
const VERSION_SEGMENT_RE = /^v\d+$/
const PUBLIC_ID_RE = /^[A-Za-z0-9_\-./]+$/

/** The Blob store's public base URL without a trailing slash, or '' while the switch is off. */
export function mediaBase(env: string | undefined = process.env.NEXT_PUBLIC_MEDIA_BASE_URL): string {
  const v = (env ?? '').trim().replace(/\/+$/, '')
  return /^https:\/\/[a-z0-9.-]+$/i.test(v) ? v : ''
}

/** The Blob store's base URL for writing and copying (server side): set before readers are switched over. */
export function blobBase(): string {
  return mediaBase(process.env.MEDIA_BLOB_BASE_URL) || mediaBase()
}

/** The publicId of a Cloudinary image delivery URL (no transformation, version or extension), or null. */
export function cloudinaryPublicId(url: string | null | undefined): string | null {
  const m = (url ?? '').match(CLOUDINARY_IMAGE_RE)
  if (!m) return null
  const segments = m[2].split(/[?#]/)[0].split('/').filter(Boolean)
  const v = segments.findIndex((s) => VERSION_SEGMENT_RE.test(s))
  let rest = v >= 0 ? segments.slice(v + 1) : segments
  if (v < 0) while (rest.length > 1 && TRANSFORMATION_SEGMENT_RE.test(rest[0])) rest = rest.slice(1)
  if (!rest.length) return null
  const last = rest[rest.length - 1].replace(/\.[A-Za-z0-9]{2,5}$/, '')
  const id = [...rest.slice(0, -1), last].join('/')
  return id && PUBLIC_ID_RE.test(id) && !id.includes('..') ? id : null
}

/** The publicId of one of our Blob URLs (`<base>/covers/<publicId>/<variant>`), or null. */
export function blobPublicId(url: string | null | undefined, base: string): string | null {
  if (!url || !base) return null
  const prefix = `${base}/covers/`
  if (!url.startsWith(prefix)) return null
  const path = url.slice(prefix.length).split(/[?#]/)[0]
  const variant = MEDIA_VARIANTS.find((v) => path.endsWith(`/${v}`))
  if (!variant) return null
  const id = path.slice(0, -(variant.length + 1))
  return id && PUBLIC_ID_RE.test(id) && !id.includes('..') ? id : null
}

/** The publicId behind a picture URL, old (Cloudinary) or new (Blob); null for any other URL. */
export function mediaKey(url: string | null | undefined, base: string): string | null {
  return cloudinaryPublicId(url) ?? blobPublicId(url, base)
}

export function blobPathname(publicId: string, variant: MediaVariant): string {
  return `covers/${publicId}/${variant}`
}

export function blobUrl(base: string, publicId: string, variant: MediaVariant): string {
  return `${base}/${blobPathname(publicId, variant)}`
}

/**
 * The URL of one variant of a picture. With the switch off, a Cloudinary URL gets the matching
 * Cloudinary transformation (the old behaviour); any URL we do not store is returned as it is.
 */
export function mediaVariantUrl(url: string, variant: MediaVariant, base: string): string {
  if (base) {
    const key = mediaKey(url, base)
    return key ? blobUrl(base, key, variant) : url
  }
  return cloudinaryRenditionUrl(url, CLOUDINARY_RENDITIONS[variant])
}

/** A Cloudinary delivery URL with `transformation` put in front of the stored path. */
export function cloudinaryRenditionUrl(url: string, transformation: string): string {
  const m = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/)
  return m ? `${m[1]}${transformation}/${m[2]}` : url
}

/** A picture URL for places outside the page (Open Graph, JSON-LD, RSS): a JPEG when we have one. */
export function shareImageUrl(url: string | null | undefined, base: string): string | null {
  if (!url) return null
  if (!base) return url
  const key = mediaKey(url, base)
  return key ? blobUrl(base, key, 'full.jpg') : url
}

const CLOUDINARY_IN_HTML_RE = /https:\/\/res\.cloudinary\.com\/[^/\s"'<>]+\/image\/upload\/[^\s"'<>)]+/g

/** Points every Cloudinary picture inside article HTML at its Blob copy (no change with the switch off). */
export function rewriteHtmlMedia(html: string, base: string): string {
  if (!base || !html.includes('res.cloudinary.com')) return html
  return html.replace(CLOUDINARY_IN_HTML_RE, (url) => {
    const key = cloudinaryPublicId(url)
    return key ? blobUrl(base, key, 'full.webp') : url
  })
}

/** Every Cloudinary picture URL inside an HTML string. */
export function cloudinaryUrlsInHtml(html: string | null | undefined): string[] {
  return html ? html.match(CLOUDINARY_IN_HTML_RE) ?? [] : []
}
