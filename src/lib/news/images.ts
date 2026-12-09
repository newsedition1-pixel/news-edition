/**
 * Licensed news images from Wikimedia Commons. Pure parsing and credit-building here (unit tested);
 * the network call is `searchCommonsImage`.
 *
 * Why Commons: wire and publisher photos (PTI, ANI, Getty, Reuters, AP) are copyrighted, so copying
 * a publisher's og:image onto our site risks takedowns and copyright strikes. Commons files carry
 * an explicit licence. We accept only public-domain / CC0 / CC BY / CC BY-SA (attribution is
 * printed under the article) and reject NonCommercial, NoDerivatives and "fair use" files.
 */
import { escapeHtml } from './links'
import { decodeEntities, stripTags } from './feedParse'

export interface CommonsImage {
  /** Direct image URL (a 1600px rendition, or the original when smaller). */
  url: string
  width: number
  height: number
  title: string
  author: string
  license: string
  licenseUrl: string | null
  /** The file's Commons page, where the author and licence are stated. */
  pageUrl: string
  description: string
  /** Free to use with no attribution duty (public domain / CC0). */
  attributionRequired: boolean
  /** Taller than 16:9 wants: the cover is padded to 16:9 (a person's portrait), not cropped. */
  portrait: boolean
}

interface CommonsPage {
  title?: string
  imageinfo?: {
    url?: string
    thumburl?: string
    thumbwidth?: number
    thumbheight?: number
    width?: number
    height?: number
    mime?: string
    descriptionurl?: string
    extmetadata?: Record<string, { value?: string } | undefined>
  }[]
}

const OK_MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])

function metaValue(meta: Record<string, { value?: string } | undefined> | undefined, key: string): string {
  return stripTags(String(meta?.[key]?.value ?? ''))
}

/** Licence short names we may use, and whether the licence demands attribution. */
export function classifyLicense(shortName: string, usageTerms = ''): { ok: boolean; attribution: boolean } {
  const s = `${shortName} ${usageTerms}`.toLowerCase()
  if (!s.trim()) return { ok: false, attribution: true }
  if (/\b(nc|non-?commercial|nd|no-?derivs?|noderivatives|fair use|non-free|copyrighted|all rights reserved|gfdl only)\b/.test(s) || /cc[- ]by[- ](nc|nd)/.test(s)) {
    return { ok: false, attribution: true }
  }
  if (/public domain|\bpd\b|cc0|cc[- ]zero|no known copyright|pd-|government of india|gov(ernment)? (work|of india)/.test(s)) {
    return { ok: true, attribution: false }
  }
  if (/cc[- ]by(-sa)?[ -]?\d/.test(s) || /cc[- ]by(-sa)?\b/.test(s)) return { ok: true, attribution: true }
  return { ok: false, attribution: true }
}

/**
 * What a portrait-shaped photo of a person must have to be used (owner request 9 Dec 2026: for a story about a real
 * person the cover must be a real photo of them). Most Commons photos of film and sports people are portraits of
 * 450-900 px width; the wide-only rule rejected all of them and the story got an illustration. The cover is then padded
 * to 16:9 (`coverFrame` in watermark.ts), so the height is kept high enough not to blow the picture up.
 */
export const PORTRAIT_SHAPE = { minWidth: 450, minHeight: 700, minRatio: 0.6 }

export function parseCommonsPages(pages: CommonsPage[], minWidth = 900, shape: { minHeight?: number; minRatio?: number } = {}): CommonsImage[] {
  const minHeight = shape.minHeight ?? 500
  const minRatio = shape.minRatio ?? 1.15
  const out: CommonsImage[] = []
  for (const p of pages) {
    const info = p.imageinfo?.[0]
    if (!info || !info.mime || !OK_MIME.has(info.mime)) continue
    const width = info.width ?? 0
    const height = info.height ?? 0
    if (width < minWidth || height < minHeight) continue
    // Landscape images crop well to the 16:9 cover; a portrait is accepted only when the caller allows it.
    if (width / height < minRatio) continue
    const meta = info.extmetadata
    const lic = classifyLicense(metaValue(meta, 'LicenseShortName'), metaValue(meta, 'UsageTerms'))
    if (!lic.ok) continue
    const author = metaValue(meta, 'Artist') || metaValue(meta, 'Credit') || 'Unknown author'
    const url = info.thumburl || info.url
    if (!url || !info.descriptionurl) continue
    out.push({
      url,
      // Commons reports the requested 1600px even for a small file whose "thumbnail" is the unscaled original.
      width: Math.min(info.thumbwidth ?? width, width),
      height: Math.min(info.thumbheight ?? height, height),
      title: (p.title || '').replace(/^File:/i, '').replace(/\.[a-z0-9]{3,4}$/i, '').replace(/_/g, ' '),
      author: author.slice(0, 120),
      license: metaValue(meta, 'LicenseShortName') || 'Wikimedia Commons',
      licenseUrl: metaValue(meta, 'LicenseUrl') || null,
      pageUrl: info.descriptionurl,
      description: metaValue(meta, 'ImageDescription').slice(0, 300),
      attributionRequired: lic.attribution,
      portrait: width / height < 1.15,
    })
  }
  return out
}

