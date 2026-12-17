import 'server-only'
import sharp from 'sharp'
import { del, head, put } from '@vercel/blob'
import { WATERMARK_PNG_DATA_URI } from '@/lib/news/watermarkData'
import {
  blobPathname,
  blobUrl,
  cloudinaryPublicId,
  cloudinaryRenditionUrl,
  CLOUDINARY_RENDITIONS,
  CONTENT_TYPES,
  blobBase,
  MEDIA_VARIANTS,
  type MediaVariant,
} from './keys'

/**
 * Storing pictures in Vercel Blob (replaces Cloudinary uploads, December 2026).
 *
 * Cloudinary used to cap covers at 1600px, pad portrait photos to 16:9 in the photo's main colour and
 * burn the NewsEdition logo into the corner while uploading, then make every size/format on the fly.
 * Here sharp does the same work once, at upload, and every variant listed in MEDIA_VARIANTS is stored
 * under `covers/<publicId>/<variant>` (see keys.ts for how URLs map to these files).
 *
 * New uploads go to Blob only when MEDIA_STORE=blob and the store is connected (BLOB_READ_WRITE_TOKEN
 * and MEDIA_BLOB_BASE_URL or NEXT_PUBLIC_MEDIA_BASE_URL set); otherwise the old Cloudinary path keeps working.
 */

const MAX_SOURCE_BYTES = 20 * 1024 * 1024
const COVER_MAX_WIDTH = 1600
const ONE_YEAR = 365 * 24 * 60 * 60

export function blobStoreOn(): boolean {
  return process.env.MEDIA_STORE === 'blob' && blobConnected()
}

/** Blob is connected (token and public base URL), whether or not new uploads use it yet. */
export function blobConnected(): boolean {
  return !!process.env.BLOB_READ_WRITE_TOKEN && !!blobBase()
}

async function readSource(src: string | Buffer): Promise<Buffer> {
  if (Buffer.isBuffer(src)) return src
  const data = src.match(/^data:[^;,]+;base64,([\s\S]+)$/)
  if (data) return Buffer.from(data[1], 'base64')
  if (!/^https?:\/\//i.test(src)) throw new Error('Unsupported image source')
  const res = await fetch(src, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'NewsEditionBot/1.0 (+https://newsedition.in)' } })
  if (!res.ok) throw new Error(`Image download failed (${res.status})`)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_SOURCE_BYTES) throw new Error('Image too large')
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_SOURCE_BYTES) throw new Error('Image too large')
  return buf
}

async function dominantColour(img: Buffer): Promise<{ r: number; g: number; b: number }> {
  try {
    const { dominant } = await sharp(img).stats()
    return dominant
  } catch {
    return { r: 20, g: 20, b: 20 }
  }
}

const watermarkPng = Buffer.from(WATERMARK_PNG_DATA_URI.replace(/^data:[^,]+,/, ''), 'base64')

/** The cover frame: width capped at 1600px, or a portrait photo padded to 1600x900 in its main colour. */
async function frame(src: Buffer, pad: boolean): Promise<Buffer> {
  const rotated = await sharp(src, { failOn: 'none', animated: false }).rotate().png().toBuffer()
  if (pad) {
    const background = await dominantColour(rotated)
    return sharp(rotated).resize(COVER_MAX_WIDTH, 900, { fit: 'contain', background }).png().toBuffer()
  }
  return sharp(rotated).resize({ width: COVER_MAX_WIDTH, withoutEnlargement: true }).png().toBuffer()
}

/** The NewsEdition logo in the bottom-right corner at 22% of the picture's width (as the Cloudinary overlay did). */
async function addWatermark(img: Buffer): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(img).metadata()
  const logoWidth = Math.max(1, Math.round(width * 0.22))
  const logo = await sharp(watermarkPng).resize({ width: logoWidth }).png().toBuffer()
  const { height: logoHeight = 0 } = await sharp(logo).metadata()
  const left = Math.max(0, width - logoWidth - Math.round(width * 0.02))
  const top = Math.max(0, height - logoHeight - Math.round(height * 0.03))
  return sharp(img).composite([{ input: logo, left, top }]).png().toBuffer()
}