const GENERIC = new Set(['india', 'indian', 'news', 'government', 'minister', 'party', 'state', 'city', 'people', 'police', 'court'])

const wordsOf = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

/**
 * Keep an image only if its title or description names one whole subject of the story: every distinctive word of a
 * subject (two at most are demanded, so "Narendra Damodardas Modi" matches "Narendra Modi"), as whole words, so
 * "Sarah Khan" is not "Sara Ali Khan" and a "Shah Rukh Khan" photo is not "Ibrahim Ali Khan". Words that need
 * 4+ letters and are not generic ("India", "police") count. Earlier subjects rank first, and a photo of several
 * people (a title with "&", "and", "with") ranks below a photo of one.
 */
export function relevantImages(images: CommonsImage[], subjectTerms: string[]): CommonsImage[] {
  const subjects = subjectTerms
    .map((t) => [...new Set(wordsOf(t).filter((w) => w.length >= 4 && !GENERIC.has(w)))])
    .filter((words) => words.length > 0)
  if (subjects.length === 0) return []
  const ranked: { img: CommonsImage; rank: number }[] = []
  for (const img of images) {
    const hay = new Set(wordsOf(`${img.title} ${img.description}`))
    let best = -1
    subjects.forEach((words, idx) => {
      const hits = words.filter((w) => hay.has(w)).length
      if (hits >= Math.min(2, words.length)) best = Math.max(best, hits * 10 - idx)
    })
    if (best < 0) continue
    const several = /\s(?:&|and|with|x|vs\.?)\s/i.test(img.title)
    ranked.push({ img, rank: best - (several ? 5 : 0) })
  }
  return ranked.sort((a, b) => b.rank - a.rank).map((x) => x.img)
}

/** Publisher "images" that are really the site logo, a placeholder or a tracking pixel, not a news photo. */
export function looksLikePlaceholderImage(url: string | null | undefined): boolean {
  if (!url) return true
  const u = url.toLowerCase()
  return (
    /(logo|placeholder|default[-_.]?(image|og|share|thumb)|favicon|sprite|blank|spacer|1x1|pixel|avatar|icon[-_.]|brand[-_.]?image|no[-_]?image|fallback|masthead|watermark|og[-_.]?(image|default)|social[-_.]?(share|image|card)|share[-_.]?(image|card)|sharing[-_.]?image)/.test(u) ||
    /\/(theme|themes|static\/(theme|themes|img|images|assets|default))\//.test(u.replace(/^https?:\/\/[^/]+/, '')) ||
    /\.(svg|gif)(\?|$)/.test(u)
  )
}