async function renderVariant(master: Buffer, variant: MediaVariant): Promise<Buffer> {
  switch (variant) {
    case 'full.webp':
      return sharp(master).webp({ quality: 80 }).toBuffer()
    case '640.webp':
      return sharp(master).resize({ width: 640, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer()
    case 'full.jpg':
      return sharp(master).flatten({ background: '#ffffff' }).jpeg({ quality: 84, mozjpeg: true }).toBuffer()
    case 'ig.jpg': {
      const background = await dominantColour(master)
      return sharp(master).resize(1080, 1350, { fit: 'contain', background }).flatten({ background }).jpeg({ quality: 82, mozjpeg: true }).toBuffer()
    }
    case 'reel.jpg':
      return sharp(master).resize(1080, 640, { fit: 'cover', position: sharp.strategy.attention }).flatten({ background: '#000000' }).jpeg({ quality: 70, mozjpeg: true }).toBuffer()
  }
}

async function putVariant(publicId: string, variant: MediaVariant, body: Buffer): Promise<void> {
  await put(blobPathname(publicId, variant), body, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: CONTENT_TYPES[variant],
    cacheControlMaxAge: ONE_YEAR,
  })
}

export interface StoredImage {
  url: string
  publicId: string
  width: number
  height: number
  format: string
  bytes: number
  logoApplied: boolean
}

function newPublicId(folder: string, name?: string): string {
  const safeFolder = folder.replace(/[^A-Za-z0-9_\-/]/g, '').replace(/^\/+|\/+$/g, '') || 'newsedition/articles'
  const stem = (name ?? '').replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-+|-+$/g, '').slice(0, 60)
  const rand = Math.random().toString(36).slice(2, 8)
  return `${safeFolder}/${Date.now()}-${stem ? `${stem}-` : ''}${rand}`
}

/**
 * Stores a picture (URL, data URI or bytes) in Blob with all its variants. `watermark` burns in the
 * logo (covers); `pad` pads a portrait photo to 16:9. If the logo step fails the picture is kept
 * without it and `logoApplied` is false (same as the Cloudinary path).
 */
export async function storeImageInBlob(
  src: string | Buffer,
  opts: { folder?: string; name?: string; pad?: boolean; watermark?: boolean } = {}
): Promise<StoredImage> {
  const base = blobBase()
  if (!blobConnected()) throw new Error('Vercel Blob is not connected')
  const framed = await frame(await readSource(src), !!opts.pad)
  let master = framed
  let logoApplied = false
  if (opts.watermark) {
    try {
      master = await addWatermark(framed)
      logoApplied = true
    } catch (err) {
      console.error('Watermark failed, keeping the picture without the logo:', err)
    }
  }
  const publicId = newPublicId(opts.folder ?? 'newsedition/articles', opts.name)
  const rendered = await Promise.all(MEDIA_VARIANTS.map(async (v) => [v, await renderVariant(master, v)] as const))
  await Promise.all(rendered.map(([v, body]) => putVariant(publicId, v, body)))
  const full = rendered.find(([v]) => v === 'full.webp')![1]
  const { width = 0, height = 0 } = await sharp(full).metadata()
  return { url: blobUrl(base, publicId, 'full.webp'), publicId, width, height, format: 'webp', bytes: full.length, logoApplied }
}

/** Deletes every stored variant of a picture (no error when none exist). */
export async function deleteFromBlob(publicId: string): Promise<void> {
  const base = blobBase()
  if (!blobConnected() || !publicId) return
  await del(MEDIA_VARIANTS.map((v) => blobUrl(base, publicId, v)))
}

async function existsInBlob(publicId: string, variant: MediaVariant): Promise<boolean> {
  try {
    await head(blobUrl(blobBase(), publicId, variant))
    return true
  } catch {
    return false
  }
}

/**
 * Copies one Cloudinary picture into Blob: each variant is fetched from Cloudinary's own delivery URL
 * with the matching transformation (the logo is already in the stored picture). A picture whose last
 * variant is already in Blob is skipped, so the copy can be run again safely.
 */
export async function copyCloudinaryToBlob(url: string): Promise<'copied' | 'exists' | 'failed' | 'skipped'> {
  const publicId = cloudinaryPublicId(url)
  if (!publicId || !blobConnected()) return 'skipped'
  const last = MEDIA_VARIANTS[MEDIA_VARIANTS.length - 1]
  if (await existsInBlob(publicId, last)) return 'exists'
  const source = url.split(/[?#]/)[0]
  try {
    for (const v of MEDIA_VARIANTS) {
      const res = await fetch(cloudinaryRenditionUrl(source, CLOUDINARY_RENDITIONS[v]), { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`Cloudinary ${res.status} for ${v}`)
      await putVariant(publicId, v, Buffer.from(await res.arrayBuffer()))
    }
    return 'copied'
  } catch (err) {
    console.error(`Copy to Blob failed for ${publicId}:`, err)
    return 'failed'
  }
}