/** Host + path of an image URL without the query, so the same file compares equal across size and CDN parameters. */
export function imageKey(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`
  } catch {
    return null
  }
}

/**
 * True when the picture is the publisher's site-wide share image (its logo card), which pages without
 * a photo of their own fall back to. `siteImageUrl` is the og:image of the publisher's home page.
 */
export function isSiteDefaultImage(url: string | null | undefined, siteImageUrl: string | null | undefined): boolean {
  const a = imageKey(url)
  const b = imageKey(siteImageUrl)
  return !!a && !!b && a === b
}

/**
 * True for an https URL on a public-looking host: not an IP address, not localhost, not a one-label
 * host. Guards the one place the server downloads a picture itself (the logo check's fallback).
 */
export function isPublicHttpsUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false
    const host = u.hostname.toLowerCase()
    if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[')) return false
    return true
  } catch {
    return false
  }
}

/** Logos and banners are very wide, very tall or very short; a news photo is none of those. */
export function looksLikeLogoShape(width: number | null | undefined, height: number | null | undefined): boolean {
  const w = width ?? 0
  const h = height ?? 0
  if (w <= 0 || h <= 0) return false
  const ratio = w / h
  return h < 300 || ratio > 3.2 || ratio < 0.5
}

/** A prompt for the last-resort illustration that image models do not refuse: abstract, no people, nothing violent. */
export function safeCoverPrompt(categorySlug: string | null | undefined): string {
  const topic = (categorySlug || 'news').replace(/[-_]+/g, ' ').trim() || 'news'
  return `A calm, realistic editorial illustration for a ${topic} news story: an abstract symbolic scene with no people, no faces, no text, no logos, no flags and nothing violent.`
}

/**
 * Style and safety rules added to every story-specific cover prompt (owner request 9 Dec 2026: an AI cover must
 * belong to its story, not be a generic scene). The picture stays an honest illustration: nobody in it may
 * look like a real or famous person, and it is never styled as a photograph of the event.
 */
export const COVER_STYLE_RULES =
  'Style: polished editorial illustration (painterly digital artwork, rich colour, clear composition), clearly an illustration and not a photograph. Nobody may resemble a real or famous person: show people only from behind, in silhouette or far away, or leave them out. No text, letters, logos, flags or watermarks.'

const COVER_PROMPT_MAX = 900
const COVER_SCENE_MIN = 40

/**
 * The prompt for the AI cover: the writer's story-specific scene plus `COVER_STYLE_RULES`, within the image
 * API's 900 characters (the scene is cut at a word, the rules never). A scene that is missing, tiny or only the
 * headline repeated (the parser's fallback) is rebuilt from the headline so the picture still follows the story.
 */
export function coverPromptFor(imagePrompt: string | null | undefined, title: string | null | undefined, categorySlug?: string | null): string {
  const headline = (title || '').replace(/\s+/g, ' ').trim()
  let scene = (imagePrompt || '').replace(/\s+/g, ' ').trim()
  if (scene.length < COVER_SCENE_MIN || scene.toLowerCase() === headline.toLowerCase()) {
    const topic = (categorySlug || 'news').replace(/[-_]+/g, ' ').trim() || 'news'
    // Capitalised words (people, places, organisations) are left out so the image model is never handed a
    // real person's name to portray; the common words still say what the scene is about.
    const hints = headline
      .replace(/\b[A-Z][\p{L}'’.-]*/gu, ' ')
      .replace(/\s+([,;:])/g, '$1')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '')
    scene = hints.length >= 15
      ? `A specific scene for this ${topic} story, about: ${hints}. Show its setting, objects, clothing colours, mood and time of day, with no named or recognisable person.`
      : `A specific scene for a ${topic} news story, showing its setting, objects and mood, with no named or recognisable person.`
  }
  const room = COVER_PROMPT_MAX - COVER_STYLE_RULES.length - 1
  if (scene.length > room) {
    const cut = scene.slice(0, room)
    const lastSpace = cut.lastIndexOf(' ')
    scene = (lastSpace > room * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, '') + '.'
  }
  return `${scene} ${COVER_STYLE_RULES}`
}

/** The line stored with an AI illustration. It must stay: the picture must never pass as a photograph, and `hasAiCover()` reads it. */
export const AI_COVER_LABEL = '<p><em>Cover image: AI-generated illustration, not a photograph of the event.</em></p>'

/**
 * The credit or label line stored at the end of an article for its cover.
 * A Wikimedia photo whose licence demands attribution keeps its credit line (see `coverNoteHtml`).
 * Owner decision 28 Nov 2026 ("image credit ka bhi hata do"): a Wikimedia or publisher photo gets no credit
 * line any more. An AI illustration keeps its label (not a credit: it says the picture is not a photograph).
 * Trade-off: a Wikimedia licence (CC BY and similar) asks for attribution, and a publisher's photo is used
 * without its "courtesy" line, so a rights holder can still object; `buildImageCredit` and
 * `buildPublisherImageCredit` below are kept, unused, to put the line back.
 */
export function coverNoteHtml(kind: 'commons' | 'publisher' | 'generated', img?: CommonsImage): string {
  if (kind === 'generated') return AI_COVER_LABEL
  // Exception to the 28 Nov rule (9 Dec 2026): a CC BY / CC BY-SA photo may be used only with its attribution, and with
  // portraits of people now accepted these photos are common. Public-domain and CC0 photos still carry no line.
  if (kind === 'commons' && img?.attributionRequired) return buildImageCredit(img)
  return ''
}

export function buildImageCredit(img: CommonsImage): string {
  const licence = img.licenseUrl
    ? `<a href="${escapeHtml(img.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(img.license)}</a>`
    : escapeHtml(img.license)
  const author = img.author && img.author !== 'Unknown author' ? ` by ${escapeHtml(decodeEntities(img.author))}` : ''
  return `<p><em>Cover image (file photo): <a href="${escapeHtml(img.pageUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(img.title.slice(0, 100))}</a>${author}, ${licence}, via Wikimedia Commons.</em></p>`
}

/** Credit line for the opt-in "use the publisher's own image" mode. */
export function buildPublisherImageCredit(publisherName: string, articleUrl: string): string {
  return `<p><em>Cover image: courtesy <a href="${escapeHtml(articleUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(publisherName)}</a>.</em></p>`
}

export async function searchCommonsImage(subjectTerms: string[], opts: { timeoutMs?: number } = {}): Promise<CommonsImage | null> {
  const query = subjectTerms.map((t) => t.trim()).filter(Boolean).slice(0, 3).join(' ')
  if (!query) return null
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: '12',
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '1600',
    origin: '*',
  })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 9000)
  try {
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: { 'User-Agent': 'NewsEditionBot/1.0 (https://newsedition.in; editorial image lookup)' },
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) return null
    const data = (await res.json()) as { query?: { pages?: CommonsPage[] } }
    const pages = data.query?.pages ?? []
    // A wide photo first; for a story about a person, a portrait of them is next (a real photo beats an illustration).
    const wide = relevantImages(parseCommonsPages(pages), subjectTerms)[0]
    if (wide) return wide
    const { minWidth, ...shape } = PORTRAIT_SHAPE
    return relevantImages(parseCommonsPages(pages, minWidth, shape), subjectTerms)[0] ?? null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
